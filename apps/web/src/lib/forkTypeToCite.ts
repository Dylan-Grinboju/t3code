import * as Schema from "effect/Schema";
import { useEffect } from "react";

import { isTypingShortcutReserved } from "../components/chat/composerFocusRedirect";
import { useLocalStorage } from "../hooks/useLocalStorage";
import { useStableCallback } from "../hooks/useStableCallback";
import { isEditableFocused } from "./editableFocus";
import { eventDocument, isElementOfAnyWindow, useOwnerWindow } from "./ownerWindow";

const TYPE_TO_CITE_KEY = "t3code:fork-type-to-cite";

export function useTypeToCite() {
  return useLocalStorage(TYPE_TO_CITE_KEY, false, Schema.Boolean);
}

function printableKey(event: KeyboardEvent): string | null {
  if (
    event.defaultPrevented ||
    event.isComposing ||
    event.keyCode === 229 ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    event.key.length !== 1 ||
    isEditableFocused(event.target)
  ) {
    return null;
  }
  return event.key;
}

const activeHandlers = new WeakMap<Document, (text: string) => boolean>();
const pendingText = new WeakMap<Document, string>();

export function hasTypeToCiteSelection(document: Document): boolean {
  return activeHandlers.has(document);
}

function bufferUntilCommentFocus(document: Document) {
  pendingText.set(document, "");
  const finish = () => {
    pendingText.delete(document);
    clearTimeout(timeout);
    document.removeEventListener("focusin", onFocusIn, true);
    document.removeEventListener("keydown", claimTypeToCite, true);
  };
  const onFocusIn = (event: FocusEvent) => {
    if (!isElementOfAnyWindow(event.target)) return;
    const input = event.target.closest<HTMLTextAreaElement>("textarea");
    if (!input?.closest("[data-citation-comment-editor]")) return;
    const text = pendingText.get(document);
    finish();
    if (!text) return;
    input.setRangeText(text, input.value.length, input.value.length, "end");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const timeout = setTimeout(finish, 1000);
  document.addEventListener("focusin", onFocusIn, true);
  document.addEventListener("keydown", claimTypeToCite, true);
}

export function claimTypeToCite(event: KeyboardEvent): boolean {
  const document = eventDocument(event);
  const pending = pendingText.get(document);
  const activeHandler = activeHandlers.get(document);
  if (pending === undefined && !activeHandler) return false;
  const key = printableKey(event);
  if (key === null) return false;
  if (pending !== undefined) {
    pendingText.set(document, pending + key);
  } else if (!key.trim() || isTypingShortcutReserved(event) || !activeHandler?.(key)) {
    return false;
  } else {
    bufferUntilCommentFocus(document);
  }
  event.preventDefault();
  event.stopPropagation();
  return true;
}

export function useTypeToCiteListener(active: boolean, onType: (text: string) => boolean) {
  const [enabled] = useTypeToCite();
  const handle = useStableCallback(onType);
  const { document } = useOwnerWindow();
  const listening = active && enabled;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- listens for document keydown while a citable selection is showing
  useEffect(() => {
    if (!listening) return;
    activeHandlers.set(document, handle);
    const onKeyDown = (event: KeyboardEvent) => claimTypeToCite(event);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      if (activeHandlers.get(document) === handle) activeHandlers.delete(document);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [document, handle, listening]);
}
