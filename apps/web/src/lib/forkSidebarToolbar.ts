import * as Schema from "effect/Schema";

import { useLocalStorage } from "../hooks/useLocalStorage";

export function useHideSidebarToolbar() {
  return useLocalStorage("t3code:fork-hide-sidebar-toolbar", false, Schema.Boolean);
}
