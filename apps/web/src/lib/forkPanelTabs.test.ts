import { ThreadId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";

import type { ThreadRightPanelState } from "../rightPanelStore";
import { maximizeNewlyShownPanels } from "./forkPanelTabs";

const browser = { id: "browser:new", kind: "preview", resourceId: null } as const;

function panel(overrides: Partial<ThreadRightPanelState>): ThreadRightPanelState {
  return { isOpen: false, activeSurfaceId: null, surfaces: [], ...overrides };
}

describe("maximizeNewlyShownPanels", () => {
  it("maximizes a panel only when it starts showing a tab", () => {
    const opened = panel({ isOpen: true, surfaces: [browser], activeSurfaceId: browser.id });
    const launcher = panel({
      isOpen: true,
      surfaces: [{ id: "thread:side", kind: "thread", threadId: ThreadId.make("side") }],
    });
    expect(
      maximizeNewlyShownPanels(
        {
          opened,
          firstTab: opened,
          hiddenConversations: launcher,
          fromLauncher: opened,
          restored: opened,
          empty: panel({ isOpen: true }),
          already: { ...opened, maximized: true },
        },
        {
          opened: panel({ surfaces: [browser] }),
          firstTab: panel({ isOpen: true }),
          hiddenConversations: { ...launcher, isOpen: false },
          fromLauncher: launcher,
          restored: { ...opened, maximized: true },
          empty: panel({}),
          already: panel({}),
        },
      ),
    ).toEqual({
      opened: { ...opened, maximized: true },
      firstTab: { ...opened, maximized: true },
      fromLauncher: { ...opened, maximized: true },
    });
  });
});
