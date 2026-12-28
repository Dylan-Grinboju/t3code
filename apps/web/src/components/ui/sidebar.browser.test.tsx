import "~/index.css";
import { page, userEvent } from "vite-plus/test/browser";
import { describe, expect, it, vi } from "vite-plus/test";

import { Link } from "@tanstack/react-router";

import { render } from "../../../test/render";
import { Sidebar, SidebarProvider, SidebarTrigger, useSidebar } from "./sidebar";

function DisplaySettingsControls() {
  const { setDisplayMode, resetDisplayMode, setHoverEnabled } = useSidebar();
  return (
    <>
      <button type="button" onClick={() => setDisplayMode("strip")}>
        Use status strip
      </button>
      <button type="button" onClick={resetDisplayMode}>
        Reset display mode
      </button>
      <button type="button" onClick={() => setHoverEnabled(false)}>
        Turn off hover
      </button>
    </>
  );
}

function DisplayModeHarness() {
  return (
    <SidebarProvider displayModes storageKey="sidebar_display_modes_test">
      <Sidebar>
        <Link to="/">Switch chat</Link>
      </Sidebar>
      <SidebarTrigger />
      <DisplaySettingsControls />
      <button type="button" style={{ position: "fixed", left: 600, top: 100 }}>
        Chat content
      </button>
    </SidebarProvider>
  );
}

function storedSidebarPreferences(mode: "strip" | "closed", hover: boolean) {
  const keys = [
    "t3code:sidebar-display-mode",
    "t3code:sidebar-hover",
    "sidebar_display_modes_test",
    "t3code:sidebar-collapsed-mode",
  ];
  const previous = keys.map((key) => localStorage.getItem(key));
  localStorage.setItem(keys[0]!, JSON.stringify(mode));
  localStorage.setItem(keys[1]!, JSON.stringify(hover));
  localStorage.setItem(keys[2]!, "false");
  localStorage.removeItem(keys[3]!);
  return {
    [Symbol.dispose]() {
      keys.forEach((key, index) => {
        const value = previous[index];
        if (value == null) localStorage.removeItem(key);
        else localStorage.setItem(key, value);
      });
    },
  };
}

