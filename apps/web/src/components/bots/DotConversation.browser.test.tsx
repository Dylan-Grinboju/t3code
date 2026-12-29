import "../../index.css";
import type { DesktopDotEvent, DesktopDotSnapshot } from "@t3tools/contracts/ipc";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { act, render, stubGlobal } from "../../../test/render";
import { DotConversation } from "./DotConversation";

const first = { id: "1", mine: true, text: "hello", time: "2026-12-29T07:00:00Z" };
const snapshot: DesktopDotSnapshot = {
  type: "snapshot",
  name: "Orion",
  connected: true,
  hasOlder: true,
  messages: [
    first,
    {
      ...first,
      mine: false,
      id: "2",
      text: "**All done** ![image](https://example.com/tracker) [file](/tmp/private)",
    },
  ],
};

function setup() {
  let receive!: (event: DesktopDotEvent | null) => void;
  const close = vi.fn();
  const send = vi.fn(async (_text: string) => {});
  const loadOlder = vi.fn(async () => {});
  const watchDot = vi.fn((listener: typeof receive) => {
    receive = listener;
    return { close, send, loadOlder };
  });
  return {
    close,
    send,
    loadOlder,
    watchDot,
    push: (event: DesktopDotEvent | null) => act(() => receive(event)),
  };
}

it("sends once, preserves unconfirmed drafts, and clears the view on disconnect", async () => {
  const fake = setup();
  using _bridge = stubGlobal("desktopBridge", { watchDot: fake.watchDot });
  await using screen = await render(<DotConversation />);
  await fake.push(snapshot);
  const composer = screen.getByRole("textbox", { name: "Message your Dot" });
  const button = screen.getByRole("button", { name: /Submit(ting)? message/ });
  await composer.click();
  await userEvent.keyboard("hello");
  await userEvent.keyboard("{Shift>}{Enter}{/Shift}again");
  await act(() => {
    composer
      .element()
      .dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", isComposing: true, bubbles: true }),
      );
  });
  expect(fake.send).not.toHaveBeenCalled();
  await userEvent.keyboard("{Enter}{Enter}");
  expect(fake.send).toHaveBeenCalledExactlyOnceWith("hello\nagain");
  await expect.element(button).toBeDisabled();
  await fake.push({ type: "sent", ok: false });
  expect(composer.element().textContent).toBe("helloagain");
  await fake.push({ ...snapshot, connected: false });
  await fake.push(snapshot);
  expect(fake.send).toHaveBeenCalledTimes(1);
  await button.click();
  await fake.push({
    ...snapshot,
    messages: [...snapshot.messages, { ...first, id: "3", text: "hello\nagain" }],
  });
  expect(composer.element().textContent).toBe("helloagain");
  await fake.push({ type: "sent", ok: true });
  expect(fake.send).toHaveBeenCalledTimes(2);
  expect(fake.send).toHaveBeenLastCalledWith("hello\nagain");
  expect(composer.element().textContent).toBe("");
  await composer.click();
  await userEvent.keyboard("private draft");
  await fake.push(null);
  await expect.element(screen.getByRole("log")).not.toBeInTheDocument();
  await screen.getByRole("button", { name: "Reconnect" }).click();
  await fake.push({ ...snapshot, name: "", messages: [] });
  expect(composer.element().textContent).toBe("");
  await expect.element(screen.getByText("hello")).not.toBeInTheDocument();
  await screen.unmount();
  expect(fake.close).toHaveBeenCalledTimes(2);
});

it("renders Dot markdown without images or local file links and allows retrying older history", async () => {
  const fake = setup();
  using _bridge = stubGlobal("desktopBridge", { watchDot: fake.watchDot });
  await using screen = await render(<DotConversation />);
  await fake.push(snapshot);
  await expect.element(screen.getByText("All done")).toBeVisible();
  const log = screen.getByRole("log").element();
  expect(log.querySelector("strong")?.textContent).toBe("All done");
  expect(log.querySelector("img, a[href]")).toBeNull();
  const older = screen.getByRole("button", { name: "Load older messages" });
  await older.click();
  await expect.element(older).toBeDisabled();
  await fake.push({ type: "older", ok: false });
  await expect.element(older).toBeEnabled();
  await older.click();
  await fake.push({
    ...snapshot,
    hasOlder: false,
    messages: [{ ...first, id: "0", text: "previous message" }, ...snapshot.messages],
  });
  await fake.push({ type: "older", ok: true });
  await expect.element(screen.getByText("previous message")).toBeVisible();
  await expect.element(older).not.toBeInTheDocument();
});

