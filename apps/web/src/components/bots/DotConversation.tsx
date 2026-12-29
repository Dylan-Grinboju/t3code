import { composerRequiresModifier } from "@t3tools/client-runtime/composer-shortcut-context";
import { ASSISTANT_CITATION_MAX_COMMENT_LENGTH } from "@t3tools/contracts/assistantCitations";
import type {
  DesktopBridge,
  DesktopDotEvent,
  DesktopDotSession,
  DesktopDotSnapshot,
} from "@t3tools/contracts/ipc";
import { useGT } from "gt-react";
import { ArrowUpIcon, LoaderCircleIcon, QuoteIcon, XIcon } from "lucide-react";
import { useRef, useState, useSyncExternalStore } from "react";

import { isElectron } from "../../env";
import { useClientSettings } from "../../hooks/useSettings";
import { textDirection } from "../../textDirection";
import { formatDateTimeTimestamp } from "../../timestampFormat";
import { ContextChip, ContextChipAction, ContextChipLabel } from "../ContextChip";
import { AssistantSelectionToolbar } from "../chat/AssistantSelectionToolbar";
import { MessageCopyButton } from "../chat/MessageCopyButton";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { useCloseDot } from "../sidebar/mainAppLocation";
import { Button } from "../ui/button";
import { SidebarInset } from "../ui/sidebar";
import { Textarea } from "../ui/textarea";
import { BotAvatar } from "./BotIdentity";
import { DotMarkdown } from "./DotMarkdown";

type WatchDot = NonNullable<DesktopBridge["watchDot"]>;
type CommandState = "idle" | "pending" | "failed";
interface Quote {
  id: number;
  text: string;
  comment: string;
}

interface DotView {
  snapshot: DesktopDotSnapshot | null | undefined;
  draft: string;
  quotes: readonly Quote[];
  sent: CommandState;
  older: CommandState;
}

const initial: DotView = {
  snapshot: undefined,
  draft: "",
  quotes: [],
  sent: "idle",
  older: "idle",
};

function dotMessageText({ quotes, draft }: DotView) {
  const blocks = quotes.flatMap(({ text, comment }) => [text.replace(/^/gm, "> "), comment]);
  return [...blocks, draft].filter((block) => block.trim()).join("\n\n");
}

function focusComment(input: HTMLTextAreaElement | null) {
  input?.focus();
  input?.setSelectionRange(input.value.length, input.value.length);
}

