use crate::dot::live::{Offsets, Subscription, Update};
use crate::dot::transport::{Client, Message, Profile};
use crate::{
    AppServerTarget, Arg0DispatchPaths, CloudConfigBundleLoader, ConfigBuilder, EmbeddedStorage,
    EnvironmentManager, LoaderOverrides,
};
use codex_app_server_client::AppServerRequestHandle;
use serde_json::json;
use std::collections::HashMap;
use std::io::Write;
use std::sync::Arc;
use std::time::Duration;
use tokio::io::{AsyncBufReadExt, BufReader};
use uuid::Uuid;

pub async fn read_dot(paths: Arg0DispatchPaths) -> color_eyre::Result<()> {
    let loaders = LoaderOverrides::default();
    let policy = codex_app_server_client::EmbeddedNetworkPolicy::load(&loaders).await;
    let mut config = ConfigBuilder::default().build().await?;
    policy.activate(&mut config);
    let environments = EnvironmentManager::without_environments(config.http_client_factory());
    let server = Box::pin(crate::start_app_server(
        &mut AppServerTarget::Embedded,
        paths,
        config.clone(),
        Vec::new(),
        loaders,
        false,
        CloudConfigBundleLoader::default(),
        codex_feedback::CodexFeedback::new(),
        Arc::new(environments),
        policy,
        &mut EmbeddedStorage::default(),
    ))
    .await?;
    let handle = server.request_handle();
    let client = Client::connect(&config, &handle)
        .await
        .map_err(std::io::Error::other)?;
    let result = tokio::try_join!(client.verify_viewer(), listen(&client, &config, &handle));
    server.shutdown().await?;
    result.map_err(std::io::Error::other)?;
    Ok(())
}

#[derive(serde::Deserialize)]
#[serde(tag = "type", rename_all = "lowercase", deny_unknown_fields)]
enum Command {
    Send { text: String },
    Older,
    Resume { id: String },
}

struct History {
    viewer: String,
    member: String,
    before: Option<String>,
    messages: HashMap<String, Message>,
    unconfirmed: Option<(String, Uuid)>,
}

impl History {
    fn merge(&mut self, items: impl IntoIterator<Item = Message>) {
        for message in items {
            if self
                .messages
                .get(&message.id)
                .is_some_and(|old| old.updated_at > message.updated_at)
                && message.deleted_at.is_none()
            {
                continue;
            }
            if message.deleted_at.is_some() {
                self.messages.remove(&message.id);
            } else if message.is_confirmed_participant_message(&self.viewer, &self.member)
                && message.reply_root_message_id.is_none()
            {
                self.messages.insert(message.id.clone(), message);
            }
        }
    }

    fn add_live(&mut self, message: Message) -> bool {
        if !message.is_confirmed_participant_message(&self.viewer, &self.member)
            || message.reply_root_message_id.is_some()
            || self
                .messages
                .get(&message.id)
                .is_some_and(|old| old.updated_at >= message.updated_at)
        {
            return false;
        }
        self.messages.insert(message.id.clone(), message);
        true
    }

    fn publish(&self, profile: &Profile, connected: bool) -> anyhow::Result<()> {
        let mut rows: Vec<_> = self.messages.values().collect();
        rows.sort_by(|a, b| {
            a.created_at
                .cmp(&b.created_at)
                .then_with(|| a.id.cmp(&b.id))
        });
        let messages: Vec<_> = rows
            .into_iter()
            .map(|m| {
                json!({
                    "id": m.id,
                    "mine": m.account_user_id.as_ref() == Some(&self.viewer),
                    "text": m.content.sanitized_text(),
                    "time": m.created_at.to_rfc3339(),
                })
            })
            .collect();
        emit(json!({
            "type": "snapshot",
            "name": profile.display_name,
            "connected": connected,
            "hasOlder": self.before.is_some(),
            "messages": messages,
        }))
    }

    async fn older(&mut self, client: &Client, room: &str) -> anyhow::Result<()> {
        let Some(cursor) = &self.before else {
            return Ok(());
        };
        let page = client.page(room, Some(cursor)).await?;
        self.before = page.older().filter(|next| next != cursor);
        self.merge(page.items);
        Ok(())
    }

