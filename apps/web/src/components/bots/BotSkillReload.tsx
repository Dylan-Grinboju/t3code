import { T, useGT } from "gt-react";
import { FileClockIcon } from "lucide-react";
import { useEffect } from "react";
import { scopedThreadKey, scopeProjectRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { AuthFilesystemReadScope, AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import { type ScopedThreadRef } from "@t3tools/contracts/environment";
import { isHostPath, resolveWorkspaceFilePath } from "@t3tools/shared/path";
import { useAtomValue } from "@effect/atom-react";
import { useOwnerWindow } from "../../lib/ownerWindow";
import { useProject } from "../../state/entities";
import { useEnvironmentScope } from "../../state/session";
import { filesystemEnvironment } from "../../state/filesystem";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { armFreshSession, useFreshSessionArmed } from "../chat/freshSessionArms";
import { Button } from "../ui/button";

export function BotSkillReload({
  threadRef,
  shell,
  compact,
}: {
  threadRef: ScopedThreadRef;
  shell: EnvironmentThreadShell;
  compact: boolean;
}) {
  const gt = useGT();
  const view = useOwnerWindow();
  const { environmentId } = threadRef;
  const key = scopedThreadKey(threadRef);
  const armed = useFreshSessionArmed(key);
  const canRead = useEnvironmentScope(environmentId, AuthFilesystemReadScope);
  const canOperate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const supported = useAtomValue(
    serverEnvironment.configValueAtom(environmentId),
    (config) => config?.environment.capabilities.freshContext === true,
  );
  const project = useProject(scopeProjectRef(environmentId, shell.projectId));
  const cwd = shell.worktreePath ?? project?.workspaceRoot;
  const configured = shell.bot?.skillPath ?? "";
  const path = isHostPath(configured)
    ? configured
    : cwd
      ? resolveWorkspaceFilePath(configured, cwd)
      : null;
  const lastMessage =
    shell.latestUserAuthoredMessageAt === undefined
      ? shell.latestUserMessageAt
      : shell.latestUserAuthoredMessageAt;
  const enabled = supported && canRead && canOperate && !armed && !!lastMessage && !!path;
  const query = enabled
    ? filesystemEnvironment.getMetadata({
        environmentId,
        input: { paths: [path], includeModifiedAt: true },
      })
    : null;
  const { data, refresh } = useEnvironmentQuery(query);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a skill can be edited in another program while this chat is open.
  useEffect(() => {
    if (!query) return;
    const check = () => {
      if (!view.document.hidden) refresh();
    };
    const timer = view.setInterval(check, 15000);
    view.addEventListener("focus", check);
    view.document.addEventListener("visibilitychange", check);
    return () => {
      view.clearInterval(timer);
      view.removeEventListener("focus", check);
      view.document.removeEventListener("visibilitychange", check);
    };
  }, [query, refresh, view]);
  const modified = data?.entries[0]?.modifiedAtMs;
  if (!enabled || modified === undefined || modified <= Date.parse(lastMessage)) return null;
  return (
    <Button
      variant="outline"
      size={compact ? "icon-xs" : "micro"}
      title={gt`Skill changed since your last message. Start a fresh session with your next message.`}
      onClick={() => armFreshSession(key)}
    >
      {compact && <FileClockIcon aria-hidden />}
      <span className={compact ? "sr-only" : "max-w-44 truncate"}>
        <T>Skill changed · Reload</T>
      </span>
    </Button>
  );
}
