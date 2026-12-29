import "../../index.css";
import type { DesktopDotEvent, DesktopDotSnapshot } from "@t3tools/contracts/ipc";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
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
  const composer = screen.getByRole("textbox");
  const button = screen.getByRole("button", { name: "Send message" });
  await composer.fill("hello");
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
  await expect.element(composer).toHaveValue("hello\nagain");
  await fake.push({ ...snapshot, connected: false });
  await fake.push(snapshot);
  expect(fake.send).toHaveBeenCalledTimes(1);
  await button.click();
  await fake.push({
    ...snapshot,
    messages: [...snapshot.messages, { ...first, id: "3", text: "hello\nagain" }],
  });
  await expect.element(composer).toHaveValue("hello\nagain");
  await fake.push({ type: "sent", ok: true });
  expect(fake.send).toHaveBeenCalledTimes(2);
  await expect.element(composer).toHaveValue("");
  await composer.fill("private draft");
  await fake.push(null);
  await expect.element(screen.getByRole("log")).not.toBeInTheDocument();
  await screen.getByRole("button", { name: "Reconnect" }).click();
  await fake.push({ ...snapshot, name: "", messages: [] });
  await expect.element(screen.getByRole("textbox")).toHaveValue("");
  await expect.element(screen.getByText("hello")).not.toBeInTheDocument();
  await screen.unmount();
  expect(fake.close).toHaveBeenCalledTimes(2);
});

it("renders inert Dot markdown and allows retrying older history", async () => {
  const fake = setup();
  using _bridge = stubGlobal("desktopBridge", { watchDot: fake.watchDot });
  await using screen = await render(<DotConversation />);
  await fake.push(snapshot);
  await expect.element(screen.getByText("All done")).toBeVisible();
  const log = screen.getByRole("log").element();
  expect(log.querySelector("strong")?.textContent).toBe("All done");
  expect(log.querySelector("img, a")).toBeNull();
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
