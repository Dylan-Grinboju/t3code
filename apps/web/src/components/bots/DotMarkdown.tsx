import { parseThreadLinkHref } from "@t3tools/shared/threadLinks";
import { parseUrl } from "@t3tools/shared/url";
import { Link } from "@tanstack/react-router";
import { useGT } from "gt-react";
import type { ComponentPropsWithoutRef } from "react";

import { useClientSettings } from "../../hooks/useSettings";
import { ensureLocalApi } from "../../localApi";
import { createMarkdownRenderer } from "../chat/markdownRenderer";
import { toastManager } from "../ui/toast";

function DotLink({ href, children }: ComponentPropsWithoutRef<"a">) {
  const gt = useGT();
  if (!href) return children;
  const thread = parseThreadLinkHref(href);
  if (thread?.environmentId) {
    const { environmentId, threadId } = thread;
    if (![environmentId, threadId].every((id) => /^[\w-]+(?:\.[\w-]+)*$/.test(id))) return children;
    return (
      <Link to="/$environmentId/$threadId" params={{ environmentId, threadId }} preload={false}>
        {children}
      </Link>
    );
  }
  const url = parseUrl(href);
  if (url?.protocol !== "https:" || url.username || url.password) return children;
  return (
    <a
      href={url.href}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(event) => {
        event.preventDefault();
        void ensureLocalApi()
          .shell.openExternal(url.href)
          .catch(() => {
            toastManager.add({ type: "error", title: gt`Unable to open in browser` });
          });
      }}
    >
      {children}
    </a>
  );
}

function dotRenderer(math: boolean) {
  return createMarkdownRenderer({
    markdown: {
      math,
      breaks: false,
      escapeHtml: true,
      insights: false,
      localFileLinks: false,
      extensions: {},
    },
    components: {
      a: DotLink,
      img: ({ alt }) => alt ?? null,
    },
    urlTransform: (url, key, node) => (node.tagName === "a" && key === "href" ? url : ""),
  });
}

const plainRenderer = dotRenderer(false);
const mathRenderer = dotRenderer(true);

export function DotMarkdown({ text }: { text: string }) {
  const math = useClientSettings((settings) => settings.mathRenderingEnabled);
  const renderer = math ? mathRenderer : plainRenderer;
  return (
    <div className="chat-markdown w-full min-w-0 text-sm leading-relaxed text-foreground/[calc(90%+var(--appearance-contrast-boost)/10)] [overflow-wrap:anywhere] [word-break:break-word]">
      {renderer.element(renderer.parse(text))}
    </div>
  );
}
