use crate::dot::live::{Offsets, Subscription, Update};
use crate::dot::transport::{Client, Profile};
use crate::{
    AppServerTarget, Arg0DispatchPaths, CloudConfigBundleLoader, ConfigBuilder, EmbeddedStorage,
    EnvironmentManager, LoaderOverrides,
};
use serde_json::json;
use std::io::Write;
use std::sync::Arc;
use std::time::Duration;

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
    let result = listen(&client).await;
    server.shutdown().await?;
    result.map_err(std::io::Error::other)?;
    Ok(())
}

async fn listen(client: &Client) -> anyhow::Result<()> {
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
    let mut subscription = Subscription::start(
        client.clone(),
        profile.messaging_room_id.clone(),
        Offsets::default(),
    );
    let mut connected = false;
    let mut refresh = true;
    let mut check = tokio::time::interval(Duration::from_secs(5));
    loop {
        if refresh {
            let mut snapshot = client.snapshot(&profile, None).await?;
            snapshot
                .page
                .items
                .sort_by_key(|message| message.created_at);
            let mut messages: Vec<_> = snapshot
                .page
                .items
                .iter()
                .filter(|m| {
                    m.is_confirmed_participant_message(&snapshot.viewer, &snapshot.dot_member)
                })
                .filter(|m| m.reply_root_message_id.is_none())
                .rev()
                .take(20)
                .map(|m| {
                    json!({
                        "id": m.id,
                        "mine": m.account_user_id.as_ref() == Some(&snapshot.viewer),
                        "text": m.content.sanitized_text(),
                        "time": m.created_at.to_rfc3339(),
                    })
                })
                .collect();
            messages.reverse();
            let data =
                json!({"name": profile.display_name, "connected": connected, "messages": messages});
            writeln!(std::io::stdout().lock(), "{data}")?;
            refresh = false;
        }
        tokio::select! {
            _ = check.tick() => client.check_login().await?,
            frame = subscription.next_batch() => {
                let Some(batch) = frame else { return Ok(()) };
                for update in batch.updates {
                    match update {
                        Update::Subscribed { .. } => connected = true,
                        Update::Disconnected if connected => connected = false,
                        Update::Added(_) | Update::Changed(_) | Update::Refresh => (),
                        _ => continue,
                    }
                    refresh = true;
                }
            }
        }
    }
}
