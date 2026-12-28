import { msg, useGT, useMessages } from "gt-react";
import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { selectProjectGroupingSettings } from "@t3tools/client-runtime/state/project-grouping";
import { filterVisibleThreadListThreads } from "@t3tools/client-runtime/state/thread-list";
import { Link } from "@tanstack/react-router";
import {
  CircleAlertIcon,
  CircleCheckIcon,
  CircleDashedIcon,
  CircleDotIcon,
  ClockIcon,
} from "lucide-react";

import { useClientSettings } from "../../hooks/useSettings";
import { useSidebarProjectGroups } from "../../hooks/useSidebarProjectGroups";
import { cn } from "../../lib/utils";
import { workspaceAreaProps } from "../../lib/workspaceFocus";
import { resolveSidebarProjectScope } from "../../sidebarProjectGrouping";
import { useDelegatedUnderParent, useQuietThreadShells } from "../../state/entities";
import { liveShellEnvironmentIdsAtom } from "../../state/shell";
import { buildThreadRouteParams } from "../../threadRoutes";
import { useUiStateStore } from "../../uiStateStore";
import { visibleBots } from "../bots/botPresentation";
import {
  resolveThreadListStatus,
  type ThreadListStatus,
} from "@t3tools/client-runtime/state/thread-status";
import { ScrollArea } from "../ui/scroll-area";
import { useSidebar } from "../ui/sidebar";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";

const STATUS_INDICATORS = {
  connecting: { label: msg("Connecting"), icon: CircleDashedIcon, color: "text-info-foreground" },
  reconnecting: {
    label: msg("Reconnecting"),
    icon: CircleDashedIcon,
    color: "text-info-foreground",
  },
  offline: { label: msg("Disconnected"), icon: CircleDotIcon, color: "text-muted-foreground" },
  action: { label: msg("Action needed"), icon: CircleAlertIcon, color: "text-warning-foreground" },
  approval: {
    label: msg("Approval needed"),
    icon: CircleAlertIcon,
    color: "text-warning-foreground",
  },
  input: { label: msg("Input needed"), icon: CircleAlertIcon, color: "text-warning-foreground" },
  request: { label: msg("Reply needed"), icon: CircleAlertIcon, color: "text-warning-foreground" },
  preparing: { label: msg("Setting up"), icon: CircleDashedIcon, color: "text-info-foreground" },
  working: { label: msg("Working"), icon: CircleDashedIcon, color: "text-info-foreground" },
  waiting: { label: msg("Waiting"), icon: ClockIcon, color: "text-muted-foreground" },
  failed: { label: msg("Failed"), icon: CircleAlertIcon, color: "text-destructive" },
  limited: { label: msg("Usage limit"), icon: CircleAlertIcon, color: "text-warning-foreground" },
  ready: { label: msg("Finished"), icon: CircleCheckIcon, color: "text-success-foreground" },
} satisfies Record<
  ThreadListStatus,
  { label: string; icon: typeof CircleAlertIcon; color: string }
>;

function StatusStripThreads() {
  const gt = useGT();
  const messages = useMessages();
  const excluded = new Set(useUiStateStore((state) => state.sidebarExcludedEnvironmentIds));
  const groups = useSidebarProjectGroups(excluded);
  const keys = useUiStateStore((state) => state.sidebarProjectScopeKeys);
  const settings = useClientSettings(selectProjectGroupingSettings);
  const { scopedProjectKeys } = resolveSidebarProjectScope({ groups, keys, settings });
  const delegatedUnderParent = useDelegatedUnderParent();
  const threads = useQuietThreadShells().filter((thread) => !excluded.has(thread.environmentId));
  const listed = filterVisibleThreadListThreads(
    threads.filter((thread) => thread.bot == null),
    { scopedProjectKeys, delegatedUnderParent },
  );
  const liveEnvironments = useAtomValue(liveShellEnvironmentIdsAtom);

  return [...visibleBots(threads), ...listed].map((thread) => {
    const ref = scopeThreadRef(thread.environmentId, thread.id);
    const status = resolveThreadListStatus(thread);
    const indicator = !liveEnvironments.has(thread.environmentId)
      ? STATUS_INDICATORS.offline
      : status === "ready" && thread.latestRun === null
        ? { label: msg("Not started"), icon: CircleDotIcon, color: "text-muted-foreground" }
        : STATUS_INDICATORS[status];
    const Icon = indicator.icon;
    const label = gt`${{ title: thread.title }}: ${{ status: messages(indicator.label) }}`;
    return (
      <Tooltip key={scopedThreadKey(ref)}>
        <TooltipTrigger
          render={
            <Link
              to="/$environmentId/$threadId"
              params={buildThreadRouteParams(ref)}
              aria-label={label}
              className="flex size-7 shrink-0 items-center justify-center rounded hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
              activeProps={{
                className: "bg-accent",
                "aria-current": "page",
                "data-workspace-focus-default": "",
              }}
            />
          }
        >
          <Icon aria-hidden="true" className={cn("size-3.5", indicator.color)} />
        </TooltipTrigger>
        <TooltipPopup side="right">{label}</TooltipPopup>
      </Tooltip>
    );
  });
}

export function SidebarStatusStrip() {
  const gt = useGT();
  const { displayMode, isMobile, hoverOpen } = useSidebar();
  // Stays mounted under a hover-revealed sidebar so it does not flash while the panel slides.
  if (isMobile || displayMode !== "strip") return null;

  return (
    <nav
      {...workspaceAreaProps("sidebar", 0)}
      aria-label={gt`Chat status strip`}
      data-sidebar-status-strip=""
      inert={hoverOpen}
      className="fixed inset-y-0 left-0 z-20 flex w-(--sidebar-strip-width) flex-col border-r border-sidebar-border bg-sidebar pb-2 pt-(--workspace-topbar-height)"
    >
      <ScrollArea viewportTabIndex={-1}>
        <div className="flex flex-col items-center">
          <StatusStripThreads />
        </div>
      </ScrollArea>
    </nav>
  );
}