function createConversation(watch: WatchDot) {
  let view = initial;
  let nextQuoteId = 0;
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
    else if (view.sent === "pending") {
      if (event.ok) update({ sent: "idle", draft: "", quotes: [] });
      else update({ sent: "failed" });
    }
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
    cite(text: string, comment = "") {
      if (!view.snapshot || view.sent === "pending") return false;
      update({
        quotes: [...view.quotes, { id: nextQuoteId++, text, comment }],
        sent: "idle",
      });
      return true;
    },
    editQuote(quote: Quote, comment: string | null) {
      if (!view.snapshot || view.sent === "pending") return;
      update({
        quotes:
          comment === null
            ? view.quotes.filter((item) => item.id !== quote.id)
            : view.quotes.map((item) => (item.id === quote.id ? { ...item, comment } : item)),
        sent: "idle",
      });
    },
    send() {
      const connection = session;
      if (!connection || !view.snapshot || view.sent === "pending") return;
      const text = dotMessageText(view);
      if (!text) return;
      update({ sent: "pending" });
      void connection.send(text).catch(() => {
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

export function DotConversation({ background = false }: { background?: boolean }) {
  const watch = window.desktopBridge?.watchDot;
  const [attempt, setAttempt] = useState(0);
  return (
    watch && (
      <DotPage
        key={attempt}
        background={background}
        watch={watch}
        reconnect={() => setAttempt((n) => n + 1)}
      />
    )
  );
}

function DotPage({
  watch,
  reconnect,
  background,
}: {
  watch: WatchDot;
  reconnect: () => void;
  background: boolean;
}) {
  const gt = useGT();
  const navigateBack = useCloseDot();
  const [conversation] = useState(() => createConversation(watch));
  const [viewport, setViewport] = useState<HTMLDivElement | null>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const sendShortcut = useClientSettings((settings) => settings.sendShortcut);
  const { snapshot, draft, quotes, sent, older } = useSyncExternalStore(
    conversation.subscribe,
    conversation.read,
  );
  const name = snapshot?.name.trim() || gt`ChatGPT Dot`;
  const sending = sent === "pending";
  const canSend = !sending && (draft.trim().length > 0 || quotes.length > 0);
  return (
    <SidebarInset inert={background} className="h-dvh min-h-0 overflow-hidden">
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
          {!sending && !background && (
            <AssistantSelectionToolbar
              viewport={viewport}
              isWorking={false}
              threadRef={null}
              onQuote={conversation.cite}
            />
          )}
          <div
            ref={setViewport}
            className="flex min-h-0 flex-1 flex-col-reverse scrollbar-gutter-both overflow-y-auto overscroll-contain px-6"
          >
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
              <div className="rounded-2xl border bg-background p-2 shadow-sm focus-within:border-ring">
                {quotes.length > 0 && (
                  <div className="max-h-[30dvh] space-y-2 overflow-y-auto px-1 py-1 text-sm">
                    {quotes.map((quote) => (
                      <div
                        key={quote.id}
                        data-citation-comment-editor="true"
                        className="rounded-xl bg-muted/60 px-2.5 pt-2 pb-1"
                      >
                        <ContextChip
                          kind="citation"
                          data-assistant-citation-chip="true"
                          className="flex w-full gap-1.5"
                        >
                          <QuoteIcon aria-hidden="true" />
                          <ContextChipLabel
                            className="flex-1"
                            dir={textDirection(quote.text)}
                            title={quote.text}
                          >
                            {quote.text}
                          </ContextChipLabel>
                          <ContextChipAction
                            aria-label={gt`Remove citation`}
                            disabled={sending}
                            onClick={() => {
                              conversation.editQuote(quote, null);
                              composer.current?.focus();
                            }}
                          >
                            <XIcon aria-hidden="true" />
                          </ContextChipAction>
                        </ContextChip>
                        <textarea
                          ref={focusComment}
                          dir="auto"
                          rows={1}
                          className="field-sizing-content block max-h-32 w-full resize-none bg-transparent py-1 outline-none placeholder:text-muted-foreground"
                          aria-label={gt`Comment on selected text`}
                          placeholder={gt`Add an optional comment...`}
                          value={quote.comment}
                          maxLength={ASSISTANT_CITATION_MAX_COMMENT_LENGTH}
                          readOnly={sending}
                          onChange={(event) =>
                            conversation.editQuote(quote, event.currentTarget.value)
                          }
                          onKeyDown={(event) => {
                            if (
                              event.nativeEvent.isComposing ||
                              event.keyCode === 229 ||
                              event.shiftKey ||
                              event.altKey
                            )
                              return;
                            if (event.key !== "Enter" && event.key !== "Escape") return;
                            event.preventDefault();
                            event.stopPropagation();
                            composer.current?.focus();
                            if (
                              event.key === "Enter" &&
                              !event.repeat &&
                              (event.metaKey || event.ctrlKey)
                            )
                              conversation.send();
                          }}
                        />
                      </div>
                    ))}
                  </div>
                )}
                <div className="flex items-end gap-2">
                  <Textarea
                    ref={composer}
                    unstyled
                    className="min-w-0 flex-1 [&_textarea]:resize-none"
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
                        event.altKey ||
                        (composerRequiresModifier(sendShortcut, draft) &&
                          !event.ctrlKey &&
                          !event.metaKey) ||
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
                    onClick={() => {
                      conversation.send();
                      composer.current?.focus();
                    }}
                  >
                    {sending ? <LoaderCircleIcon className="animate-spin" /> : <ArrowUpIcon />}
                  </Button>
                </div>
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
    <article className={message.mine ? "group flex flex-col items-end gap-1" : "group space-y-1"}>
      <header className="flex max-w-full items-center gap-2 text-xs select-none">
        {message.text && (
          <span
            className="opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 data-[side=right]:order-last"
            data-side={message.mine ? "left" : "right"}
          >
            <MessageCopyButton text={message.text} variant="ghost" size="icon-xs" />
          </span>
        )}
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
          className="max-w-[80%] rounded-2xl bg-message px-4 py-2 text-sm text-message-foreground leading-relaxed whitespace-pre-wrap wrap-anywhere"
        >
          {message.text}
        </p>
      ) : (
        <div data-assistant-citation-source={message.id}>
          <DotMarkdown text={message.text} />
        </div>
      )}
    </article>
  );
}
