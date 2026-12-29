import type {
  DesktopBridge,
  DesktopDotEvent,
  DesktopDotSession,
  DesktopDotSnapshot,
} from "@t3tools/contracts/ipc";
import { useGT } from "gt-react";
import { ArrowUpIcon, LoaderCircleIcon, XIcon } from "lucide-react";
import { useState, useSyncExternalStore } from "react";

import { isElectron } from "../../env";
import { useClientSettings } from "../../hooks/useSettings";
import type { MarkdownExtensions } from "../../markdown/wordsHast";
import { textDirection } from "../../textDirection";
import { formatDateTimeTimestamp } from "../../timestampFormat";
import ChatMarkdown from "../ChatMarkdown";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { useNavigateToMainApp } from "../sidebar/mainAppLocation";
import { Button } from "../ui/button";
import { SidebarInset } from "../ui/sidebar";
import { Textarea } from "../ui/textarea";
import { BotAvatar } from "./BotIdentity";

type WatchDot = NonNullable<DesktopBridge["watchDot"]>;
type CommandState = "idle" | "pending" | "failed";
interface DotView {
  snapshot: DesktopDotSnapshot | null | undefined;
  draft: string;
  sent: CommandState;
  older: CommandState;
}

const markdown: MarkdownExtensions = { inert: true };
const initial: DotView = { snapshot: undefined, draft: "", sent: "idle", older: "idle" };

function createConversation(watch: WatchDot) {
  let view = initial;
  let session: DesktopDotSession | undefined;
  let notify: (() => void) | undefined;
  function update(changes: Partial<DotView>) {
    view = { ...view, ...changes };
    notify?.();
  }
  function receive(event: DesktopDotEvent | null) {
    if (!event) update({ ...initial, snapshot: null });
    else if (event.type === "snapshot") update({ snapshot: event });
    else if (event.type === "older") update({ older: event.ok ? "idle" : "failed" });
    else if (event.ok) update({ sent: "idle", draft: "" });
    else update({ sent: "failed" });
  }
  return {
    read: () => view,
    subscribe(listener: () => void) {
      notify = listener;
      const connection = watch((event) => {
        if (listener === notify && view.snapshot !== null) receive(event);
      });
      session = connection;
      return () => {
        notify = undefined;
        session = undefined;
        view = initial;
        connection.close();
      };
    },
    edit(draft: string) {
      if (view.snapshot && view.sent !== "pending") update({ draft, sent: "idle" });
    },
    send() {
      const connection = session;
      if (!connection || !view.snapshot || !view.draft.trim() || view.sent === "pending") return;
      update({ sent: "pending" });
      void connection.send(view.draft).catch(() => {
        if (connection === session && view.sent === "pending") update({ sent: "failed" });
      });
    },
    older() {
      const connection = session;
      if (!connection || !view.snapshot?.hasOlder || view.older === "pending") return;
      update({ older: "pending" });
      void connection.loadOlder().catch(() => {
        if (connection === session && view.older === "pending") update({ older: "failed" });
      });
    },
  };
}

export function DotConversation() {
  const watch = window.desktopBridge?.watchDot;
  const [attempt, setAttempt] = useState(0);
  return (
    watch && <DotPage key={attempt} watch={watch} reconnect={() => setAttempt((n) => n + 1)} />
  );
}