describe("Sidebar display modes", () => {
  it.each(["strip", "closed"] as const)(
    "keeps %s mode through hover and chat navigation",
    async (mode) => {
      await page.viewport(1280, 800);
      using _preferences = storedSidebarPreferences(mode, true);
      await using screen = await render(<DisplayModeHarness />, { router: "/before" });
      const wrapper = screen.container.querySelector<HTMLElement>('[data-slot="sidebar-wrapper"]')!;
      const edge = screen.container.querySelector<HTMLElement>("[data-sidebar-hover-edge]")!;
      const sidebar = screen.container.querySelector<HTMLElement>('[data-slot="sidebar"]')!;
      const gap = screen.container.querySelector<HTMLElement>('[data-slot="sidebar-gap"]')!;
      expect(sidebar.inert).toBe(true);
      expect(gap.getBoundingClientRect().width).toBe(mode === "strip" ? 32 : 0);

      await userEvent.hover(edge);
      await vi.waitFor(() => expect(sidebar.inert).toBe(false));
      expect(wrapper.dataset.sidebarHoverOpen).toBe("true");
      expect(localStorage.getItem("sidebar_display_modes_test")).toBe("false");
      expect(gap.getBoundingClientRect().width).toBe(mode === "strip" ? 32 : 0);
      await userEvent.click(screen.getByRole("link", { name: "Switch chat" }));
      expect(screen.router?.state.location.pathname).toBe("/");
      expect(wrapper.dataset.sidebarMode).toBe(mode);
      expect(localStorage.getItem("t3code:sidebar-display-mode")).toBe(JSON.stringify(mode));

      await userEvent.hover(screen.getByRole("button", { name: "Chat content" }));
      await vi.waitFor(() => expect(sidebar.inert).toBe(true));
      await screen.rerender(<DisplayModeHarness />);
      expect(wrapper.dataset.sidebarMode).toBe(mode);
    },
  );

  it("lets the user change modes and turn hover off without losing the saved choice", async () => {
    await page.viewport(1280, 800);
    using _preferences = storedSidebarPreferences("closed", true);
    await using screen = await render(<DisplayModeHarness />);
    await userEvent.click(screen.getByRole("button", { name: "Use status strip" }));
    expect(localStorage.getItem("t3code:sidebar-display-mode")).toBe('"strip"');
    await userEvent.click(screen.getByRole("button", { name: "Turn off hover" }));
    expect(screen.container.querySelector("[data-sidebar-hover-edge]")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Toggle Sidebar" }));
    await screen.rerender(<DisplayModeHarness key="reload" />);
    await userEvent.click(screen.getByRole("button", { name: "Toggle Sidebar" }));
    expect(localStorage.getItem("t3code:sidebar-display-mode")).toBe('"strip"');
    await userEvent.click(screen.getByRole("button", { name: "Reset display mode" }));
    await userEvent.click(screen.getByRole("button", { name: "Toggle Sidebar" }));
    expect(localStorage.getItem("t3code:sidebar-display-mode")).toBe('"closed"');
  });

  it("closes a temporary sidebar when another window resets hover reveal", async () => {
    await page.viewport(1280, 800);
    using _preferences = storedSidebarPreferences("strip", true);
    await using screen = await render(<DisplayModeHarness />);
    const wrapper = screen.container.querySelector<HTMLElement>('[data-slot="sidebar-wrapper"]')!;
    await userEvent.hover(wrapper.querySelector<HTMLElement>("[data-sidebar-hover-edge]")!);
    await expect.element(wrapper).toHaveAttribute("data-sidebar-hover-open", "true");
    const key = "t3code:sidebar-hover";
    localStorage.setItem(key, "false");
    window.dispatchEvent(new StorageEvent("storage", { key, newValue: "false" }));
    await expect.element(wrapper).not.toHaveAttribute("data-sidebar-hover-open");
    expect(wrapper.dataset.sidebarMode).toBe("strip");
    expect(wrapper.querySelector("[data-sidebar-hover-edge]")).toBeNull();
  });

  it("keeps the mobile drawer independent of the desktop mode", async () => {
    await page.viewport(1280, 800);
    using _preferences = storedSidebarPreferences("strip", true);
    await using screen = await render(<DisplayModeHarness />);
    const wrapper = screen.container.querySelector<HTMLElement>('[data-slot="sidebar-wrapper"]')!;
    await userEvent.hover(wrapper.querySelector<HTMLElement>("[data-sidebar-hover-edge]")!);
    await expect.element(wrapper).toHaveAttribute("data-sidebar-hover-open", "true");
    await page.viewport(390, 844);
    await vi.waitFor(() => expect(wrapper.querySelector("[data-sidebar-hover-edge]")).toBeNull());
    await expect.element(wrapper).not.toHaveAttribute("data-sidebar-hover-open");
    await userEvent.click(screen.getByRole("button", { name: "Toggle Sidebar" }));
    await expect.element(page.getByRole("link", { name: "Switch chat" })).toBeVisible();
    await page.viewport(1280, 800);
    await expect.element(wrapper).toHaveAttribute("data-sidebar-state", "collapsed");
    await page.viewport(390, 844);
    await vi.waitFor(() => expect(wrapper.querySelector("[data-sidebar-hover-edge]")).toBeNull());
    await expect.element(wrapper).toHaveAttribute("data-sidebar-state", "collapsed");
    expect(localStorage.getItem("t3code:sidebar-display-mode")).toBe('"strip"');
  });
});

it("restores collapsed and expanded desktop state after remounting", async () => {
  await page.viewport(1280, 800);
  const storageKey = "sidebar_persistence_test";
  localStorage.removeItem(storageKey);
  const layout = () => (
    <SidebarProvider storageKey={storageKey}>
      <SidebarTrigger />
    </SidebarProvider>
  );
  {
    await using screen = await render(layout(), { router: false /* no routes involved */ });
    const trigger = screen.getByRole("button", { name: "Toggle Sidebar" });
    await expect.element(trigger).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(trigger);
    await expect.element(trigger).toHaveAttribute("aria-pressed", "false");
  }
  {
    await using screen = await render(layout(), { router: false /* no routes involved */ });
    const trigger = screen.getByRole("button", { name: "Toggle Sidebar" });
    await expect.element(trigger).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(trigger);
  }
  await using screen = await render(layout(), { router: false /* no routes involved */ });
  await expect
    .element(screen.getByRole("button", { name: "Toggle Sidebar" }))
    .toHaveAttribute("aria-pressed", "true");
  localStorage.removeItem(storageKey);
});
