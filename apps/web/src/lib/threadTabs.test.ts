import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { type EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it, vi } from "vite-plus/test";

import {
  hostRightPanel,
  selectThreadRightPanelState,
  useRightPanelStore,
} from "../rightPanelStore";
import {
  newSubagentParentId,
  openSubagentTab,
  promoteThreadTab,
  startSubagentThreadTabs,
  tabHostWorktreePath,
  threadTabSurfaceId,
} from "./threadTabs";

const mocks = vi.hoisted(() => ({
  shells: new Map<string, unknown>(),
  proactivePanelsEnabled: true,
  fullScreen: false,
  subagentTabs: true,
  listeners: new Map<string, Set<(value: unknown) => void>>(),
}));

vi.mock("../state/entities", () => ({
  readThreadShell: (ref: { environmentId: string; threadId: string }) =>
    mocks.shells.get(`${ref.environmentId}:${ref.threadId}`) ?? null,
}));
vi.mock("../state/threads", () => ({
  environmentThreadShells: {
    threadRefsAtom: "refs",
    threadShellAtom: (ref: { environmentId: string; threadId: string }) =>
      `shell:${ref.environmentId}:${ref.threadId}`,
  },
}));
vi.mock("../state/shell", () => ({ liveShellEnvironmentIdsAtom: "live" }));
vi.mock("../rpc/atomRegistry", () => ({
  subscribeAtomChanges: (atom: string, listener: (value: unknown) => void) => {
    const listeners = mocks.listeners.get(atom) ?? new Set();
    listeners.add(listener);
    mocks.listeners.set(atom, listeners);
    return () => listeners.delete(listener);
  },
}));
vi.mock("./forkPanelTabs", () => ({
  readPanelAlwaysFullScreen: () => mocks.fullScreen,
  readSubagentTabs: () => mocks.subagentTabs,
}));
vi.mock("../hooks/useSettings", () => ({
  getClientSettings: () => ({ proactivePanelsEnabled: mocks.proactivePanelsEnabled }),
}));

const environmentId = "env-1" as EnvironmentId;
const ref = (id: string) => scopeThreadRef(environmentId, ThreadId.make(id));
const main = ref("main");

function shell(
  id: string,
  lineage: Partial<EnvironmentThreadShell["lineage"]> = {},
  createdAt = "2026-11-10T12:00:00.000Z",
) {
  return {
    id: ThreadId.make(id),
    projectId: "project-1",
    createdAt,
    lineage: { parentThreadId: null, relationshipToParent: null, sideChat: false, ...lineage },
  } as unknown as EnvironmentThreadShell;
}

function setup(
  shells: ReadonlyArray<EnvironmentThreadShell>,
  proactivePanelsEnabled = true,
  fullScreen = false,
) {
  mocks.shells.clear();
  mocks.listeners.clear();
  for (const entry of shells) mocks.shells.set(`${environmentId}:${entry.id}`, entry);
  mocks.proactivePanelsEnabled = proactivePanelsEnabled;
  mocks.fullScreen = fullScreen;
  mocks.subagentTabs = true;
  useRightPanelStore.setState({
    byThreadKey: {},
    threadPanelVisibilityByThreadKey: {},
    userActionRevisionByThreadKey: {},
    closeRevisionByThreadKey: {},
  });
}

const panel = (threadRef: ReturnType<typeof ref>) =>
  selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, threadRef);
const surfaceIds = (threadRef: ReturnType<typeof ref>) =>
  panel(threadRef).surfaces.map((surface) => surface.id);

it("shares the host checkout only within the tab's project and machine", () => {
  const host = { environmentId, projectId: ProjectId.make("a"), worktreePath: null };
  const otherProject = { ...host, projectId: ProjectId.make("b") };
  const otherMachine = { ...host, environmentId: "env-2" as EnvironmentId };
  expect(tabHostWorktreePath(host, host)).toBeNull();
  expect(tabHostWorktreePath(host, otherProject)).toBeUndefined();
  expect(tabHostWorktreePath(host, otherMachine)).toBeUndefined();
  expect(tabHostWorktreePath({ ...host, worktreePath: "/a/topic" }, otherProject)).toBeUndefined();
  expect(tabHostWorktreePath({ ...host, worktreePath: "/a/topic" }, host)).toBe("/a/topic");
});

