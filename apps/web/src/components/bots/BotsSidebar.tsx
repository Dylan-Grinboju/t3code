import { useDotEnabled } from "../../hooks/useDotEnabled";
import { useGT } from "gt-react";
import { PinIcon } from "lucide-react";
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import { type ContextMenuSource } from "@t3tools/contracts/ipc";
import { type ScopedThreadRef } from "@t3tools/contracts/environment";
import { BotAvatar, BotStatusLabel } from "./BotIdentity";
import { useState, useSyncExternalStore, type MouseEvent as ReactMouseEvent } from "react";
import { readEnvironmentScope } from "../../state/session";
import { contextMenuSourceOf } from "../../contextMenuSource";
import { cn } from "../../lib/utils";
import { useUiStateStore } from "../../uiStateStore";
import { resolveThreadLastVisitedAt } from "../Sidebar.logic";
import { ThreadRenameInput } from "../sidebar/SidebarThreadRow";
import { Kbd } from "../ui/kbd";
import { botStatus } from "./botPresentation";
import { Link } from "@tanstack/react-router";
import { useSidebarMobile } from "../ui/sidebar";

const botRowClassName =
  "group flex w-full items-center gap-2 rounded-lg border border-transparent px-2.5 py-1.5 text-left hover:bg-sidebar-row-hover focus-visible:outline-2 focus-visible:outline-ring motion-safe:transition-colors";

type BotRowProps = {
  activeKey: string | null;
  renamingKey: string | null;
  renamingTitle: string;
  jumpLabelByKey: ReadonlyMap<string, string> | null;
  onOpen: (ref: ScopedThreadRef) => void;
  onContextMenu: (
    ref: ScopedThreadRef,
    position: { x: number; y: number },
    source: ContextMenuSource,
  ) => void;
  revealActiveRow: (row: HTMLElement | null, key: string) => (() => void) | undefined;
  onStartRename: (ref: ScopedThreadRef, title: string) => void;
  onRenameTitleChange: (title: string) => void;
  onCommitRename: (ref: ScopedThreadRef, title: string) => void;
  onCancelRename: () => void;
};

function createDotUnreadStore() {
  let unread = false;
  return {
    read: () => unread,
    subscribe(notify: () => void) {
      return (
        window.desktopBridge?.watchDotUnread?.((value) => {
          unread = value;
          notify();
        }) ?? (() => {})
      );
    },
  };
}

export function BotsSidebar({
  bots,
  ...rowProps
}: BotRowProps & { bots: ReadonlyArray<EnvironmentThreadShell> }) {
  const gt = useGT();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const [dotEnabled] = useDotEnabled();
  const [updates] = useState(createDotUnreadStore);
  const unread = useSyncExternalStore(updates.subscribe, updates.read);
  if (bots.length === 0 && !dotEnabled) return null;
  return (
    <nav
      aria-label={gt`Bots`}
      className="max-h-[30vh] shrink-0 overflow-y-auto border-b border-sidebar-border pb-2"
    >
      {bots.map((bot) => (
        <BotRow
          key={scopedThreadKey(scopeThreadRef(bot.environmentId, bot.id))}
          bot={bot}
          {...rowProps}
        />
      ))}
      {dotEnabled && (
        <Link
          to="/dot"
          className={botRowClassName}
          activeProps={{ className: "border-primary/15 bg-sidebar-row-active shadow-xs" }}
          onClick={() => {
            if (isMobile) setOpenMobile(false);
          }}
        >
          <BotAvatar compact />
          <span className="min-w-0 flex-1 truncate text-xs font-medium">{gt`ChatGPT Dot`}</span>
          {unread && (
            <span className="flex shrink-0 items-center gap-1.5 text-2xs text-primary">
              <span aria-hidden className="size-1.5 rounded-full bg-current" />
              {gt`New update`}
            </span>
          )}
        </Link>
      )}
    </nav>
  );
}

function BotRow({ bot, ...props }: BotRowProps & { bot: EnvironmentThreadShell }) {
  const gt = useGT();
  const ref = scopeThreadRef(bot.environmentId, bot.id);
  const key = scopedThreadKey(ref);
  const localLastVisitedAt = useUiStateStore((state) => state.threadLastVisitedAtById[key]);
  const status = botStatus({
    ...bot,
    lastVisitedAt: resolveThreadLastVisitedAt(bot.lastVisitedAt, localLastVisitedAt) ?? null,
  });
  const jumpLabel = props.jumpLabelByKey?.get(key) ?? null;
  const className = cn(
    botRowClassName,
    props.activeKey === key && "border-primary/15 bg-sidebar-row-active shadow-xs",
  );
  const handleContextMenu = (event: ReactMouseEvent) => {
    event.preventDefault();
    props.onContextMenu(ref, { x: event.clientX, y: event.clientY }, contextMenuSourceOf(event));
  };
  const statusLine = (
    <span
      className={cn(
        "flex shrink-0 items-center gap-1.5 text-2xs",
        status.needsYou && "mt-0.5",
        status.colorClass,
      )}
    >
      <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-current" />
      <span className="truncate">
        <BotStatusLabel status={status} />
      </span>
    </span>
  );
  if (props.renamingKey === key) {
    return (
      <div className={className} data-sidebar-row={key}>
        <BotAvatar
          glyph={bot.bot?.glyph}
          color={bot.bot?.iconColor}
          needsYou={status.needsYou}
          compact={!status.needsYou}
        />
        <span className={cn("min-w-0 flex-1", !status.needsYou && "flex items-center gap-2")}>
          <span className="flex min-w-0 flex-1">
            <ThreadRenameInput
              title={props.renamingTitle}
              onTitleChange={props.onRenameTitleChange}
              onCommit={() => props.onCommitRename(ref, props.renamingTitle)}
              onCancel={props.onCancelRename}
            />
          </span>
          {statusLine}
        </span>
      </div>
    );
  }
  return (
    <button
      type="button"
      data-sidebar-row={key}
      ref={props.activeKey === key ? (row) => props.revealActiveRow(row, key) : undefined}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget || event.key !== "F2") return;
        if (!readEnvironmentScope(ref.environmentId, AuthOrchestrationOperateScope)) return;
        event.preventDefault();
        props.onStartRename(ref, bot.title);
      }}
      aria-current={props.activeKey === key ? "page" : undefined}
      onClick={() => props.onOpen(ref)}
      onContextMenu={handleContextMenu}
      className={className}
    >
      <BotAvatar
        glyph={bot.bot?.glyph}
        color={bot.bot?.iconColor}
        needsYou={status.needsYou}
        compact={!status.needsYou}
      />
      <span className={cn("min-w-0 flex-1", !status.needsYou && "flex items-center gap-2")}>
        <span className="flex min-w-0 flex-1 items-center gap-1.5 text-xs font-medium">
          <span className="truncate">{bot.title}</span>
          {bot.pinnedAt != null && (
            <PinIcon
              role="img"
              aria-label={gt`Pinned`}
              className="size-3 shrink-0 text-muted-foreground"
            />
          )}
          {!!bot.waitingReviews?.length && (
            <span
              className="shrink-0 rounded-full bg-warning-surface px-1.5 text-2xs text-warning-foreground tabular-nums"
              aria-label={gt`Waiting reviews (${{ count: bot.waitingReviews.length }})`}
            >
              {bot.waitingReviews.length}
            </span>
          )}
        </span>
        {statusLine}
      </span>
      {jumpLabel ? (
        <Kbd aria-hidden data-jump-hint>
          {jumpLabel}
        </Kbd>
      ) : null}
    </button>
  );
}
