import "../../index.css";
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { expect, it } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import { migratePersistedRightPanelState, useRightPanelStore } from "~/rightPanelStore";
import { act, render } from "../../../test/render";
import { DotPanel, DotPanelActions } from "./DotPanel";

const local = EnvironmentId.make("local");
const dot = scopeThreadRef(local, ThreadId.make("dot-panel"));
const other = scopeThreadRef(local, ThreadId.make("normal-thread"));

it("docks a browser tab alongside Dot, closes and restores the panel without remounting the chat", async () => {
  await page.viewport(1600, 1000);
  const store = useRightPanelStore.getState();
  using _cleanup = {
    [Symbol.dispose]() {
      store.removeThread(dot);
      store.removeThread(other);
    },
  };
  store.openBrowser(other, "other-tab");
  await using screen = await render(
    <DotPanel panelRef={dot} background={false}>
      <DotPanelActions />
      <input defaultValue="draft" />
    </DotPanel>,
  );
  const chat = screen.getByRole("textbox").element();
  const state = () => useRightPanelStore.getState().byThreadKey[scopedThreadKey(dot)];
  expect(state()).toBeUndefined();
  await act(() => store.openBrowser(dot, "dot-tab"));
  const toggle = screen.getByRole("button", { name: "Toggle right panel" });
  await expect.element(toggle).toHaveAttribute("aria-pressed", "true");
  expect(screen.container.querySelector('[data-preview-panel-mode="inline"]')).toBeTruthy();
  expect(state()?.surfaces).toMatchObject([{ kind: "preview", resourceId: "dot-tab" }]);
  await screen.getByRole("button", { name: "Maximize panel" }).click();
  expect(state()?.maximized).toBe(true);
  await screen.getByRole("button", { name: "Restore panel size" }).click();
  await toggle.click();
  await expect.element(toggle).toHaveAttribute("aria-pressed", "false");
  await toggle.click();
  await expect.element(toggle).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("textbox").element()).toBe(chat);
  await page.viewport(640, 800);
  await expect.element(page.getByRole("button", { name: "Toggle right panel" })).toBeVisible();
  await expect.poll(() => document.querySelector('[data-preview-panel-mode="sheet"]')).toBeTruthy();
  await page.getByRole("button", { name: "Toggle right panel" }).click();
  expect(state()?.isOpen).toBe(false);
  const saved = migratePersistedRightPanelState(useRightPanelStore.getState());
  expect(saved.byThreadKey[scopedThreadKey(dot)]).toBeUndefined();
  expect(saved.byThreadKey[scopedThreadKey(other)]?.surfaces).toMatchObject([
    { kind: "preview", resourceId: "other-tab" },
  ]);
});