describe("promoteThreadTab", () => {
  it("swaps the main thread with a tab, keeping side chats and other surfaces where they were", () => {
    setup([
      shell("main"),
      shell("a"),
      shell("b"),
      shell("side", { sideChat: true, parentThreadId: ThreadId.make("main") }),
    ]);
    const store = useRightPanelStore.getState();
    store.open(main, "diff");
    store.openThread(main, ThreadId.make("side"));
    store.openThread(main, ThreadId.make("a"));
    store.openThread(main, ThreadId.make("b"));
    store.openThread(ref("a"), main.threadId);
    store.setMaximized(ref("a"), true);

    const target = promoteThreadTab(main, ThreadId.make("a"), { closeHost: false });

    expect(target).toEqual(ref("a"));
    expect(surfaceIds(main)).toEqual(["diff", threadTabSurfaceId(ThreadId.make("side"))]);
    expect(surfaceIds(ref("a"))).toEqual([
      threadTabSurfaceId(ThreadId.make("main")),
      threadTabSurfaceId(ThreadId.make("b")),
    ]);
    expect(panel(ref("a"))).toMatchObject({
      isOpen: true,
      activeSurfaceId: threadTabSurfaceId(ThreadId.make("main")),
      chatTabActive: true,
    });
  });

  it("closing the main thread hands its thread tabs to the next one without adding itself", () => {
    setup([shell("main"), shell("a"), shell("b")]);
    const store = useRightPanelStore.getState();
    store.openThread(main, ThreadId.make("a"));
    store.openThread(main, ThreadId.make("b"));
    store.openThread(ref("a"), main.threadId);

    promoteThreadTab(main, ThreadId.make("a"), { closeHost: true });

    expect(panel(main)).toMatchObject({ isOpen: false, surfaces: [], activeSurfaceId: null });
    expect(surfaceIds(ref("a"))).toEqual([threadTabSurfaceId(ThreadId.make("b"))]);
    expect(panel(ref("a")).activeSurfaceId).toBe(threadTabSurfaceId(ThreadId.make("b")));
  });

  it("drops a tab of the new main thread that would show itself", () => {
    setup([shell("main"), shell("a")]);
    useRightPanelStore.getState().openThread(main, ThreadId.make("a"));
    useRightPanelStore.getState().openThread(ref("a"), ThreadId.make("a"));

    promoteThreadTab(main, ThreadId.make("a"), { closeHost: false });

    expect(surfaceIds(ref("a"))).toEqual([threadTabSurfaceId(ThreadId.make("main"))]);
  });
});

describe("openSubagentTab", () => {
  it("opens a closed panel on the subagent, but leaves a panel showing something else", () => {
    setup([shell("main"), shell("child")]);

    openSubagentTab(main, ThreadId.make("child"));
    expect(panel(main)).toMatchObject({
      isOpen: true,
      activeSurfaceId: threadTabSurfaceId(ThreadId.make("child")),
    });

    useRightPanelStore.getState().open(main, "diff");
    openSubagentTab(main, ThreadId.make("second"));
    expect(panel(main).activeSurfaceId).toBe("diff");
    expect(surfaceIds(main)).toContain(threadTabSurfaceId(ThreadId.make("second")));
  });

  it("adds the tab without opening the panel when proactive panels are off", () => {
    setup([shell("main"), shell("child")], false);

    openSubagentTab(main, ThreadId.make("child"));

    expect(panel(main).isOpen).toBe(false);
    expect(surfaceIds(main)).toEqual([threadTabSurfaceId(ThreadId.make("child"))]);
  });

  it("opens the panel maximized with the main chat in view when panels always open full screen", () => {
    setup([shell("main"), shell("child")], false, true);

    openSubagentTab(main, ThreadId.make("child"));

    expect(panel(main)).toMatchObject({ isOpen: true, maximized: true, chatTabActive: true });
    expect(surfaceIds(main)).toEqual([threadTabSurfaceId(ThreadId.make("child"))]);

    const store = useRightPanelStore.getState();
    store.setMaximized(main, false);
    store.open(main, "diff");
    openSubagentTab(main, ThreadId.make("second"));
    expect(panel(main).maximized).toBeUndefined();
    expect(panel(main).activeSurfaceId).toBe("diff");
    expect(surfaceIds(main)).toContain(threadTabSurfaceId(ThreadId.make("second")));
  });

  it("goes to the main thread while the parent is itself a tab there", () => {
    setup([shell("main"), shell("parent"), shell("child")]);
    const stopHosting = hostRightPanel(ref("parent"), main);

    openSubagentTab(ref("parent"), ThreadId.make("child"));
    stopHosting();

    expect(surfaceIds(main)).toEqual([threadTabSurfaceId(ThreadId.make("child"))]);
    expect(
      useRightPanelStore.getState().byThreadKey[scopedThreadKey(ref("parent"))],
    ).toBeUndefined();
  });
});

