import * as Schema from "effect/Schema";

import { readLocalStorageValue, useLocalStorage } from "./useLocalStorage";

export const DOT_ENABLED_KEY = "t3code:fork-dot-enabled";

export function isDotSupported() {
  return typeof window !== "undefined" && typeof window.desktopBridge?.watchDot === "function";
}

export function readDotEnabled() {
  return isDotSupported() && readLocalStorageValue(DOT_ENABLED_KEY, false, Schema.Boolean);
}

export function useDotEnabled() {
  const [enabled, setEnabled] = useLocalStorage(DOT_ENABLED_KEY, false, Schema.Boolean);
  return [isDotSupported() && enabled, setEnabled] as const;
}
