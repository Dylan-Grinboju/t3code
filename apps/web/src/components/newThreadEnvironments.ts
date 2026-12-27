import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as Schema from "effect/Schema";

import { useLocalStorage } from "../hooks/useLocalStorage";

const HIDDEN_ENVIRONMENTS_KEY = "t3code:new-thread-hidden-environments";
const HiddenEnvironmentIds = Schema.Array(Schema.String);
const NO_HIDDEN_ENVIRONMENTS: readonly string[] = [];

/** Machines whose projects the new-thread picker leaves out until the user types. */
export function useNewThreadHiddenEnvironments() {
  const [hiddenIds, setHiddenIds] = useLocalStorage(
    HIDDEN_ENVIRONMENTS_KEY,
    NO_HIDDEN_ENVIRONMENTS,
    HiddenEnvironmentIds,
  );
  const hidden: ReadonlySet<string> = new Set(hiddenIds);
  const setHidden = (environmentId: EnvironmentId, isHidden: boolean) =>
    setHiddenIds((current) =>
      isHidden
        ? [...current.filter((id) => id !== environmentId), environmentId]
        : current.filter((id) => id !== environmentId),
    );
  return { hidden, setHidden, reset: () => setHiddenIds(NO_HIDDEN_ENVIRONMENTS) };
}

export interface NewThreadEnvironmentScope {
  /** The machine picked with Ctrl+Tab; null shows every machine that is not hidden. */
  readonly viewing: EnvironmentId | null;
  readonly hidden: ReadonlySet<string>;
  /** A typed query brings hidden machines back. */
  readonly searching: boolean;
}

export function isNewThreadEnvironmentShown(
  environmentId: EnvironmentId,
  scope: NewThreadEnvironmentScope,
): boolean {
  if (scope.viewing !== null) return environmentId === scope.viewing;
  return scope.searching || !scope.hidden.has(environmentId);
}

/** Ctrl+Tab steps from all machines through each one and back to all. */
export function cycleNewThreadEnvironment(
  current: EnvironmentId | null,
  environmentIds: readonly EnvironmentId[],
  direction: 1 | -1,
): EnvironmentId | null {
  const order = [null, ...environmentIds];
  const index = Math.max(0, order.indexOf(current));
  return order[(index + direction + order.length) % order.length] ?? null;
}
