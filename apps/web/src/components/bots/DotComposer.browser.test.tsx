import "../../index.css";
import type { UploadChatImageAttachment } from "@t3tools/contracts/chatAttachment";
import { useState } from "react";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import { act, render } from "../../../test/render";
import { DotComposer } from "./DotComposer";

function Composer({
  send,
}: {
  send: (text: string, images: readonly UploadChatImageAttachment[]) => void;
}) {
  const [draft, setDraft] = useState("");
  const [images, setImages] = useState<readonly UploadChatImageAttachment[]>([]);
  return (
    <DotComposer
      draft={draft}
      onEdit={setDraft}
      images={images}
      onImagesChange={setImages}
      quotes={[]}
      onEditQuote={() => {}}
      onSend={() => send(draft, images)}
      sent="idle"
    />
  );
}

function image(name: string) {
  const png = atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  );
  return new File([Uint8Array.from(png, (c) => c.charCodeAt(0))], name, { type: "image/png" });
}

it("uses the thread editor for Markdown and submits multiline text with Enter", async () => {
  const send = vi.fn();
  await using screen = await render(<Composer send={send} />);
  const editor = screen.getByRole("textbox", { name: "Message your Dot" });
  await expect.element(editor).toHaveAttribute("contenteditable", "true");
  await editor.click();
  const clipboard = new DataTransfer();
  clipboard.setData("text/plain", "**Check this**");
  await act(() => {
    editor
      .element()
      .dispatchEvent(
        new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: clipboard }),
      );
  });
  await userEvent.keyboard("{Shift>}{Enter}{/Shift}again{Enter}");
  expect(send).toHaveBeenCalledExactlyOnceWith("**Check this**\nagain", []);
});

it("attaches images by paste and drop, allows removal and sends an image without text", async () => {
  const send = vi.fn();
  await using screen = await render(<Composer send={send} />);
  const editor = screen.getByRole("textbox");
  const submit = screen.getByRole("button", { name: "Submit message" });
  await expect.element(submit).toBeDisabled();
  const clipboard = new DataTransfer();
  clipboard.items.add(image("one.png"));
  await act(() => {
    editor
      .element()
      .dispatchEvent(
        new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: clipboard }),
      );
  });
  const remove = screen.getByRole("button", { name: "Remove one.png" });
  await expect.element(remove).toBeVisible();
  const transfer = new DataTransfer();
  transfer.items.add(image("two.png"));
  await act(() => {
    editor
      .element()
      .dispatchEvent(
        new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: transfer }),
      );
  });
  await screen.getByRole("button", { name: "Preview two.png" }).click();
  await expect.element(screen.getByRole("dialog")).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await remove.click();
  await submit.click();
  expect(send).toHaveBeenCalledExactlyOnceWith("", [
    expect.objectContaining({
      name: "two.png",
      type: "image",
      mimeType: "image/png",
      dataUrl: expect.stringMatching(/^data:image\/png;base64,/u),
    }),
  ]);
});

it("rejects unsupported or excessive attachments as a batch", async () => {
  const send = vi.fn();
  await using screen = await render(<Composer send={send} />);
  const picker = screen.container.querySelector<HTMLInputElement>('input[type="file"]')!;
  for (const files of [
    [image("one.png"), new File(["text"], "note.txt", { type: "text/plain" })],
    [image("bad\\name.png")],
    Array.from({ length: 11 }, () => image("extra.png")),
  ]) {
    const transfer = new DataTransfer();
    for (const file of files) transfer.items.add(file);
    await act(() => {
      picker.files = transfer.files;
      picker.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await expect.element(screen.getByRole("alert")).toBeVisible();
    await expect.element(screen.getByRole("button", { name: "Submit message" })).toBeDisabled();
    expect(screen.container.querySelector("img")).toBeNull();
  }
});
