import { msg, T, useGT, useMessages } from "gt-react";
import type { MessageResolver } from "../../i18n/messages";
import { useAtomValue } from "@effect/atom-react";
import { refreshUsageLimits } from "@t3tools/client-runtime/state/usage";
import { collectLimitAccounts, collectLimitPools } from "@t3tools/shared/usageLimits";
import { formatDuration } from "@t3tools/shared/usageLimitsCopy";
import * as Schema from "effect/Schema";
import { useEffect, useEffectEvent, type ReactNode } from "react";

import { useLocalStorage } from "../../hooks/useLocalStorage";
import { useNowMinute } from "../../hooks/useNowMinute";
import { cn } from "../../lib/utils";
import { environmentPresentations } from "../../state/presentation";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { SidebarMenuButton, SidebarMenuItem } from "../ui/sidebar";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { barColor } from "../usage/UsageLimits";
import { sidebarUsageRows, type SidebarUsageRow } from "./sidebarUsage";

const USAGE_BARS_MEASURE_KEY = "t3code:sidebar-usage-bars-measure";
const UsageBarsMeasure = Schema.Literals(["remaining", "used"]);
export type UsageBarsMeasure = typeof UsageBarsMeasure.Type;

/** Whether the sidebar usage bars fill with the quota left or the quota spent. */
export function useUsageBarsMeasure() {
  return useLocalStorage<UsageBarsMeasure, UsageBarsMeasure>(
    USAGE_BARS_MEASURE_KEY,
    "remaining",
    UsageBarsMeasure,
  );
}

function measured(row: SidebarUsageRow, measure: UsageBarsMeasure) {
  const used = measure === "used";
  return {
    percent: used ? 100 - row.remainingPercent : row.remainingPercent,
    tick:
      row.evenPacePercent === null ? null : used ? 100 - row.evenPacePercent : row.evenPacePercent,
  };
}

const REFRESH_INTERVAL_MS = 10 * 60_000;

