import { expect, it, vi } from "vite-plus/test";
import { render, stubGlobal } from "../../../test/render";
import { DotMarkdown } from "./DotMarkdown";

it("opens a review in the system browser and a scoped thread inside T3 only on click", async () => {
  const openExternal = vi.fn(async () => true);
  using _bridge = stubGlobal("desktopBridge", { openExternal });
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
  expect(openExternal).toHaveBeenCalledExactlyOnceWith(review);
  expect(screen.router?.state.location.pathname).toBe("/");
  await screen.getByRole("link", { name: "Original thread" }).click();
  expect(screen.router?.state.location.pathname).toBe("/env-1/thread-2");
  expect(openExternal).toHaveBeenCalledTimes(1);
});

it("keeps images, HTML, local paths, commands and unsupported links inert", async () => {
  const text = [
    "![Diagram](https://example.com/image.png) [File](/tmp/private) [Local](file:///tmp/private)",
    "[Script](javascript:alert) [Command](command:run) [Plain](http://example.com)",
    "[Userinfo](https://user@example.com/) [Incomplete](t3-thread://v2/env)",
    "[Path](t3-thread://v2/../settings) [Relative](//example.com)",
    '<a href="https://example.com">raw</a> <img src="https://example.com/pixel">',
    "`[Example](https://example.com)`",
    "```draft Slack",
    "Hello",
    "```",
  ].join("\n\n");
  await using screen = await render(<DotMarkdown text={text} />);
  expect(screen.container.textContent).toContain("Diagram");
  expect(screen.container.textContent).toContain("File");
  expect(screen.container.querySelector("a, button, img, iframe, script, video, audio")).toBeNull();
});
