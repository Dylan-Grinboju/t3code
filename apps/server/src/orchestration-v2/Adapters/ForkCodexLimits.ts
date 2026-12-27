import type { ServerSettings } from "@t3tools/contracts/settings";

export const CODEX_LIMIT_KEY = "agents.max_concurrent_threads_per_session";

export function codexSubagentLimit(
  limits: ServerSettings["codexSubagentLimits"] | undefined,
  effort: string | undefined,
): number | undefined {
  if (!limits?.enabled || !effort || !Object.hasOwn(limits, effort)) {
    return undefined;
  }
  const value = limits[effort as keyof typeof limits];
  return typeof value === "number" ? value : undefined;
}
