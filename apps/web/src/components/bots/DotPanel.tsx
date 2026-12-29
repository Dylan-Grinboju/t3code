import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { AuthPreviewOperateScope } from "@t3tools/contracts/auth";
import type { ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { IssueTrackerKind } from "@t3tools/contracts/issue";
import type { PullRequestRef } from "@t3tools/contracts/pullRequest";
import { createContext, Suspense, use, useRef, useState, type ReactNode } from "react";

import { usePreviewAvailable } from "~/browser/previewRuntime";
import { useRightPanelSheetLayout } from "~/hooks/useRightPanelSheetLayout";
import { useRightPanelSurfaceClose } from "~/hooks/useRightPanelSurfaceClose";
import { useClientSettings } from "~/hooks/useSettings";
import { shortcutLabelForCommand, type ShortcutMatchContext } from "~/keybindings";
import { lazyPanel } from "~/lib/lazyPanel";
import { isPreviewFocused } from "~/lib/previewFocus";
import { usePanelAnimationSettings, usePanelPresence } from "~/panelAnimations";
import {
  selectSelectedRightPanelSurface,
  selectThreadRightPanelState,
  useRightPanelStore,
  type RightPanelSurface,
} from "~/rightPanelStore";
import { primaryServerKeybindingsAtom } from "~/state/server";
import { useEnvironmentScope } from "~/state/session";
import type { RightPanelTabsHandle } from "../RightPanelTabs";
import { ChatRightPanel } from "../chat/ChatRightPanel";
import { PanelLayoutControls, WorkspaceTitlebarControls } from "../chat/PanelLayoutControls";
import { IssueDetailPanel, loadPullRequestDetailPanel } from "../chat/rightPanelSurfacePreload";
import { useChatShortcuts } from "../chat/useChatShortcuts";
import { useRightPanelActions } from "../chat/useRightPanelActions";
import { issuePanelReference } from "../issue/useIssueIntentPrefetch";
import { PullRequestMarkdownPanelContext } from "../pullRequest/PullRequestMarkdown";

export { useDotPanelRef } from "~/state/pagePanel";

const PreviewPanel = lazyPanel(async () => ({
  default: (await import("../preview/PreviewPanel")).PreviewPanel,
}));
const PullRequestDetailPanel = lazyPanel(loadPullRequestDetailPanel);
const DotPanelControls = createContext<ReactNode>(null);
const emptyLabels = new Map<string, string>();
const emptyIds = new Set<string>();
const noop = () => undefined;

export function DotPanelActions() {
  return use(DotPanelControls);
}

export function DotPanel({
  panelRef,
  background,
  children,
}: {
  panelRef: ScopedThreadRef | null;
  background: boolean;
  children: ReactNode;
}) {
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const canOperate = useEnvironmentScope(panelRef?.environmentId ?? null, AuthPreviewOperateScope);
  const available = usePreviewAvailable(panelRef?.environmentId ?? null);
  const canBrowse = canOperate && available;
  const sheet = useRightPanelSheetLayout();
  const sharedWidth = useClientSettings((settings) => settings.sharedPanelWidth);
  const [layout, setLayout] = useState<HTMLDivElement | null>(null);
  const tabs = useRef<RightPanelTabsHandle>(null);
  const panel = useRightPanelStore((state) =>
    selectThreadRightPanelState(state.byThreadKey, panelRef),
  );
  const selected = useRightPanelStore((state) =>
    selectSelectedRightPanelSurface(state.byThreadKey, panelRef),
  );
  const panelOpen = panel.isOpen && selected !== null;
  const maximized = !sheet && panelOpen && panel.maximized === true;
  const previewOpen = panelOpen && selected.kind === "preview";
  const scope = panelRef && scopedThreadKey(panelRef);
  const animation = usePanelAnimationSettings();
  const presence = usePanelPresence(
    panelOpen,
    panel,
    animation.active,
    scope,
    animation.durationMs,
  );
  const rendered = presence.value;
  const surface = rendered?.surfaces.find((entry) => entry.id === rendered.activeSurfaceId);
  const actions = useRightPanelActions({
    activeThreadRef: panelRef,
    activeProject: null,
    activeRightPanelSurface: panelOpen ? selected : null,
    serverSettings: null,
    pullRequestPanelTarget: null,
    threadPanelPresentation: "inline",
    isServerThread: false,
    embedded: background,
    diffAvailable: false,
    browserAvailable: available,
    canOperatePreview: canBrowse,
    diffOpen: false,
    previewPanelOpen: previewOpen,
    rightPanelOpen: panelOpen,
    canMaximizeRightPanel: !sheet,
    rightPanelMaximized: maximized,
    supportsPullRequests: false,
    pullRequestsSurfaceAvailable: false,
    subagentsSurfaceAvailable: false,
    gitCwd: null,
    activeProjectCwd: null,
    onDiffPanelOpen: undefined,
  });
  const close = useRightPanelSurfaceClose({ threadRef: panelRef, terminalLabelsById: emptyLabels });
  const toggle = () => {
    if (!selected) actions.createBrowserSurface();
    else actions.toggleRightPanelStable();
  };
  const getShortcutContext = () => ({
    rightPanelOpen: panelOpen,
    previewOpen,
    previewFocus: isPreviewFocused(),
    terminalFocus: false,
    terminalOpen: false,
    modelPickerOpen: false,
    isWeb: false,
    isDesktop: true,
  });
  useChatShortcuts({
    enabled: !!panelRef && !background,
    keybindings,
    scriptKeybindings: [],
    getShortcutContext,
    composerRef: useRef(null),
    branchToolbarRef: useRef(null),
    threadFindActive: false,
    closeThreadFind: noop,
    fallback: noop,
    commands: {
      "rightPanel.toggle": ({ event }) => {
        if (!event.repeat) toggle();
      },
      "rightPanel.toggleMaximized": ({ event }) => {
        if (!event.repeat && !sheet && selected) actions.toggleRightPanelMaximizedStable();
      },
      "rightPanel.close": ({ event }) => {
        if (!panelOpen) return false;
        if (!event.repeat && !tabs.current?.closeSelectedTabs()) close.closeSurface(selected);
      },
    },
  });
  const controls = panelRef && (
    <PanelLayoutControls
      showThreadPanelControl={false}
      showTerminalControl={false}
      terminalAvailable={false}
      terminalOpen={false}
      terminalShortcutLabel={null}
      threadPanelOpen={false}
      threadPanelPresentation="inline"
      threadPanelShortcutLabel={null}
      onToggleThreadPanel={noop}
      onToggleTerminal={noop}
      rightPanelAvailable={canBrowse || !!selected}
      rightPanelOpen={panelOpen}
      rightPanelShortcutLabel={shortcutLabelForCommand(keybindings, "rightPanel.toggle")}
      onToggleRightPanel={toggle}
    />
  );
  return (
    <div ref={setLayout} className="flex min-h-0 min-w-0 flex-1">
      <div className={maximized ? "hidden" : "flex min-h-0 min-w-0 flex-1 flex-col"}>
        <DotPanelControls value={panelOpen ? null : controls}>{children}</DotPanelControls>
      </div>
      {panelOpen && !sheet && !background && (
        <WorkspaceTitlebarControls
          rightPanelOpen={panelOpen}
          showMaximizeControl
          animationsActive={animation.active}
          maximized={maximized}
          onToggleMaximized={actions.toggleRightPanelMaximizedStable}
          maximizeShortcutLabel={shortcutLabelForCommand(keybindings, "rightPanel.toggleMaximized")}
        >
          {controls}
        </WorkspaceTitlebarControls>
      )}
      {panelRef && presence.present && rendered && surface && !background && (
        <ChatRightPanel
          ref={tabs}
          threadRef={panelRef}
          sheet={sheet}
          workspaceLayoutElement={layout}
          widthStorageKey={sharedWidth ? undefined : "t3code:dot-panel-width"}
          sheetAnimationDurationMs={animation.active ? animation.durationMs : 0}
          onCloseSheet={actions.closePreviewPanelStable}
          open={panelOpen}
          keybindings={keybindings}
          getShortcutContext={getShortcutContext}
          maximized={maximized}
          onToggleMaximized={sheet ? undefined : actions.toggleRightPanelMaximizedStable}
          layoutControls={panelOpen ? controls : null}
          surfaces={rendered.surfaces}
          selectionScope={scope}
          environmentId={panelRef.environmentId}
          activeSurfaceId={surface.id}
          pendingSurfaceIds={emptyIds}
          terminalLabelsById={emptyLabels}
          onActivate={actions.activateRightPanelSurfaceStable}
          onCloseSurface={close.closeSurface}
          onCloseSelectedSurfaces={close.closeSelectedSurfaces}
          onCloseOtherSurfaces={close.closeOtherSurfaces}
          onCloseSurfacesToRight={close.closeSurfacesToRight}
          onCloseAllSurfaces={close.closeAllSurfaces}
          onMoveSurfaces={actions.moveRightPanelSurfacesStable}
          onCopyFilePath={noop}
          onDuplicateBrowser={actions.duplicateBrowserSurfaceStable}
          onAddBrowser={() => actions.createBrowserSurface()}
          onAddBrowserInProfile={actions.createBrowserSurfaceStable}
          onAddTerminal={noop}
          onAddDiff={noop}
          onAddFiles={noop}
          onAddPullRequest={noop}
          onAddPullRequests={noop}
          onAddDevice={noop}
          browserAvailable={canBrowse}
          terminalAvailable={false}
          diffAvailable={false}
          filesAvailable={false}
          pullRequestAvailable={false}
          pullRequestsAvailable={false}
          deviceAvailable={false}
        >
          <Suspense fallback={null}>
            <PullRequestMarkdownPanelContext value={panelRef}>
              <DotSurface
                key={surface.id}
                panelRef={panelRef}
                surface={surface}
                visible={panelOpen}
                getShortcutContext={getShortcutContext}
              />
            </PullRequestMarkdownPanelContext>
          </Suspense>
        </ChatRightPanel>
      )}
    </div>
  );
}

function DotSurface({
  panelRef,
  surface,
  visible,
  getShortcutContext,
}: {
  panelRef: ScopedThreadRef;
  surface: RightPanelSurface;
  visible: boolean;
  getShortcutContext: () => ShortcutMatchContext;
}) {
  if (surface.kind === "preview")
    return (
      <PreviewPanel
        mode="embedded"
        threadRef={panelRef}
        tabId={surface.resourceId}
        visible={visible}
      />
    );
  if (surface.kind !== "issue" && surface.kind !== "pull-request") return null;
  const { environmentId } = panelRef;
  const projectId = surface.projectId as ProjectId;
  const openPullRequest = (reference: PullRequestRef) =>
    useRightPanelStore.getState().openPullRequest(panelRef, {
      projectId: reference.projectId,
      repository: reference.repository,
      number: reference.number,
      ...(reference.host ? { host: reference.host } : {}),
    });
  if (surface.kind === "issue")
    return (
      <IssueDetailPanel
        environmentId={environmentId}
        reference={issuePanelReference({
          projectId,
          tracker: surface.tracker as IssueTrackerKind,
          host: surface.host,
          scope: surface.scope,
          key: surface.key,
        })}
        url={surface.url}
        onSelectPullRequest={openPullRequest}
        onSelectIssue={({ host, ...reference }) =>
          useRightPanelStore
            .getState()
            .openIssue(panelRef, { ...reference, ...(host ? { host } : {}) })
        }
      />
    );
  return (
    <PullRequestDetailPanel
      environmentId={environmentId}
      getShortcutContext={getShortcutContext}
      shortcutsEnabled={visible}
      reference={{
        projectId,
        repository: surface.repository,
        number: surface.number,
        ...(surface.host ? { host: surface.host } : {}),
      }}
      initialTab={surface.detailTab ?? "summary"}
      revealUrl={surface.revealUrl}
      onSelectPullRequest={openPullRequest}
      onRevealSettled={(url) =>
        useRightPanelStore.getState().settlePullRequestReveal(panelRef, surface.id, url)
      }
      onTabChange={(tab) =>
        useRightPanelStore.getState().setPullRequestDetailTab(panelRef, surface.id, tab)
      }
    />
  );
}