/** Keeps provider limits fresh while the sidebar shows them; the shared throttle spaces the probes. */
function useLimitsAutoRefresh() {
  const presentations = useAtomValue(environmentPresentations.presentationsAtom);
  const refreshProviders = useAtomCommand(serverEnvironment.refreshProviders, {
    reportFailure: false,
  });
  const refresh = useEffectEvent(() => {
    if (document.visibilityState !== "visible") return;
    for (const [environmentId, presentation] of presentations) {
      if (presentation.connection.phase !== "connected" || presentation.serverConfig === null)
        continue;
      void refreshUsageLimits(
        environmentId,
        () => refreshProviders({ environmentId, input: {} }),
        true,
      ).catch(() => {});
    }
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- polls provider limits on the server while the sidebar is mounted, on focus and on an interval
  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, REFRESH_INTERVAL_MS);
    window.addEventListener("focus", refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, []);
}

function paceText(row: SidebarUsageRow, resolve: MessageResolver) {
  const delta = row.projection?.paceDelta;
  if (delta === undefined) return null;
  if (row.pace === "on") return resolve(msg("On pace"));
  return delta > 0
    ? resolve(msg`${{ points: delta }} percentage points ahead of pace`)
    : resolve(msg`${{ points: -delta }} percentage points behind pace`);
}

function projectionText(row: SidebarUsageRow, now: number, resolve: MessageResolver) {
  const projection = row.projection;
  if (!projection) return null;
  if (projection.runsOutBeforeResetMs !== null) {
    return projection.runsOutBeforeResetMs <= 60_000
      ? resolve(msg("At this rate it runs out right at the reset."))
      : resolve(
          msg`At this rate it runs out ${{ duration: formatDuration(projection.runsOutBeforeResetMs, resolve) }} before the reset.`,
        );
  }
  const percent = projection.leftAtReset;
  return row.resetsAt === null
    ? resolve(msg`At this rate ${{ percent }}% is left when it resets.`)
    : resolve(
        msg`At this rate ${{ percent }}% is left when it resets in ${{ duration: formatDuration(row.resetsAt - now, resolve) }}.`,
      );
}

function UsageBarRow({
  row,
  measure,
}: {
  readonly row: SidebarUsageRow;
  readonly measure: UsageBarsMeasure;
}) {
  const color = barColor(row.driver);
  const { percent, tick } = measured(row, measure);
  return (
    <span className="flex h-3 items-center gap-1">
      <ProviderInstanceIcon
        driverKind={row.driver}
        displayName={row.label}
        className="size-3 @max-[2.5rem]/usage:hidden"
        iconClassName="size-3"
      />
      <span className="relative h-1.5 min-w-0 flex-1 rounded-full bg-muted">
        <span
          className="absolute inset-y-0 left-0 rounded-full opacity-70"
          style={{ width: `${percent}%`, backgroundColor: color }}
        />
        {tick !== null ? (
          <span
            className="absolute -inset-y-0.5 w-0.5 -translate-x-1/2 rounded-full bg-foreground"
            style={{ left: `clamp(1px, ${tick}%, calc(100% - 1px))` }}
          />
        ) : null}
      </span>
      <span
        className={cn(
          "w-7 text-right text-3xs leading-none tabular-nums @max-[4.75rem]/usage:hidden",
          row.pace === "ahead" ? "text-warning" : "text-muted-foreground",
        )}
      >
        {percent}%
      </span>
    </span>
  );
}

/**
 * Codex weekly, Claude session, and Claude weekly limits as small bars in place of the Usage
 * button. Each tick marks even spending; the number is the bar's percent, amber when ahead of pace.
 */
export function SidebarUsageBars(props: {
  readonly onOpen: () => void;
  readonly fallback: ReactNode;
}) {
  useLimitsAutoRefresh();
  const gt = useGT();
  const [measure] = useUsageBarsMeasure();
  const presentations = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  const messages = useMessages();
  const nowMinute = useNowMinute();
  const now = Date.parse(`${nowMinute}:00Z`);
  const rows = sidebarUsageRows(
    collectLimitPools(collectLimitAccounts(presentations), now),
    now,
  ).map((row) => {
    const label = messages(row.label);
    const { percent } = measured(row, measure);
    const summary =
      measure === "used"
        ? gt`${{ label }}: ${{ used: percent }}% used`
        : gt`${{ label }}: ${{ remaining: percent }}% left`;
    return { ...row, label, summary };
  });
  if (rows.length === 0) return props.fallback;
  const label = gt`Usage: ${{ limits: rows.map((row) => row.summary).join(", ") }}`;

  return (
    <SidebarMenuItem data-sidebar-usage="" className="@container/usage min-w-0 grow basis-8">
      <Tooltip>
        <TooltipTrigger
          render={
            <SidebarMenuButton
              className="relative"
              aria-label={label}
              onClick={props.onOpen}
              size="lg"
            />
          }
        >
          <span className="absolute inset-x-1 flex flex-col gap-1">
            {rows.map((row) => (
              <UsageBarRow key={row.key} row={row} measure={measure} />
            ))}
          </span>
        </TooltipTrigger>
        <TooltipPopup side="top">
          <div className="flex flex-col gap-2">
            {rows.map((row) => {
              const pace = paceText(row, messages);
              const projection = projectionText(row, now, messages);
              return (
                <div key={row.key} className="flex flex-col gap-0.5">
                  <span className="text-foreground">
                    {row.summary}
                    {pace ? ` · ${pace}` : ""}
                  </span>
                  {projection ? <span className="text-muted-foreground">{projection}</span> : null}
                </div>
              );
            })}
            <span className="text-muted-foreground">
              <T>The line is where even spending would be.</T>
            </span>
          </div>
        </TooltipPopup>
      </Tooltip>
    </SidebarMenuItem>
  );
}
