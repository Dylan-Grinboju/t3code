import { expect, it, vi } from "vite-plus/test";

vi.mock("./appInit", () => ({ startAppServices: () => ({ load: async () => {} }) }));
vi.mock("./AppRoot", () => ({ AppRoot: () => null }));
vi.mock("./i18n/runtime", () => ({ whenLocaleReady: async () => {} }));
vi.mock("react-dom/client", () => ({ default: { createRoot: () => ({ render: () => {} }) } }));

// Boots the entry in a fresh page that shares the tab's sessionStorage, as a reload does.
async function bootThenFailLazyChunk(
  sessionStorage: Map<string, string>,
  localStorage = new Map<string, string>(),
) {
  vi.resetModules();
  const reload = vi.fn().mockName("location.reload");
  const page = Object.assign(new EventTarget(), {
    sessionStorage: {
      getItem: (key: string) => sessionStorage.get(key) ?? null,
      setItem: (key: string, value: string) => sessionStorage.set(key, value),
      removeItem: (key: string) => sessionStorage.delete(key),
    },
    localStorage: {
      getItem: (key: string) => localStorage.get(key) ?? null,
      setItem: (key: string, value: string) => localStorage.set(key, value),
      removeItem: (key: string) => localStorage.delete(key),
    },
    location: { reload },
  });
  vi.stubGlobal("window", page);
  vi.stubGlobal("document", { getElementById: () => ({}) });
  try {
    const { boot } = await import("./bootstrap");
    await boot;
    page.dispatchEvent(new Event("vite:preloadError", { cancelable: true }));
    return reload;
  } finally {
    vi.unstubAllGlobals();
  }
}

it("reloads only once when a lazy chunk fails after every boot", async () => {
  const sessionStorage = new Map<string, string>();

  expect(await bootThenFailLazyChunk(sessionStorage)).toHaveBeenCalledTimes(1);
  expect(await bootThenFailLazyChunk(sessionStorage)).not.toHaveBeenCalled();
});

it("migrates saved fork sidebar visibility once and respects later changes", async () => {
  const navigationKey = "t3code.hiddenNavigationEntries";
  const pullRequestsKey = "t3code:fork-hide-sidebar-pull-requests";
  const issuesKey = "t3code:fork-hide-sidebar-issues";
  const localStorage = new Map([
    [navigationKey, JSON.stringify(["usage", "pullRequests"])],
    [pullRequestsKey, "true"],
    [issuesKey, "true"],
  ]);

  await bootThenFailLazyChunk(new Map(), localStorage);
  expect(localStorage.get(navigationKey)).toBe(JSON.stringify(["usage", "pullRequests", "issues"]));
  expect(localStorage.has(pullRequestsKey)).toBe(false);
  expect(localStorage.has(issuesKey)).toBe(false);

  localStorage.set(navigationKey, "[]");
  await bootThenFailLazyChunk(new Map(), localStorage);
  expect(localStorage.get(navigationKey)).toBe("[]");
});
