import { expect, it, vi } from "vite-plus/test";
import { act, render, stubGlobal } from "../../../test/render";
import { DOT_ENABLED_KEY } from "../../hooks/useDotEnabled";
import { writeLocalStorageValue } from "../../hooks/useLocalStorage";
import * as Schema from "effect/Schema";
import { SidebarProvider } from "../ui/sidebar";
import { BotsSidebar } from "./BotsSidebar";

it("shows the current unread signal and clears it without opening the Dot conversation", async () => {
  const watchDot = vi.fn();
  const unsubscribe = vi.fn();
  let update!: (unread: boolean) => void;
  using _bridge = stubGlobal("desktopBridge", {
    watchDot,
    watchDotUnread(receive: typeof update) {
      update = receive;
      receive(true);
      return unsubscribe;
    },
  });
  {
    localStorage.removeItem(DOT_ENABLED_KEY);
    await using screen = await render(
      <SidebarProvider>
        <BotsSidebar
          bots={[]}
          activeKey={null}
          renamingKey={null}
          renamingTitle=""
          jumpLabelByKey={null}
          onOpen={vi.fn()}
          onContextMenu={vi.fn()}
          revealActiveRow={() => undefined}
          onStartRename={vi.fn()}
          onRenameTitleChange={vi.fn()}
          onCommitRename={vi.fn()}
          onCancelRename={vi.fn()}
        />
      </SidebarProvider>,
    );
    await expect.element(screen.getByRole("link", { name: /ChatGPT Dot/ })).not.toBeInTheDocument();
    await act(() => writeLocalStorageValue(DOT_ENABLED_KEY, true, false, Schema.Boolean));
    const badge = screen.getByRole("link", { name: /ChatGPT Dot/ }).getByText("New update");
    await expect.element(badge).toBeInTheDocument();
    await act(() => update(false));
    await expect.element(badge).not.toBeInTheDocument();
    await act(() => update(true));
    await expect.element(badge).toBeInTheDocument();
    expect(watchDot).not.toHaveBeenCalled();
    await act(() => writeLocalStorageValue(DOT_ENABLED_KEY, false, false, Schema.Boolean));
    await expect.element(screen.getByRole("link", { name: /ChatGPT Dot/ })).not.toBeInTheDocument();
    localStorage.removeItem(DOT_ENABLED_KEY);
  }
  expect(unsubscribe).toHaveBeenCalled();
});