async function cite(source: Element) {
  await userEvent.click(source);
  await act(() => {
    const range = document.createRange();
    range.selectNodeContents(source);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    document.dispatchEvent(new Event("selectionchange"));
  });
  const action = page.getByRole("button", { name: "Cite selection in composer" });
  await expect.element(action).toBeVisible();
  await expect
    .element(page.getByRole("button", { name: "Pin selection to shelf" }))
    .not.toBeInTheDocument();
  expect(
    page.getByRole("toolbar", { name: "Selection actions" }).element().querySelectorAll("button"),
  ).toHaveLength(1);
  await action.click();
}

it("quotes rendered replies without exposing thread actions and keeps comments until delivery", async () => {
  const fake = setup();
  using _bridge = stubGlobal("desktopBridge", { watchDot: fake.watchDot });
  using write = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
  await using screen = await render(<DotConversation />);
  const reply = { ...first, mine: false, id: "2", text: "**All done**\nSecond line" };
  await fake.push({ ...snapshot, messages: [first, reply] });
  const composer = screen.getByRole("textbox", { name: "Message your Dot" });
  const comment = screen.getByRole("textbox", { name: "Comment on selected text" });
  const remove = screen.getByRole("button", { name: "Remove citation" });
  const source = screen.container.querySelector("[data-assistant-citation-source]")!;
  await screen.getByRole("button", { name: "Copy message" }).last().click();
  expect(write).toHaveBeenCalledWith(reply.text);
  await composer.click();
  await userEvent.keyboard("draft");
  await cite(source);
  await expect.element(comment).toHaveFocus();
  await comment.fill("Check this");
  await userEvent.keyboard("{Shift>}{Enter}{/Shift}again{Enter}");
  await expect.element(composer).toHaveFocus();
  await expect.element(composer).toHaveTextContent("draft");
  await cite(source.querySelector("strong")!);
  await remove.last().click();
  await expect.element(comment).toHaveValue("Check this\nagain");
  await userEvent.keyboard("{Enter}");
  expect(fake.send).toHaveBeenCalledExactlyOnceWith(
    "> All done\n> Second line\n\nCheck this\nagain\n\ndraft",
  );
  await expect.element(remove).toBeDisabled();
  await fake.push({ type: "sent", ok: false });
  await expect.element(comment).toHaveValue("Check this\nagain");
  await comment.fill("Check again");
  await userEvent.keyboard("{Control>}{Enter}{/Control}");
  expect(fake.send).toHaveBeenLastCalledWith("> All done\n> Second line\n\nCheck again\n\ndraft");
  await fake.push({ type: "sent", ok: true });
  await expect.element(comment).not.toBeInTheDocument();
  expect(composer.element().textContent).toBe("");
  await cite(source);
  await comment.fill("another comment");
  await fake.push(null);
  await screen.getByRole("button", { name: "Reconnect" }).click();
  await fake.push(snapshot);
  await expect.element(comment).not.toBeInTheDocument();
});

it("keeps a pending image on failure and removes it on confirmed delivery", async () => {
  const fake = setup();
  using _bridge = stubGlobal("desktopBridge", { watchDot: fake.watchDot });
  await using screen = await render(<DotConversation />);
  await fake.push(snapshot);
  const transfer = new DataTransfer();
  const png = atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  );
  transfer.items.add(
    new File([Uint8Array.from(png, (c) => c.charCodeAt(0))], "mock.png", { type: "image/png" }),
  );
  const editor = screen.getByRole("textbox", { name: "Message your Dot" });
  await act(() => {
    editor
      .element()
      .dispatchEvent(
        new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: transfer }),
      );
  });
  const remove = screen.getByRole("button", { name: "Remove mock.png" });
  await expect.element(remove).toBeVisible();
  expect(fake.send).not.toHaveBeenCalled();
  const submit = screen.getByRole("button", { name: "Submit message" });
  await submit.click();
  expect(fake.send).toHaveBeenCalledExactlyOnceWith("", [
    expect.objectContaining({ name: "mock.png", dataUrl: "data:image/png;base64," + btoa(png) }),
  ]);
  await fake.push({ type: "sent", ok: false });
  await expect.element(remove).toBeEnabled();
  await submit.click();
  await fake.push({ type: "sent", ok: true });
  await expect.element(remove).not.toBeInTheDocument();
});
