import "../../index.css";
import type { DesktopDotSnapshot } from "@t3tools/contracts/ipc";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { act, render, stubGlobal } from "../../../test/render";
import { BotsSidebar } from "./BotsSidebar";

const bar = (
  <BotsSidebar
    bots={[]}
    activeKey={null}
    renamingKey={null}
    renamingTitle=""
    jumpLabelByKey={null}
    onOpen={vi.fn()}
    onContextMenu={vi.fn()}
    revealActiveRow={vi.fn()}
    onStartRename={vi.fn()}
    onRenameTitleChange={vi.fn()}
    onCommitRename={vi.fn()}
    onCancelRename={vi.fn()}
  />
);

it("keeps the last Dot messages out of the next session and releases its subscription", async () => {
  let receive!: (snapshot: DesktopDotSnapshot | null) => void;
  const stop = vi.fn();
  const watchDot = vi.fn((onMessage: typeof receive) => {
    receive = onMessage;
    return stop;
  });
  using _bridge = stubGlobal("desktopBridge", { watchDot });
  await using screen = await render(bar);
  const open = screen.getByRole("button", { name: /ChatGPT Dot/ });
  expect(watchDot).not.toHaveBeenCalled();
  await open.click();
  await expect.element(page.getByText("Loading messages…")).toBeVisible();
  const header = { name: "Orion", connected: false, messages: [] };
  await act(() => receive(header));
  await expect.element(page.getByText("No recent messages")).toBeVisible();
  const first = { id: "1", mine: true, text: "hello", time: "2026-12-29T07:00:00Z" };
  await act(() => receive({ ...header, messages: [first] }));
  await expect.element(page.getByText("hello")).toBeVisible();
  await act(() =>
    receive({
      ...header,
      connected: true,
      messages: [first, { ...first, id: "2", mine: false, text: "my update" }],
    }),
  );
  await expect.element(page.getByText("my update")).toBeVisible();
  await expect.element(page.getByText("Recent messages · Live · Read only")).toBeVisible();
  await act(() => receive(null));
  await expect.element(page.getByText("my update")).not.toBeInTheDocument();
  await expect.element(page.getByText(/Couldn't open your Dot/)).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await vi.waitFor(() => expect(stop).toHaveBeenCalledOnce());
  await open.click();
  await expect.element(page.getByText("Loading messages…")).toBeVisible();
  await expect.element(page.getByText("my update")).not.toBeInTheDocument();
  await act(() => receive({ ...header, name: "", messages: [{ ...first, mine: false }] }));
  await expect.element(page.getByRole("article").getByText("ChatGPT Dot")).toBeVisible();
  await screen.unmount();
  expect(stop).toHaveBeenCalledTimes(2);
});