    async fn send(&mut self, client: &Client, room: &str, text: String) -> anyhow::Result<()> {
        anyhow::ensure!(!text.trim().is_empty());
        let request = self
            .unconfirmed
            .as_ref()
            .filter(|(draft, _)| draft == &text)
            .map(|(_, id)| *id)
            .unwrap_or_else(Uuid::new_v4);
        let key = request.to_string();
        if !self.messages.values().any(|m| {
            m.account_user_id.as_ref() == Some(&self.viewer)
                && m.request_id.as_deref() == Some(key.as_str())
        }) {
            let result = client.send(room, request, &text, &[], None).await;
            self.unconfirmed = Some((text, request));
            let message = result?;
            anyhow::ensure!(message.account_user_id.as_ref() == Some(&self.viewer));
            self.merge([message]);
        }
        self.unconfirmed = None;
        Ok(())
    }
}

fn emit(event: serde_json::Value) -> anyhow::Result<()> {
    writeln!(std::io::stdout().lock(), "{event}")?;
    Ok(())
}

async fn listen(
    client: &Client,
    config: &crate::Config,
    handle: &AppServerRequestHandle,
) -> anyhow::Result<()> {
    let Some(entry) = client.primary_entry().await? else {
        return Ok(());
    };
    let Some(room) = entry.personal_room() else {
        return Ok(());
    };
    let profile = Profile {
        messaging_room_id: room.to_owned(),
        id: entry.id,
        display_name: entry.display_name,
    };
    let room = &profile.messaging_room_id;
    let mut subscription = Subscription::start(client.clone(), room.clone(), Offsets::default());
    let mut connected = false;
    let initial = client.snapshot(&profile, None).await?;
    let mut history = History {
        viewer: initial.viewer,
        member: initial.dot_member,
        before: initial.page.older(),
        messages: HashMap::new(),
        unconfirmed: None,
    };
    history.merge(initial.page.items);
    history.publish(&profile, connected)?;
    let mut check = tokio::time::interval(Duration::from_secs(5));
    let mut input = BufReader::new(tokio::io::stdin()).lines();
    let mut refresh = false;
    let mut since = None;
    let mut fetching = None;
    loop {
        if refresh && fetching.is_none() {
            fetching = Some(Box::pin(client.snapshot(&profile, since.take())));
            refresh = false;
        }
        tokio::select! {
            result = async { fetching.as_mut().unwrap().await }, if fetching.is_some() => {
                fetching = None;
                let snapshot = result?;
                anyhow::ensure!(snapshot.viewer == history.viewer && snapshot.dot_member == history.member);
                history.merge(snapshot.page.items);
                history.publish(&profile, connected)?;
            }
            _ = check.tick() => client.check_login().await?,
            line = input.next_line() => {
                let Some(line) = line? else { return Ok(()) };
                let (action, ok) = match serde_json::from_str(&line)? {
                    Command::Send {text} => {
                        client.recheck_login(config, handle).await?;
                        ("sent", history.send(client,room,text).await.is_ok())
                    }
                    Command::Older => ("older",history.older(client,room).await.is_ok()),
                    Command::Resume { id } => {
                        client.check_login().await?;
                        emit(json!({"type":"resumed","id":id}))?;
                        history.publish(&profile, connected)?;
                        continue;
                    }
                };
                client.check_login().await?;
                if ok {
                    history.publish(&profile, connected)?;
                }
                emit(json!({"type":action,"ok":ok}))?;
            }
            frame = subscription.next_batch() => {
                let Some(batch) = frame else { anyhow::bail!("Dot stream closed") };
                let mut publish = false;
                for update in batch.updates {
                    match update {
                        Update::Subscribed { gap } => {
                            connected = true;
                            publish = true;
                            if gap {
                                if let Some(last) = history.messages.values().map(|m| m.created_at).max() {
                                    since = Some(since.map_or(last, |at| at.min(last)));
                                }
                            }
                        }
                        Update::Disconnected if connected => {
                            connected = false;
                            publish = true;
                            continue;
                        }
                        Update::Added(added) => {
                            if let Some(body) = added.and_then(|a| a.body) {
                                publish |= history.add_live(*body);
                                continue;
                            }
                        }
                        Update::Changed(id) => {
                            if let Some(old) = history.messages.remove(&id) {
                                since = Some(since.map_or(old.created_at, |at| at.min(old.created_at)));
                            }
                        }
                        Update::Refresh => (),
                        _ => continue,
                    }
                    refresh = true;
                }
                if publish {
                    client.check_login().await?;
                    history.publish(&profile, connected)?;
                }
            }
        }
    }
}
