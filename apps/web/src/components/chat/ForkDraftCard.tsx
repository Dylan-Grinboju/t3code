import { isMacPlatform } from "@t3tools/shared/keybindingMatching";
import * as Hash from "effect/Hash";
import { useGT } from "gt-react";
import { CheckIcon, PencilLineIcon } from "lucide-react";
import { createContext, type ReactNode, use, useRef, useState } from "react";

import { useStableCallback } from "../../hooks/useStableCallback";
import { LRUCache } from "../../lib/lruCache";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Textarea } from "../ui/textarea";
import { type SelectedDraft, normalizeDraftText } from "./forkDraftCard.logic";

export interface MountedDraft extends SelectedDraft {
  readonly markSent: (body: string) => void;
}

export interface DraftCardScope {
  readonly messageId: string;
  readonly threadKey: string;
  readonly multiple: boolean;
  readonly latest: boolean;
  readonly showBatch: boolean;
  readonly toggleAll: (() => void) | null;
  readonly allSelected: boolean;
  readonly mount: (draft: MountedDraft) => () => void;
  readonly streaming: boolean;
  readonly send: ((draft?: MountedDraft) => void) | null;
  readonly selected: readonly SelectedDraft[];
  readonly select: (draft: SelectedDraft, checked: boolean) => void;
  readonly sending: boolean;
  readonly sentText: (draft: Pick<SelectedDraft, "id" | "label" | "original">) => string | null;
}

export const DraftCardScopeContext = createContext<DraftCardScope | null>(null);

// Virtualized messages remount as you scroll, including drafts from older turns.
type LocalDraft = { text: string; status: "editing" | "discarded" | "sent" };
const localDrafts = new LRUCache<LocalDraft>(256, 2 * 1024 * 1024);

export function ForkDraftCardFence({
  label,
  code,
  offset,
  children,
}: {
  label: string | null;
  code: string;
  offset: number;
  children: ReactNode;
}) {
  const scope = use(DraftCardScopeContext);
  if (!scope || scope.streaming) return children;
  const original = normalizeDraftText(code);
  // The absolute fence position stays the same when a streamed reply remounts as one block.
  const id = (
    Hash.string(JSON.stringify([scope.messageId, offset, label, original])) >>> 0
  ).toString(36);
  const editKey = `${scope.threadKey}:${id}`;
  return (
    <DraftCard
      key={editKey}
      editKey={editKey}
      id={id}
      offset={offset}
      scope={scope}
      label={label}
      original={original}
    />
  );
}

