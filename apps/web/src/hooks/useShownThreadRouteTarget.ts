import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { useMatches } from "@tanstack/react-router";
import { useState } from "react";

import {
  getAppModalReturnThreadTarget,
  isAppModalPage,
  isDotPage,
  type ChatTarget,
} from "../components/sidebar/mainAppLocation";
import { useThreadRouteTarget } from "./useThreadRouteTarget";

function threadRouteTargetKey(target: ChatTarget | null) {
  if (!target) return null;
  if (target.kind === "dot") return "dot";
  return target.kind === "server" ? scopedThreadKey(target.threadRef) : target.draftId;
}

/** Settings and Usage render over the thread that opened them; that thread stays the shown one. */
export function useShownThreadRouteTarget() {
  const thread = useThreadRouteTarget();
  // Read matches, not location, so this agrees with the params useThreadRouteTarget reads.
  const page = useMatches({
    select: (matches) => {
      const path = matches.at(-1)?.pathname ?? "";
      return isAppModalPage(path) ? "modal" : isDotPage(path) ? "dot" : "thread";
    },
  });
  const modalOpen = page === "modal";
  const routeTarget: ChatTarget | null = page === "dot" ? { kind: "dot" } : thread;
  const [backgroundTarget, setBackgroundTarget] = useState(() =>
    modalOpen ? getAppModalReturnThreadTarget() : routeTarget,
  );
  if (!modalOpen && threadRouteTargetKey(backgroundTarget) !== threadRouteTargetKey(routeTarget)) {
    setBackgroundTarget(routeTarget);
  }
  const shown = modalOpen ? backgroundTarget : routeTarget;
  return {
    shownTarget: shown?.kind === "dot" ? null : shown,
    showDot: shown?.kind === "dot",
    modalOpen,
  };
}
