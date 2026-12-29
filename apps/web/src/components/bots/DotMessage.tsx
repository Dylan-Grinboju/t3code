import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { DesktopDotSnapshot } from "@t3tools/contracts/ipc";
import { useGT } from "gt-react";
import { FileIcon } from "lucide-react";

import { useClientSettings } from "../../hooks/useSettings";
import { markdownProseDirection } from "../../textDirection";
import { ContextChip, ContextChipLabel } from "../ContextChip";
import { MessageCopyButton } from "../chat/MessageCopyButton";
import { MessageAuthorHeading, TimelineRowTimestamp } from "../chat/TimelineRowParts";
import { DotMarkdown } from "./DotMarkdown";

function fileLabels(names: readonly string[], fallback: string) {
  const occurrences = new Map<string, number>();
  return names.map((name) => {
    const label = name.split(/[\\/]/).at(-1)?.trim() || fallback;
    const occurrence = occurrences.get(label) ?? 0;
    occurrences.set(label, occurrence + 1);
    return { label, key: JSON.stringify([label, occurrence]) };
  });
}

export function DotMessage({
  message,
  name,
  panelRef,
}: {
  message: DesktopDotSnapshot["messages"][number];
  name: string;
  panelRef?: ScopedThreadRef | null;
}) {
  const gt = useGT();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const { mine, text, fileNames } = message;
  const timestamp = (
    <TimelineRowTimestamp
      createdAt={message.time}
      timestampFormat={timestampFormat}
      alwaysVisible
    />
  );
  const copy = text && <MessageCopyButton text={text} variant="ghost" />;
  const body = (
    <>
      <MessageAuthorHeading>{mine ? gt`You` : name}</MessageAuthorHeading>
      {fileNames && fileNames.length > 0 && (
        <div className="flex flex-wrap gap-2 text-sm">
          {fileLabels(fileNames, gt`File`).map(({ key, label }) => (
            <ContextChip key={key} kind="file">
              <FileIcon />
              <ContextChipLabel dir="auto">{label}</ContextChipLabel>
            </ContextChip>
          ))}
        </div>
      )}
      {text ? (
        <div
          data-assistant-citation-source={mine ? undefined : message.id}
          dir={mine ? markdownProseDirection(text) : undefined}
        >
          <DotMarkdown text={text} mine={mine} panelRef={panelRef} />
        </div>
      ) : !fileNames?.length ? (
        <p className="text-sm text-muted-foreground italic">{gt`Non-text message`}</p>
      ) : null}
    </>
  );
  if (mine) {
    return (
      <article className="group @container flex flex-col items-end gap-1">
        <div
          data-user-message-bubble=""
          className="relative min-w-0 max-w-[80%] space-y-2 rounded-2xl bg-message p-3 text-message-foreground [&_[data-slot=context-chip]]:[--context-chip-message-ink:var(--context-chip-message)]"
        >
          {body}
        </div>
        <div className="flex items-center justify-end gap-2 select-none">
          {timestamp}
          {copy}
        </div>
      </article>
    );
  }
  return (
    <article className="group/assistant relative min-w-0 px-1 py-0.5">
      {body}
      <div className="mt-1.5 flex items-center gap-2 text-xs tabular-nums opacity-0 transition-opacity duration-200 select-none group-hover/assistant:opacity-100 focus-within:opacity-100 pointer-coarse:opacity-100 has-[[aria-describedby]]:opacity-100">
        {copy}
        {timestamp}
      </div>
    </article>
  );
}