function DraftCard({
  editKey,
  id,
  offset,
  scope,
  label,
  original,
}: {
  editKey: string;
  id: string;
  offset: number;
  scope: DraftCardScope;
  label: string | null;
  original: string;
}) {
  const gt = useGT();
  const selected = scope.selected.find((draft) => draft.id === id);
  const [{ text, status }, setDraft] = useState<LocalDraft>(
    () => localDrafts.get(editKey) ?? { text: selected?.body ?? original, status: "editing" },
  );
  const remember = (next: LocalDraft) => {
    localDrafts.set(editKey, next, 2 * (editKey.length + next.text.length));
    setDraft(next);
  };
  const sent = status === "sent" ? text : scope.sentText({ id, label, original });
  const sending = scope.sending;
  const edited = text !== original;
  const mac = isMacPlatform(navigator.platform);
  const sendShortcut = mac ? "⌘↵" : "Ctrl+Enter";
  const body = normalizeDraftText(text);
  const rootRef = useRef<HTMLDivElement>(null);
  const keepFocus = () => {
    const root = rootRef.current;
    if (root?.contains(root.ownerDocument.activeElement)) root.focus({ preventScroll: true });
  };

  const draft: MountedDraft = {
    id,
    label,
    body,
    offset,
    original,
    markSent: (value) => remember({ text: value, status: "sent" }),
  };
  const register = useStableCallback((element: HTMLDivElement | null) => {
    if (element) return scope.mount(draft);
  });
  const edit = (value: string) => {
    remember({ text: value, status: "editing" });
    scope.select({ ...draft, body: normalizeDraftText(value) }, Boolean(selected));
  };
  const send = () => {
    if (!scope.send || sending || !body) return;
    keepFocus();
    scope.send(draft);
  };
  const setDiscardedState = (next: boolean) => {
    keepFocus();
    remember({ text, status: next ? "discarded" : "editing" });
  };

  return (
    <div ref={rootRef} tabIndex={-1} className="outline-none">
      {status === "discarded" && sent === null ? (
        <div className="my-[0.65rem] flex items-center gap-2 rounded-lg border border-dashed border-border px-3 py-1 text-xs text-muted-foreground">
          <span className="min-w-0 flex-1 truncate">
            {label === null ? gt`Discarded draft` : gt`Discarded draft · ${{ label }}`}
          </span>
          <Button size="xs" variant="ghost" onClick={() => setDiscardedState(false)}>
            {gt({ context: "verb, restores a discarded draft" })`Undo`}
          </Button>
        </div>
      ) : (
        <div className="my-[0.65rem] overflow-hidden rounded-lg border border-border bg-card text-start has-focus-visible:border-ring">
          <div
            key={scope.latest ? "turn" : "message"}
            ref={scope.send && sent === null && Number.isFinite(offset) ? register : undefined}
            className="flex min-h-8 items-center gap-2 border-b border-border px-3 py-1 text-xs"
          >
            {scope.send && scope.multiple && sent === null && Number.isFinite(offset) ? (
              <Checkbox
                aria-label={label ? gt`Select draft for ${{ label }}` : gt`Select draft`}
                checked={Boolean(selected)}
                disabled={sending || (!selected && !body)}
                onCheckedChange={(checked) => scope.select(draft, checked)}
              />
            ) : (
              <PencilLineIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
            )}
            <span className="min-w-0 flex-1 truncate font-medium">
              {label ??
                gt({ context: "noun, a message the agent wrote for the user to send" })`Draft`}
            </span>
            {sent !== null ? (
              <Badge variant="success" size="sm">
                <CheckIcon aria-hidden />
                {gt({ context: "draft state" })`Sent`}
              </Badge>
            ) : edited ? (
              <Badge variant="warning" size="sm">
                {gt({ context: "draft state" })`Edited`}
              </Badge>
            ) : null}
          </div>
          {sent !== null ? (
            <div className="whitespace-pre-wrap px-3 py-2 text-sm">{sent}</div>
          ) : (
            <>
              <Textarea
                unstyled
                className="block"
                aria-label={gt`Draft text`}
                value={text}
                readOnly={sending}
                onChange={(event) => edit(event.target.value)}
                onKeyDown={(event) => {
                  if (sending) return;
                  if (event.key === "Escape" && edited) {
                    event.preventDefault();
                    event.stopPropagation();
                    edit(original);
                  } else if (
                    event.key === "Enter" &&
                    (mac ? event.metaKey : event.ctrlKey) &&
                    !event.nativeEvent.isComposing
                  ) {
                    event.preventDefault();
                    event.stopPropagation();
                    send();
                  }
                }}
              />
              <div className="flex items-center gap-1.5 border-t border-border px-3 py-1">
                <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground max-sm:invisible">
                  {scope.send ? gt`${{ sendShortcut }} to send · Esc to revert` : gt`Esc to revert`}
                </span>
                <Button
                  size="xs"
                  variant="ghost"
                  disabled={sending}
                  onClick={() => setDiscardedState(true)}
                >
                  {gt({ context: "verb, hides a draft" })`Discard`}
                </Button>
                {scope.send ? (
                  <Button
                    size="xs"
                    variant={scope.selected.length ? "outline" : "default"}
                    disabled={sending || body.length === 0}
                    onClick={send}
                  >
                    {gt({ context: "verb, sends a draft" })`Send`}
                  </Button>
                ) : null}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
