import type { UploadChatImageAttachment } from "@t3tools/contracts/chatAttachment";
import type {
  DesktopBridge,
  DesktopDotEvent,
  DesktopDotSession,
  DesktopDotSnapshot,
} from "@t3tools/contracts/ipc";
import { useGT } from "gt-react";
import { LoaderCircleIcon, XIcon } from "lucide-react";
import { useState, useSyncExternalStore } from "react";

import { isElectron } from "../../env";
import { AssistantSelectionToolbar } from "../chat/AssistantSelectionToolbar";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { useCloseDot } from "../sidebar/mainAppLocation";
import { Button } from "../ui/button";
import { SidebarInset } from "../ui/sidebar";
import { BotAvatar } from "./BotIdentity";
import { DotMessage } from "./DotMessage";
import { DotComposer, type DotQuote } from "./DotComposer";
import { DotPanel, DotPanelActions, useDotPanelRef } from "./DotPanel";

type WatchDot = NonNullable<DesktopBridge["watchDot"]>;
type CommandState = "idle" | "pending" | "failed";
interface DotView {
  snapshot: DesktopDotSnapshot | null | undefined;
  draft: string;
  quotes: readonly DotQuote[];
  images: readonly UploadChatImageAttachment[];
  sent: CommandState;
  older: CommandState;
}

const initial: DotView = {
  snapshot: undefined,
  draft: "",
  quotes: [],
  images: [],
  sent: "idle",
  older: "idle",
};

function dotMessageText({ quotes, draft }: DotView) {
  const blocks = quotes.flatMap(({ text, comment }) => [text.replace(/^/gm, "> "), comment]);
  return [...blocks, draft].filter((block) => block.trim()).join("\n\n");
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
      if (event.ok) update({ sent: "idle", draft: "", quotes: [], images: [] });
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
    editImages(images: readonly UploadChatImageAttachment[]) {
      if (view.snapshot && view.sent !== "pending") update({ images, sent: "idle" });
    },
    cite(text: string, comment = "") {
      if (!view.snapshot || view.sent === "pending") return false;
      update({
        quotes: [...view.quotes, { id: nextQuoteId++, text, comment }],
        sent: "idle",
      });
      return true;
    },
    editQuote(quote: DotQuote, comment: string | null) {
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
      if (!text && !view.images.length) return;
      update({ sent: "pending" });
      const delivery = view.images.length
        ? connection.send(text, view.images)
        : connection.send(text);
      void delivery.catch(() => {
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
  const panelRef = useDotPanelRef();
  const { snapshot, draft, quotes, images, sent, older } = useSyncExternalStore(
    conversation.subscribe,
    conversation.read,
  );
  const name = snapshot?.name.trim() || gt`ChatGPT Dot`;
  const sending = sent === "pending";
  return (
    <SidebarInset inert={background} className="h-dvh min-h-0 overflow-hidden">
      <DotPanel panelRef={panelRef} background={background}>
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
          <div className="flex items-center gap-1 [-webkit-app-region:no-drag]">
            <DotPanelActions />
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
                    <DotMessage
                      key={message.id}
                      message={message}
                      name={name}
                      panelRef={panelRef}
                    />
                  ))}
                </div>
              </div>
            </div>
            <DotComposer
              draft={draft}
              quotes={quotes}
              images={images}
              sent={sent}
              onEdit={conversation.edit}
              onEditQuote={conversation.editQuote}
              onImagesChange={conversation.editImages}
              onSend={conversation.send}
            />
          </>
        )}
      </DotPanel>
    </SidebarInset>
  );
}