function DotPage({ watch, reconnect }: { watch: WatchDot; reconnect: () => void }) {
  const gt = useGT();
  const navigateBack = useNavigateToMainApp();
  const [conversation] = useState(() => createConversation(watch));
  const { snapshot, draft, sent, older } = useSyncExternalStore(
    conversation.subscribe,
    conversation.read,
  );
  const name = snapshot?.name.trim() || gt`ChatGPT Dot`;
  const sending = sent === "pending";
  const canSend = !sending && draft.trim().length > 0;
  return (
    <SidebarInset className="h-dvh min-h-0 overflow-hidden">
      <WorkspacePageHeader electron={isElectron}>
        <BotAvatar compact />
        <h1 className="min-w-0 truncate text-sm font-medium" dir="auto">
          {name}
        </h1>
        <div className="flex-1" />
        {snapshot && (
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground" role="status">
            {snapshot.connected && <span className="size-1.5 rounded-full bg-success" />}
            {snapshot.connected ? gt`Live` : gt`Connecting…`}
          </span>
        )}
        <div className="[-webkit-app-region:no-drag]">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={gt`Close`}
            onClick={() => void navigateBack()}
          >
            <XIcon />
          </Button>
        </div>
      </WorkspacePageHeader>
      {!snapshot ? (
        <div
          className="m-auto flex flex-col items-center gap-3 px-6 text-center text-sm text-muted-foreground"
          role="status"
        >
          {snapshot === null ? (
            <>
              {gt`Couldn't open your Dot. Check your local Codex sign-in and connection.`}
              <Button onClick={reconnect} variant="outline">{gt`Reconnect`}</Button>
            </>
          ) : (
            gt`Loading messages…`
          )}
        </div>
      ) : (
        <>
          <div className="flex min-h-0 flex-1 flex-col-reverse scrollbar-gutter-both overflow-y-auto overscroll-contain px-6">
            <div className="mx-auto min-h-full w-full max-w-(--chat-content-max-width) shrink-0 space-y-6 py-5">
              {snapshot.hasOlder && (
                <div className="flex flex-col items-center gap-1 [overflow-anchor:none]">
                  {older === "failed" && (
                    <p
                      className="text-sm text-destructive"
                      role="alert"
                    >{gt`Couldn't load older messages.`}</p>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={older === "pending"}
                    onClick={conversation.older}
                  >
                    {older === "pending" && <LoaderCircleIcon className="animate-spin" />}
                    {gt`Load older messages`}
                  </Button>
                </div>
              )}
              <div role="log" aria-label={gt`Messages`} className="space-y-6 select-text">
                {snapshot.messages.length === 0 && (
                  <p className="text-center text-sm text-muted-foreground">{gt`No recent messages`}</p>
                )}
                {snapshot.messages.map((message) => (
                  <DotMessage key={message.id} message={message} name={name} />
                ))}
              </div>
            </div>
          </div>
          <div className="px-6 pt-2 pb-5">
            <div className="mx-auto w-full max-w-(--chat-content-max-width)">
              {sent === "failed" && (
                <p
                  role="alert"
                  className="mb-2 text-sm text-destructive"
                >{gt`Delivery unconfirmed. Check the conversation before trying again.`}</p>
              )}
              <div className="flex items-end gap-2 rounded-2xl border bg-background p-2 shadow-sm focus-within:border-ring">
                <Textarea
                  unstyled
                  className="min-w-0 flex-1"
                  rows={1}
                  aria-label={gt`Message your Dot`}
                  placeholder={gt`Message your Dot`}
                  value={draft}
                  readOnly={sending}
                  onChange={(event) => conversation.edit(event.currentTarget.value)}
                  onKeyDown={(event) => {
                    if (
                      event.key !== "Enter" ||
                      event.shiftKey ||
                      event.nativeEvent.isComposing ||
                      event.keyCode === 229
                    )
                      return;
                    event.preventDefault();
                    if (!event.repeat) conversation.send();
                  }}
                />
                <Button
                  disabled={!canSend}
                  size="icon"
                  aria-label={gt`Send message`}
                  onClick={conversation.send}
                >
                  {sending ? <LoaderCircleIcon className="animate-spin" /> : <ArrowUpIcon />}
                </Button>
              </div>
            </div>
          </div>
        </>
      )}
    </SidebarInset>
  );
}

function DotMessage({
  message,
  name,
}: {
  message: DesktopDotSnapshot["messages"][number];
  name: string;
}) {
  const gt = useGT();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  return (
    <article className={message.mine ? "flex flex-col items-end gap-1" : "space-y-1"}>
      <header className="flex max-w-full items-center gap-2 text-xs">
        <bdi className="truncate font-medium">{message.mine ? gt`You` : name}</bdi>
        <time className="shrink-0 text-muted-foreground" dateTime={message.time}>
          {formatDateTimeTimestamp(message.time, timestampFormat)}
        </time>
      </header>
      {!message.text ? (
        <p className="text-sm text-muted-foreground italic">{gt`Non-text message`}</p>
      ) : message.mine ? (
        <p
          dir={textDirection(message.text)}
          className="max-w-[90%] rounded-2xl bg-muted px-4 py-2 text-sm leading-relaxed whitespace-pre-wrap wrap-anywhere"
        >
          {message.text}
        </p>
      ) : (
        <ChatMarkdown
          text={message.text}
          cwd={undefined}
          parseRawHtml={false}
          extensions={markdown}
        />
      )}
    </article>
  );
}
