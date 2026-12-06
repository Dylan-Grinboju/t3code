import { describe, expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";
import { HIDDEN_NAVIGATION_ENTRIES_KEY } from "../../hooks/useHiddenNavigationEntries";
import { SidebarNavigationSettings } from "./SidebarNavigationSettings";

function withCleanHiddenEntries(): Disposable {
  localStorage.removeItem(HIDDEN_NAVIGATION_ENTRIES_KEY);
  return {
    [Symbol.dispose]() {
      localStorage.removeItem(HIDDEN_NAVIGATION_ENTRIES_KEY);
    },
  };
}

describe("SidebarNavigationSettings", () => {
  it("toggles entries from the menu and resets hidden entries", async () => {
    using _cleanup = withCleanHiddenEntries();
    await page.viewport(900, 600);
    await using screen = await render(<SidebarNavigationSettings />);

    const trigger = screen.getByRole("button", { name: "Navigation entries: 3 of 3 on" });
    await expect.element(trigger).toBeVisible();
    await userEvent.click(trigger);

    const issuesItem = page.getByRole("menuitemcheckbox", { name: "Issues" });
    await expect.element(issuesItem).toHaveAttribute("aria-checked", "true");
    await userEvent.click(issuesItem);
    await expect.element(issuesItem).toHaveAttribute("aria-checked", "false");

    await expect
      .element(screen.getByRole("button", { name: "Navigation entries: 2 of 3 on" }))
      .toBeVisible();

    await userEvent.keyboard("{Escape}");
    const resetButton = screen.getByRole("button", { name: "Show all navigation entries" });
    await expect.element(resetButton).toBeVisible();
    await userEvent.click(resetButton);

    await expect
      .element(screen.getByRole("button", { name: "Navigation entries: 3 of 3 on" }))
      .toBeVisible();
    await expect.element(resetButton).not.toBeInTheDocument();
  });
});
