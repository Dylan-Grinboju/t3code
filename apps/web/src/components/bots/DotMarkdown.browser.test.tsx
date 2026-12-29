import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { expect, it, vi } from "vite-plus/test";
import { render, stubGlobal } from "../../../test/render";
import { __setClientSettingsForTests, getClientSettings } from "../../hooks/useSettings";
import { DotMarkdown } from "./DotMarkdown";
import { DotMessage } from "./DotMessage";

it("opens a review in the system browser and a scoped thread inside T3 only on click", async () => {
  const openExternal = vi.fn(async () => true);
  using _bridge = stubGlobal("desktopBridge", {
    openExternal,
    getClientSettings: async () => ({ browserLinkTarget: "system" }),
  });
  const review = "https://github.com/example/repo/pull/42#discussion_r123";
  await using screen = await render(
    <DotMarkdown
      text={`**Ready** [Review](${review}) [Original thread](t3-thread://v2/env-1/thread-2)`}
    />,
  );
  expect(screen.container.querySelector("strong")?.textContent).toBe("Ready");
  const link = screen.getByRole("link", { name: "Review" });
  await expect.element(link).toHaveAttribute("href", review);
  await link.hover();
  expect(openExternal).not.toHaveBeenCalled();
  await link.click();
  await vi.waitFor(() => expect(openExternal).toHaveBeenCalledExactlyOnceWith(review));
  expect(screen.router?.state.location.pathname).toBe("/");
  await screen.getByRole("link", { name: /Original thread/ }).click();
  expect(screen.router?.state.location.pathname).toBe("/env-1/thread-2");
  expect(openExternal).toHaveBeenCalledTimes(1);
});

it("uses a local icon and falls back to the system browser when the panel is unavailable", async () => {
  const settings = getClientSettings();
  __setClientSettingsForTests({ ...settings, browserLinkTarget: "app" });
  const panelRef = {
    environmentId: EnvironmentId.make("local"),
    threadId: ThreadId.make("dot-panel"),
  };
  const url = "https://example.invalid/docs";
  const openExternal = vi.fn(async () => true);
  using _bridge = stubGlobal("desktopBridge", { openExternal });
  try {
    await using screen = await render(
      <DotMarkdown text={`[Read docs](${url})`} panelRef={panelRef} />,
    );
    const link = screen.getByRole("link", { name: "Read docs" });
    await link.hover();
    expect(screen.container.querySelector("img")).toBeNull();
    expect(screen.container.querySelector("a svg")).not.toBeNull();
    expect(openExternal).not.toHaveBeenCalled();
    await link.click();
    await vi.waitFor(() => expect(openExternal).toHaveBeenCalledExactlyOnceWith(url));
  } finally {
    __setClientSettingsForTests(settings);
  }
});

it("keeps images, HTML, local paths, commands and unsupported links inert", async () => {
  const text = [
    "![Diagram](https://example.com/image.png) [File](/tmp/private) [Local](file:///tmp/private)",
    "[Script](javascript:alert) [Command](command:run) [Plain](http://example.com)",
    "[Userinfo](https://user@example.com/) [Incomplete](t3-thread://v2/env)",
    "[Path](t3-thread://v2/../settings) [Relative](//example.com)",
    `[Plain app](http://${window.location.host}/env/thread)`,
    '<a href="https://example.com">raw</a> <img src="https://example.com/pixel">',
    "`[Example](https://example.com)`",
    "```draft Slack",
    "Hello",
    "```",
  ].join("\n\n");
  await using screen = await render(<DotMarkdown text={text} />);
  expect(screen.container.textContent).toContain("Diagram");
  expect(screen.container.textContent).toContain("File");
  expect(screen.container.querySelector("a, img, iframe, script, video, audio")).toBeNull();
  for (const button of screen.container.querySelectorAll("button")) {
    expect(["Copy code", "Disable line wrap", "Wrap lines"]).toContain(
      button.getAttribute("aria-label"),
    );
  }
});

it("renders native user and Dot messages, keeps attachments inert and limits Cite to replies", async () => {
  const message = {
    id: "user",
    mine: true,
    text: "**Look**",
    time: "2026-12-29T07:00:00Z",
    fileNames: ["report.pdf"],
  };
  await using screen = await render(
    <>
      <DotMessage message={message} name="Orion" />
      <DotMessage
        message={{
          ...message,
          id: "reply",
          mine: false,
          text: "**Done**",
          fileNames: ["table.csv"],
        }}
        name="Orion"
      />
      <DotMessage
        message={{
          ...message,
          id: "attachment",
          mine: false,
          text: "",
          fileNames: ["/hidden/Image.png", "C:\\hidden\\Image.png", ""],
        }}
        name="Orion"
      />
    </>,
  );
  expect(
    screen.container.querySelector("[data-user-message-bubble] .user-message-markdown strong")
      ?.textContent,
  ).toBe("Look");
  expect(screen.container.querySelectorAll("[data-assistant-citation-source]")).toHaveLength(1);
  expect(
    screen.container.querySelector('[data-assistant-citation-source="reply"] strong')?.textContent,
  ).toBe("Done");
  expect(
    [...screen.container.querySelectorAll('[data-slot="context-chip-label"]')].map(
      (chip) => chip.textContent,
    ),
  ).toEqual(["report.pdf", "table.csv", "Image.png", "Image.png", "File"]);
  expect(screen.container.textContent).not.toContain("Non-text message");
  expect(screen.container.querySelector("a, img")).toBeNull();
  expect(screen.container.querySelectorAll('button[aria-label="Copy message"]')).toHaveLength(2);
});
