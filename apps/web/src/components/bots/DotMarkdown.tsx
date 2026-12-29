import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { shouldPreserveAssistantLineBreaks } from "@t3tools/shared/assistantInsights";
import { parseThreadLinkHref } from "@t3tools/shared/threadLinks";
import { parseUrl } from "@t3tools/shared/url";
import type { Element, Root } from "hast";

import { useClientSettings } from "../../hooks/useSettings";
import { wordsHast } from "../../markdown/wordsHast";
import ChatMarkdown from "../ChatMarkdown";
import { transformMarkdownUrls } from "../chat/markdownRenderer";
import { threadLinkOrigins } from "../chat/MarkdownThreadLink";
import { MESSAGE_HEADING_LEVEL } from "../chat/TimelineRowParts";

function safeLink(href: string, origins: readonly string[]) {
  const url = parseUrl(href);
  if (!url || url.username || url.password) return "";
  const thread = parseThreadLinkHref(href, url.protocol === "https:" ? origins : []);
  if (thread) {
    return thread.environmentId !== null &&
      [thread.environmentId, thread.threadId].every((id) => /^[\w-]+(?:\.[\w-]+)*$/.test(id))
      ? href
      : "";
  }
  return url.protocol === "https:" ? url.href : "";
}

function restrictDotContent(node: Root | Element) {
  for (const child of node.children) {
    if (child.type !== "element") continue;
    if (child.tagName === "a" && !child.properties.href) {
      child.tagName = "span";
      child.properties = {};
    } else if (child.tagName === "img" || child.properties.dataCodexArtifactTemplate) {
      const label = String(child.properties.alt ?? child.properties.dataDisplayName ?? "");
      child.tagName = "span";
      child.properties = {};
      child.children = [{ type: "text", value: label }];
    } else if (
      child.tagName === "code" &&
      /language-(draft|mermaid)/i.test(String(child.properties.className))
    ) {
      child.properties.className = ["language-text"];
    }
    restrictDotContent(child);
  }
}

export function DotMarkdown({
  text,
  mine = false,
  panelRef,
}: {
  text: string;
  mine?: boolean;
  panelRef?: ScopedThreadRef | null | undefined;
}) {
  const math = useClientSettings((settings) => settings.mathRenderingEnabled);
  const tree = wordsHast(text, {
    math,
    breaks: mine || shouldPreserveAssistantLineBreaks(text),
    escapeHtml: true,
    insights: false,
    localFileLinks: false,
    extensions: mine ? { userMessage: true, leadingWhitespace: true } : {},
  });
  const origins = threadLinkOrigins(panelRef?.environmentId ?? null);
  transformMarkdownUrls(tree, (url, key, node) =>
    node.tagName === "a" && key === "href" ? safeLink(url, origins) : "",
  );
  restrictDotContent(tree);
  return (
    <ChatMarkdown
      text={text}
      tree={tree}
      cwd={undefined}
      threadRef={panelRef ?? undefined}
      sourceControlContent
      privateLinks
      headingLevelOffset={MESSAGE_HEADING_LEVEL}
      className={mine ? "text-message-foreground user-message-markdown" : ""}
    />
  );
}