describe("newSubagentParentId", () => {
  const now = Date.parse("2026-11-10T12:00:30.000Z");

  it("names the parent of a subagent started within the last minute only", () => {
    const parent = ThreadId.make("main");
    expect(
      newSubagentParentId(shell("review", { parentThreadId: parent, attached: true }), now),
    ).toBeNull();
    expect(
      newSubagentParentId(
        shell("child", { parentThreadId: parent, relationshipToParent: "subagent" }),
        now,
      ),
    ).toBe(parent);
    expect(
      newSubagentParentId(
        shell(
          "old",
          { parentThreadId: parent, relationshipToParent: "subagent" },
          "2026-11-10T11:00:00.000Z",
        ),
        now,
      ),
    ).toBeNull();
    expect(
      newSubagentParentId(
        shell("fork", { parentThreadId: parent, relationshipToParent: "fork" }),
        now,
      ),
    ).toBeNull();
  });
});

describe("startSubagentThreadTabs", () => {
  const emit = (atom: string, value: unknown) => {
    for (const listener of mocks.listeners.get(atom) ?? []) listener(value);
  };

  it("opens the tab once the shell of a ref that arrived without one loads", () => {
    setup([shell("main")]);
    using _now = vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-11-10T12:00:05.000Z"));
    startSubagentThreadTabs();
    const child = shell("child", {
      parentThreadId: ThreadId.make("main"),
      relationshipToParent: "subagent",
    });

    emit("refs", [main, ref("child")]);
    expect(surfaceIds(main)).toEqual([]);

    // A reconnect can remove a pending ref before its first shell ever arrives.
    emit("refs", [main]);
    emit("refs", [main, ref("child")]);
    mocks.shells.set(`${environmentId}:child`, child);
    emit(`shell:${environmentId}:child`, child);

    expect(surfaceIds(main)).toEqual([threadTabSurfaceId(ThreadId.make("child"))]);
  });

  it("opens no tab while subagent tabs are off", () => {
    setup([shell("main")]);
    mocks.subagentTabs = false;
    using _now = vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-11-10T12:00:05.000Z"));
    startSubagentThreadTabs();
    mocks.shells.set(
      `${environmentId}:child`,
      shell("child", { parentThreadId: ThreadId.make("main"), relationshipToParent: "subagent" }),
    );

    emit("refs", [main, ref("child")]);
    expect(surfaceIds(main)).toEqual([]);
  });

  it("closes a subagent's tab once a live shell drops it, but never a listed thread's", () => {
    setup([shell("main"), shell("other")]);
    using _now = vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-11-10T12:00:05.000Z"));
    startSubagentThreadTabs();
    mocks.shells.set(
      `${environmentId}:child`,
      shell("child", { parentThreadId: ThreadId.make("main"), relationshipToParent: "subagent" }),
    );
    emit("refs", [main, ref("child"), ref("other")]);
    useRightPanelStore.getState().openThread(main, ThreadId.make("other"));
    const childTab = threadTabSurfaceId(ThreadId.make("child"));
    const otherTab = threadTabSurfaceId(ThreadId.make("other"));
    expect(surfaceIds(main)).toEqual([childTab, otherTab]);

    emit("refs", [main, ref("other")]);
    expect(surfaceIds(main)).toEqual([childTab, otherTab]);

    emit("live", new Set([environmentId]));
    expect(surfaceIds(main)).toEqual([otherTab]);

    emit("refs", [main]);
    expect(surfaceIds(main)).toEqual([otherTab]);
  });
});
