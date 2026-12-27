import { msg } from "gt-react";
import type { EnvironmentThreadShell, ThreadStructure } from "@t3tools/client-runtime/state/shell";
import {
  canBeThreadBot,
  type OrchestrationV2PendingBackgroundTask,
} from "@t3tools/contracts/orchestrationV2";
import { type ThreadId } from "@t3tools/contracts/baseSchemas";
import { resolveThreadStatusPill } from "../Sidebar.logic";

export function isVisibleBot(thread: EnvironmentThreadShell) {
  return (
    thread.bot != null &&
    canBeThreadBot(thread) &&
    thread.archivedAt === null &&
    thread.deletedAt === null
  );
}

export function visibleBots(threads: ReadonlyArray<EnvironmentThreadShell>) {
  return threads
    .filter(isVisibleBot)
    .toSorted(
      (left, right) =>
        Number(right.pinnedAt != null) - Number(left.pinnedAt != null) ||
        left.title.localeCompare(right.title) ||
        left.id.localeCompare(right.id),
    );
}

export function backgroundTasksOutsideBotWork(
  tasks: ReadonlyArray<OrchestrationV2PendingBackgroundTask>,
) {
  return tasks.filter((task) => task.kind !== "subagent");
}

export function botStatus(thread: EnvironmentThreadShell) {
  const status = resolveThreadStatusPill({
    thread:
      thread.bot != null && thread.pendingBackgroundTasks
        ? {
            ...thread,
            pendingBackgroundTasks: backgroundTasksOutsideBotWork(thread.pendingBackgroundTasks),
          }
        : thread,
  });
  return {
    label: status?.label === "Completed" ? msg("New update") : (status?.label ?? msg("Ready")),
    colorClass: status?.colorClass ?? "text-muted-foreground",
    needsYou:
      status?.label === "Needs you" ||
      status?.label === "Pending Approval" ||
      status?.label === "Awaiting Input" ||
      status?.label === "Guest Request" ||
      status?.label === "Plan Ready",
  };
}

export function botCreatedConversations(projection: Pick<ThreadStructure, "turnItems"> | null) {
  const conversations = new Map<ThreadId, string>();
  for (const item of projection?.turnItems ?? []) {
    if (item.type === "thread_created")
      conversations.set(item.targetThreadId, item.title ?? "Work conversation");
  }
  return [...conversations].map(([threadId, title]) => ({ threadId, title }));
}

export const BOT_RELATIONSHIP_LABELS = {
  related: msg("Related conversations"),
  active: msg("Background workers"),
  previous: msg("Finished workers"),
  lineageTitle: msg("Work details"),
  lineageHeadingId: "bot-work-details-heading",
  sideChatsHeadingId: "bot-work-side-chats-heading",
};

export type ThreadRelationshipLabels = Record<keyof typeof BOT_RELATIONSHIP_LABELS, string>;
