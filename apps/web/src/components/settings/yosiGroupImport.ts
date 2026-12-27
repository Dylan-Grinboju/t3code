import { ThreadGroup } from "@t3tools/contracts/orchestrationV2";
import { type EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  currentThreadGroup,
  threadGroupName,
  threadGroups,
} from "@t3tools/client-runtime/state/thread-groups";
import * as Schema from "effect/Schema";

import { useLocalStorage } from "../../hooks/useLocalStorage";

const legacyYosiGroupsKey = "t3code:yosi-thread-groups";
const yosiImportProgressKey = "t3code:yosi-group-import-progress";

const LegacyYosiGroups = Schema.Array(
  Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    threadKeys: Schema.Array(Schema.String),
  }),
);
const YosiImportProgress = Schema.Array(Schema.String);

const NO_GROUPS: typeof LegacyYosiGroups.Type = [];
const NO_PROGRESS: typeof YosiImportProgress.Type = [];

export function useYosiGroupImport() {
  const [groups] = useLocalStorage(legacyYosiGroupsKey, NO_GROUPS, LegacyYosiGroups);
  const [progress, setProgress] = useLocalStorage(
    yosiImportProgressKey,
    NO_PROGRESS,
    YosiImportProgress,
  );
  return {
    pending: pendingYosiMemberships(groups, progress),
    recordCompleted: (keys: readonly string[]) =>
      setProgress((previous) => [...new Set([...previous, ...keys])]),
  };
}

export function pendingYosiMemberships(
  groups: typeof LegacyYosiGroups.Type,
  completed: typeof YosiImportProgress.Type,
) {
  const imported = new Set(completed);
  return groups.flatMap(({ id, name, threadKeys }) =>
    [...new Set(threadKeys)].flatMap((threadKey) => {
      const key = `${id}:${threadKey}`;
      return imported.has(key) ? [] : [{ key, threadKey, group: { id, name } }];
    }),
  );
}

type GroupImportThread = Pick<EnvironmentThreadShell, "id" | "environmentId" | "group">;

export function planYosiGroupImport(
  pending: ReturnType<typeof pendingYosiMemberships>,
  threads: readonly GroupImportThread[],
  eligibleEnvironments: ReadonlySet<EnvironmentId>,
) {
  const available = threads.filter((thread) => eligibleEnvironments.has(thread.environmentId));
  const threadsByKey = new Map(
    available.map((thread) => [
      scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)),
      thread,
    ]),
  );
  const existingGroups = new Map<string, ThreadGroup>();
  for (const [id, members] of threadGroups(available)) {
    existingGroups.set(id, currentThreadGroup(members[0]!.group!, members));
  }
  const changes: Array<{ key: string; thread: GroupImportThread; group: ThreadGroup }> = [];
  const completed: string[] = [];
  let conflicts = 0;
  let unavailable = 0;
  const validGroup = Schema.is(ThreadGroup);

  for (const { key, threadKey, group } of pending) {
    const thread = threadsByKey.get(threadKey);
    if (!thread) {
      unavailable += 1;
    } else if (thread.group?.id === group.id) {
      completed.push(key);
    } else if (thread.group) {
      conflicts += 1;
    } else {
      const target = existingGroups.get(group.id) ?? {
        id: group.id,
        name: threadGroupName(group.name),
      };
      if (validGroup(target)) changes.push({ key, thread, group: target });
      else unavailable += 1;
    }
  }
  return { changes, completed, conflicts, unavailable };
}
