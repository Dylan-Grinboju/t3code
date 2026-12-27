import { useGT } from "gt-react";
import { createContext, type ReactNode, use, useState } from "react";

import { useQuietThreadVisibleTurnItems } from "../../state/entities";
import { Button } from "../ui/button";
import { toastManager } from "../ui/toast";
import { DraftCardScopeContext, type MountedDraft } from "./ForkDraftCard";
import {
  buildDraftBatchText,
  findSentDraftText,
  scanDraftFenceLabels,
  type SelectedDraft,
} from "./forkDraftCard.logic";
import {
  TimelineRowCtx,
  TimelineRowActivityCtx,
  type TimelineRow,
  type TimelineRowActivityState,
} from "./timelineRowContext";

const DRAFT_FENCE = /(?:`{3}|~{3})[ \t]*draft(?:\s|$)/i;

// The batch registers rendered cards. Virtualizing a row must not silently remove its drafts.
export function latestDraftRowKeys(rows: readonly TimelineRow[], runId: string | undefined) {
  const keys: string[] = [];
  if (!runId) return keys;
  for (const row of rows) {
    if (
      row.kind === "message" &&
      row.message.runId === runId &&
      row.message.role === "assistant" &&
      !row.message.streaming &&
      DRAFT_FENCE.test(row.message.text)
    ) {
      keys.push(row.id);
    }
  }
  return keys;
}

interface BatchDraft extends MountedDraft {
  readonly messageId: string;
  readonly runId: string | null;
  readonly threadKey: string;
  readonly position: number;
  readonly checked: boolean;
}

function useDraftBatch() {
  const [drafts, setDrafts] = useState<readonly BatchDraft[]>([]);
  const [sending, setSending] = useState(false);
  return { drafts, setDrafts, sending, setSending };
}

const DraftTurnContext = createContext<{
  runId: string | null;
  threadKey: string;
  batch: ReturnType<typeof useDraftBatch>;
} | null>(null);

export function ForkDraftTurn({
  activity,
  threadKey,
  children,
}: {
  activity: TimelineRowActivityState;
  threadKey: string;
  children: ReactNode;
}) {
  const batch = useDraftBatch();
  return (
    <TimelineRowActivityCtx value={activity}>
      <DraftTurnContext value={{ runId: activity.latestRunId, threadKey, batch }}>
        {children}
      </DraftTurnContext>
    </TimelineRowActivityCtx>
  );
}

export function ForkDraftCardScope({
  messageId,
  runId,
  position,
  itemId,
  text,
  streaming,
  children,
}: {
  messageId: string;
  runId: string | null;
  position: number;
  itemId: string | undefined;
  text: string;
  streaming: boolean;
  children: ReactNode;
}) {
  const ctx = use(TimelineRowCtx);
  const gt = useGT();
  const sendAppMessage = ctx.canOperateThread ? ctx.onSendAppMessage : undefined;
  const hasDraftFence = !streaming && DRAFT_FENCE.test(text);
  const labels = hasDraftFence ? scanDraftFenceLabels(text) : [];
  const turn = hasDraftFence && runId !== null ? use(DraftTurnContext) : null;
  const latest = turn?.runId === runId && turn.threadKey === ctx.routeThreadKey;
  const local = useDraftBatch();
  const { drafts: cards, setDrafts, sending, setSending } = latest ? turn.batch : local;
  const threadKey = ctx.routeThreadKey;
  const drafts = cards.filter((card) => card.threadKey === threadKey && card.runId === runId);

  const items = useQuietThreadVisibleTurnItems(hasDraftFence ? ctx.threadRef : null);
  const index = itemId === undefined ? -1 : items.findIndex((entry) => entry.item.id === itemId);
  const laterUserTexts =
    index < 0
      ? []
      : items
          .slice(index + 1)
          .flatMap((entry) => (entry.item.type === "user_message" ? [entry.item.text] : []));
  const sentText = ({ id, label, original }: Pick<SelectedDraft, "id" | "label" | "original">) =>
    findSentDraftText({
      id,
      label,
      original,
      sameLabelCount: labels.filter((other) => other === label).length,
      laterUserTexts,
    });
  const mount = (draft: MountedDraft) => {
    setDrafts((current) => [
      ...current,
      { ...draft, position, messageId, runId, threadKey, checked: false },
    ]);
    return () => setDrafts((current) => current.filter((item) => item.id !== draft.id));
  };
  const selected = drafts.filter((draft) => draft.checked);
  const allSelected = drafts.every((draft) => draft.checked || !draft.body);
  const toggleAll = () => {
    setDrafts(drafts.map((draft) => ({ ...draft, checked: !allSelected && Boolean(draft.body) })));
  };
  const select = (draft: SelectedDraft, checked: boolean) => {
    setDrafts((current) =>
      current.map((item) => (item.id === draft.id ? { ...item, body: draft.body, checked } : item)),
    );
  };
  const send = (single?: MountedDraft) => {
    const batch = single ? [single] : selected;
    if (!sendAppMessage || sending || !batch.length || batch.some((draft) => !draft.body)) return;
    const prompt = buildDraftBatchText(batch);
    setSending(true);
    void sendAppMessage(prompt, true)
      .then(() => {
        for (const draft of batch) draft.markSent(draft.body);
      })
      .catch((cause: unknown) => {
        toastManager.add({
          type: "error",
          title: gt`Could not send the draft`,
          ...(cause instanceof Error ? { description: cause.message } : {}),
        });
      })
      .finally(() => setSending(false));
  };

  return (
    <DraftCardScopeContext
      value={{
        messageId,
        threadKey,
        multiple: labels.length > 1 || drafts.length > 1 || selected.length > 0,
        mount,
        latest,
        showBatch:
          drafts.length > 0 &&
          drafts.reduce((last, draft) => (draft.position >= last.position ? draft : last))
            .messageId === messageId,
        toggleAll:
          latest && drafts.length > 1 && drafts.some((draft) => draft.body) ? toggleAll : null,
        allSelected,
        streaming,
        send: sendAppMessage ? send : null,
        selected,
        select,
        sending,
        sentText,
      }}
    >
      {children}
    </DraftCardScopeContext>
  );
}

export function ForkDraftBatchAction() {
  const scope = use(DraftCardScopeContext);
  const gt = useGT();
  if (!scope?.send || !scope.showBatch || (!scope.toggleAll && !scope.selected.length)) return null;
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-2">
      {scope.toggleAll ? (
        <Button size="sm" variant="outline" disabled={scope.sending} onClick={scope.toggleAll}>
          {scope.allSelected ? gt`Select none` : gt`Select all`}
        </Button>
      ) : null}
      {scope.selected.length ? (
        <div className="ms-auto">
          <Button
            size="sm"
            disabled={scope.sending || scope.selected.some((draft) => !draft.body)}
            onClick={() => scope.send?.()}
          >
            {gt`Send selected (${{ count: scope.selected.length }})`}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
