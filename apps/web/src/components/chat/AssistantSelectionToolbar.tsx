import { Button } from "../ui/button";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { useAtomValue } from "@effect/atom-react";
import {
  ASSISTANT_CITATION_MAX_TEXT_LENGTH,
  type AssistantCitation,
} from "@t3tools/contracts/assistantCitations";
import { MessageId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { T, useGT } from "gt-react";
import { PinIcon } from "lucide-react";
import {
  type MouseEvent,
  use,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { resolveShortcutCommand, type ShortcutMatchContext } from "~/keybindings";
import {
  captureAssistantTextSelection,
  type AssistantCitationSourceAnchor,
} from "~/lib/assistantTextSelection";
import { isEditableFocused } from "~/lib/editableFocus";
import {
  isSelectionRectVisible,
  observeSelectionActions,
  resolveSelectionToolbarMaxWidth,
  resolveSelectionToolbarPosition,
  selectionClipRects,
  type SelectionPoint,
} from "~/lib/selectionActions";
import { useOwnerWindow } from "~/lib/ownerWindow";
import { primaryServerKeybindingsAtom } from "~/state/server";
import { AssistantSelectionMenu } from "./AssistantSelectionMenu";
import { usePortalContainer } from "../ui/portal-container";
import { BackgroundThreadContext, HiddenThreadContext } from "./backgroundThread";
import { useThreadShelfStore } from "../../threadShelfStore";
import { toastManager } from "../ui/toast";
import { useTypeToCiteListener } from "~/lib/forkTypeToCite";
import { StartThreadFromSelectionButton } from "./StartThreadFromSelection";

export function AssistantSelectionToolbar({
  viewport,
  isWorking,
  threadRef,
  onCite: citeThread,
  onQuote,
  getShortcutContext,
  onAskInSideChat,
  readFromHere,
}: {
  viewport: HTMLElement | null;
  isWorking: boolean;
  threadRef: ScopedThreadRef | null;
  onQuote?: (text: string, comment?: string) => boolean;
  onCite?: (citation: AssistantCitation, sourceAnchor: AssistantCitationSourceAnchor) => boolean;
  getShortcutContext?: ((target?: EventTarget | null) => ShortcutMatchContext) | undefined;
  /** Starts a side chat whose unsent draft cites the selection; false keeps the selection. */
  onAskInSideChat?: (citation: AssistantCitation) => boolean;
  /** Reads a reply aloud from the start of the selection. */
  readFromHere?: {
    readonly canRead: (messageId: MessageId) => boolean;
    readonly read: (messageId: MessageId, node: Node, offset: number) => void;
  };
}) {
  type Passage = Omit<AssistantCitation, keyof ScopedThreadRef>;
  const onCite = threadRef
    ? citeThread &&
      ((passage: Passage, source: AssistantCitationSourceAnchor) =>
        citeThread({ ...threadRef, ...passage }, source))
    : onQuote && (({ text, comment }: Passage) => onQuote(text, comment));
  const scope = threadRef && scopedThreadKey(threadRef);
  const [capturedSelection, setSelection] = useState<{
    scope: string | null;
    citation: Passage;
    placement: Pick<
      Parameters<typeof resolveSelectionToolbarPosition>[0],
      "bounds" | "selection" | "anchorLeft" | "release"
    >;
    sourceAnchor: AssistantCitationSourceAnchor;
  } | null>(null);
  const selection = capturedSelection?.scope === scope ? capturedSelection : null;
  const toolbarRef = useRef<HTMLDivElement>(null);
  const citeButtonRef = useRef<HTMLButtonElement>(null);
  const actionsRef = useRef<ReturnType<typeof observeSelectionActions> | null>(null);
  const backgroundThread = use(BackgroundThreadContext);
  const gt = useGT();
  const hiddenThread = use(HiddenThreadContext);
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const view = useOwnerWindow();
  const portalContainer = usePortalContainer();
  const handleKeyDown = useEffectEvent((event: KeyboardEvent) => {
    const toolbar = toolbarRef.current;
    if (!toolbar || event.isComposing || event.defaultPrevented) return;
    const citeButton = citeButtonRef.current;
    if (citeButton && !citeButton.disabled) {
      const context = getShortcutContext?.(event.target) ?? {
        editableFocus: isEditableFocused(event.target),
      };
      if (
        resolveShortcutCommand(event, keybindings, { context }) === "chat.citeSelection" &&
        // Screen readers can select reply text while focus stays in the composer.
        (!context.editableFocus ||
          (viewport !== null && captureAssistantTextSelection(viewport, view.getSelection())))
      ) {
        event.preventDefault();
        event.stopPropagation();
        citeButton.click();
        return;
      }
    }
    if (
      backgroundThread ||
      toolbar.contains(event.target as Node) ||
      event.key !== "Tab" ||
      event.shiftKey ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey
    ) {
      return;
    }
    const action = toolbar.querySelector<HTMLButtonElement>("button:enabled");
    if (!action) return;
    event.preventDefault();
    event.stopPropagation();
    action.focus({ preventScroll: true });
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- measures the toolbar DOM node and places it beside the selection before paint; its size follows the actions shown
  useLayoutEffect(() => {
    const toolbar = toolbarRef.current;
    if (!toolbar || !selection) return;
    const viewport = { width: view.innerWidth, height: view.innerHeight };
    // Set before measuring: a narrow timeline wraps the actions, which changes the height, and
    // an earlier position near the right edge would wrap them sooner.
    toolbar.style.left = "0px";
    toolbar.style.maxWidth = `${resolveSelectionToolbarMaxWidth({ bounds: selection.placement.bounds, viewport })}px`;
    const position = resolveSelectionToolbarPosition({
      ...selection.placement,
      release: onCite ? (selection.placement.release ?? null) : null,
      size: { width: toolbar.offsetWidth, height: toolbar.offsetHeight },
      viewport,
    });
    toolbar.style.left = `${position.x}px`;
    toolbar.style.top = `${position.y}px`;
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the working row can move the selection without a scroll or selectionchange
  useEffect(() => {
    if (!isWorking && toolbarRef.current) actionsRef.current?.selectionChanged();
  }, [isWorking]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to document selectionchange and keydown to track text selections in the viewport
  useEffect(() => {
    if (!viewport) return;
    const clear = () => setSelection(null);
    const update = (release: SelectionPoint | null) => {
      const nativeSelection = view.getSelection();
      const captured = captureAssistantTextSelection(viewport, nativeSelection);
      const messageId = captured?.source.dataset.assistantCitationSource;
      if (!captured || !messageId) {
        clear();
        return;
      }
      const rect = captured.range.getBoundingClientRect();
      const viewportRect = viewport.getBoundingClientRect();
      if (!isSelectionRectVisible(rect, [viewportRect])) {
        clear();
        return;
      }
      // A selection can cross blocks with different clipping ancestors.
      const common = captured.range.commonAncestorContainer;
      const walker = view.document.createTreeWalker(common, NodeFilter.SHOW_TEXT);
      let node = common.nodeType === Node.TEXT_NODE ? common : walker.nextNode();
      let visible = false;
      for (; node && !visible; node = walker.nextNode()) {
        if (!captured.range.intersectsNode(node)) continue;
        if (node.parentElement && getComputedStyle(node.parentElement).userSelect === "none")
          continue;
        const fragment = view.document.createRange();
        fragment.selectNodeContents(node);
        if (node === captured.range.startContainer) {
          fragment.setStart(node, captured.range.startOffset);
        }
        if (node === captured.range.endContainer) {
          fragment.setEnd(node, captured.range.endOffset);
        }
        if (!fragment.toString().trim()) continue;
        const lines = Array.from(fragment.getClientRects());
        if (!lines.some((line) => isSelectionRectVisible(line, [viewportRect]))) continue;
        const clips = [viewportRect, ...selectionClipRects(node.parentElement, viewport)];
        visible = lines.some((line) => isSelectionRectVisible(line, clips));
      }
      if (!visible) {
        clear();
        return;
      }
      setSelection({
        scope,
        sourceAnchor: { source: captured.source, range: captured.range, viewport },
        citation: {
          version: 1,
          messageId: MessageId.make(messageId),
          ...captured.selector,
        },
        placement: {
          bounds: viewportRect,
          selection: rect,
          // The message's own edge, so selections without a release point share one column.
          anchorLeft: captured.source.getBoundingClientRect().left,
          release,
        },
      });
    };
    const actions = observeSelectionActions({
      element: viewport,
      getActionElement: () => toolbarRef.current,
      restoreAfterScroll: true,
      immediateMultiClick: true,
      onSelection: update,
      onDismiss: clear,
    });
    actionsRef.current = actions;
    // Cite belongs to whichever visible timeline owns the selection; Tab stays foreground-only.
    if (!hiddenThread) view.document.addEventListener("keydown", handleKeyDown, true);
    view.document.addEventListener("selectionchange", actions.selectionChanged);
    return () => {
      view.document.removeEventListener("keydown", handleKeyDown, true);
      view.document.removeEventListener("selectionchange", actions.selectionChanged);
      actions.dispose();
      actionsRef.current = null;
    };
  }, [hiddenThread, scope, view, viewport]);

  useTypeToCiteListener(selection !== null && !hiddenThread, (comment) => {
    if (
      !selection ||
      !onCite ||
      selection.citation.text.length > ASSISTANT_CITATION_MAX_TEXT_LENGTH
    ) {
      return false;
    }
    if (!onCite({ ...selection.citation, comment }, selection.sourceAnchor)) return false;
    view.getSelection()?.removeAllRanges();
    actionsRef.current?.cancel();
    setSelection(null);
    return true;
  });

  if (!selection) return null;
  const tooLong = selection.citation.text.length > ASSISTANT_CITATION_MAX_TEXT_LENGTH;
  const dismiss = () => {
    actionsRef.current?.cancel();
    setSelection(null);
  };
  const cite = (event: MouseEvent<HTMLButtonElement>) => {
    let { sourceAnchor } = selection;
    // Keyboard activation reports detail 0. Keep the editor clear of a tapping finger.
    if (
      event.detail > 0 &&
      !("pointerType" in event.nativeEvent && event.nativeEvent.pointerType === "touch")
    ) {
      const source = sourceAnchor.source.getBoundingClientRect();
      sourceAnchor = {
        ...sourceAnchor,
        clickedAt: { x: event.clientX - source.left, y: event.clientY - source.top },
      };
    }
    if (tooLong || !onCite?.(selection.citation, sourceAnchor)) return false;
    view.getSelection()?.removeAllRanges();
    dismiss();
    return true;
  };
  const citation = threadRef && { ...threadRef, ...selection.citation };
  const askInSideChat = () => {
    if (tooLong || !citation || !onAskInSideChat?.(citation)) return;
    view.getSelection()?.removeAllRanges();
    dismiss();
  };
  const { messageId } = selection.citation;
  const readable = readFromHere?.canRead(messageId) === true;
  const read = () => {
    const { range } = selection.sourceAnchor;
    readFromHere?.read(messageId, range.startContainer, range.startOffset);
    view.getSelection()?.removeAllRanges();
    dismiss();
  };
  if (!onCite && !onAskInSideChat && !readable) return null;
  const menu = {
    ref: toolbarRef,
    citeButtonRef,
    tooLong,
    onCite: onCite && cite,
    onAskInSideChat: onAskInSideChat && askInSideChat,
    onRead: readable ? read : undefined,
    dismiss,
  };
  const container = portalContainer ?? document.body;
  if (!citation || !threadRef) return createPortal(<AssistantSelectionMenu {...menu} />, container);
  return createPortal(
    <AssistantSelectionMenu {...menu}>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        disabled={tooLong}
        aria-label={gt`Pin selection to shelf`}
        onClick={() => {
          if (!useThreadShelfStore.getState().pin(citation)) {
            toastManager.add({
              type: "error",
              title: gt`Could not save the shelf on this device`,
            });
            return;
          }
          view.getSelection()?.removeAllRanges();
          dismiss();
        }}
      >
        <PinIcon aria-hidden="true" />
        <T>Pin</T>
      </Button>
      <StartThreadFromSelectionButton
        threadRef={threadRef}
        citation={citation}
        disabled={tooLong}
        onStart={() => {
          view.getSelection()?.removeAllRanges();
          dismiss();
        }}
      />
    </AssistantSelectionMenu>,
    container,
  );
}
