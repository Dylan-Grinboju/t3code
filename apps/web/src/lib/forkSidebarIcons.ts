import {
  DEFAULT_HIDDEN_ENTRIES,
  HIDDEN_NAVIGATION_ENTRIES_KEY,
  HiddenNavigationEntries,
} from "../hooks/useHiddenNavigationEntries";
import {
  readLocalStorageValue,
  removeLocalStorageItem,
  setLocalStorageItem,
} from "../hooks/useLocalStorage";

const LEGACY_PULL_REQUESTS_KEY = "t3code:fork-hide-sidebar-pull-requests";
const LEGACY_ISSUES_KEY = "t3code:fork-hide-sidebar-issues";

export function migrateForkSidebarIcons() {
  try {
    const pullRequests = window.localStorage.getItem(LEGACY_PULL_REQUESTS_KEY);
    const issues = window.localStorage.getItem(LEGACY_ISSUES_KEY);
    if (pullRequests === null && issues === null) return;

    if (pullRequests === "true" || issues === "true") {
      const hidden = new Set(
        readLocalStorageValue(
          HIDDEN_NAVIGATION_ENTRIES_KEY,
          DEFAULT_HIDDEN_ENTRIES,
          HiddenNavigationEntries,
        ),
      );
      if (pullRequests === "true") hidden.add("pullRequests");
      if (issues === "true") hidden.add("issues");
      setLocalStorageItem(HIDDEN_NAVIGATION_ENTRIES_KEY, [...hidden], HiddenNavigationEntries);
    }

    removeLocalStorageItem(LEGACY_PULL_REQUESTS_KEY);
    removeLocalStorageItem(LEGACY_ISSUES_KEY);
  } catch (error) {
    console.error("[LOCALSTORAGE] Could not migrate fork sidebar visibility.", error);
  }
}
