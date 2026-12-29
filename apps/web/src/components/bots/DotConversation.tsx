import type { DesktopBridge, DesktopDotSnapshot } from "@t3tools/contracts/ipc";
import { useGT } from "gt-react";
import { useState, useSyncExternalStore } from "react";
import { useClientSettings } from "../../hooks/useSettings";
import { cn } from "../../lib/utils";
import { textDirection } from "../../textDirection";
import { formatDateTimeTimestamp } from "../../timestampFormat";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogPopup,
  DialogTitle,
  DialogTrigger,
} from "../ui/dialog";
import { BotAvatar } from "./BotIdentity";

type WatchDot = NonNullable<DesktopBridge["watchDot"]>;

export function DotConversation({
  watchDot,
  className,
}: {
  watchDot: WatchDot;
  className: string;
}) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<button type="button" className={className} />}>
        <BotAvatar compact />
        <span className="min-w-0 flex-1 truncate text-xs font-medium">{gt`ChatGPT Dot`}</span>
        <span className="shrink-0 text-2xs text-muted-foreground">{gt`Read only`}</span>
      </DialogTrigger>
      <DialogPopup className="max-h-[80dvh] max-w-2xl">
        {open && <DotHistory watchDot={watchDot} />}
      </DialogPopup>
    </Dialog>
  );
}

function DotHistory({ watchDot }: { watchDot: WatchDot }) {
  const gt = useGT();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const [history] = useState(() => {
    let current: DesktopDotSnapshot | null | undefined;
    return {
      subscribe: (notify: () => void) =>
        watchDot((next) => {
          current = next;
          notify();
        }),
      read: () => current,
    };
  });
  const snapshot = useSyncExternalStore(history.subscribe, history.read);
  const name = snapshot?.name.trim() || gt`ChatGPT Dot`;

  return (
    <>
      <DialogHeader>
        <DialogTitle className="me-6">
          <bdi>{name}</bdi>
        </DialogTitle>
        <DialogDescription role="status">
          {snapshot === undefined
            ? gt`Loading messages…`
            : snapshot === null
              ? gt`Couldn't open your Dot. Check your local Codex sign-in and connection, then reopen this view.`
              : snapshot.connected
                ? gt`Recent messages · Live · Read only`
                : gt`Recent messages · Waiting for live updates · Read only`}
        </DialogDescription>
      </DialogHeader>
      {snapshot && (
        <div className="flex min-h-0 flex-col-reverse overflow-y-auto overscroll-contain border-t">
          <div
            role="log"
            aria-label={gt`Recent messages`}
            className="shrink-0 space-y-5 p-6 select-text"
          >
            {snapshot.messages.length === 0 && (
              <p className="text-sm text-muted-foreground">{gt`No recent messages`}</p>
            )}
            {snapshot.messages.map((message) => (
              <article
                key={message.id}
                className={cn("flex flex-col gap-1", message.mine && "items-end")}
              >
                <header className="flex max-w-full items-baseline gap-2 text-xs">
                  <bdi className="truncate font-medium">{message.mine ? gt`You` : name}</bdi>
                  <time className="shrink-0 text-muted-foreground" dateTime={message.time}>
                    {formatDateTimeTimestamp(message.time, timestampFormat)}
                  </time>
                </header>
                <p
                  dir={textDirection(message.text)}
                  className={cn(
                    "max-w-full text-sm leading-relaxed whitespace-pre-wrap wrap-anywhere",
                    message.mine && "rounded-xl bg-muted px-3 py-2",
                    !message.text && "text-muted-foreground italic",
                  )}
                >
                  {message.text || gt`Non-text message`}
                </p>
              </article>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
