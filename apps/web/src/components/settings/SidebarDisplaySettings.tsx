import { msg, T, useGT, useMessages } from "gt-react";
import { useHideSidebarToolbar } from "../../lib/forkSidebarToolbar";
import { useUsageBarsMeasure } from "../sidebar/SidebarUsageBars";
import { useSidebar } from "../ui/sidebar";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Switch } from "../ui/switch";
import { SettingResetButton, SettingsRow } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";

const SIDEBAR_MODE_LABELS = {
  expanded: msg("Open (default)"),
  strip: msg("Status strip"),
  closed: msg({ context: "sidebar display mode" })`Closed`,
} as const;

export function SidebarDisplaySettings() {
  const gt = useGT();
  const messages = useMessages();
  const setting = useSearchableSetting();
  const {
    displayMode,
    collapsedMode,
    setDisplayMode,
    resetDisplayMode,
    hoverEnabled,
    setHoverEnabled,
  } = useSidebar();
  const [usageBarsMeasure, setUsageBarsMeasure] = useUsageBarsMeasure();
  const [hideToolbar, setHideToolbar] = useHideSidebarToolbar();
  const toolbarSetting = setting("hide-sidebar-toolbar");

  return (
    <>
      <SettingsRow
        {...setting("sidebar-display-mode")}
        description={gt`Choose what the thread sidebar shows when it is not open: nothing, or a strip of thread status icons.`}
        resetAction={
          displayMode !== "expanded" || collapsedMode === "strip" ? (
            <SettingResetButton
              ariaLabel={gt`Reset sidebar to default`}
              onClick={resetDisplayMode}
            />
          ) : null
        }
        control={
          <div className="w-full @min-[32rem]/settings-row:w-auto @min-[32rem]/settings-row:max-w-60">
            <Select
              value={displayMode}
              onValueChange={(mode) => {
                if (mode === "expanded" || mode === "strip" || mode === "closed")
                  setDisplayMode(mode);
              }}
            >
              <SelectTrigger size="sm" className="w-full min-w-0" aria-label={gt`Sidebar`}>
                <SelectValue>
                  <span className="block whitespace-normal">
                    {messages(SIDEBAR_MODE_LABELS[displayMode])}
                  </span>
                </SelectValue>
              </SelectTrigger>
              <SelectPopup align="end" alignItemWithTrigger={false}>
                <SelectItem value="expanded">{messages(SIDEBAR_MODE_LABELS.expanded)}</SelectItem>
                <SelectItem value="strip">{messages(SIDEBAR_MODE_LABELS.strip)}</SelectItem>
                <SelectItem value="closed">{messages(SIDEBAR_MODE_LABELS.closed)}</SelectItem>
              </SelectPopup>
            </Select>
          </div>
        }
      />
      <SettingsRow
        {...setting("sidebar-hover-reveal")}
        description={gt`Show the sidebar over the chat while the pointer is at the left edge of the window.`}
        resetAction={
          hoverEnabled ? (
            <SettingResetButton
              ariaLabel={gt`Reset hover reveal to default`}
              onClick={() => setHoverEnabled(false)}
            />
          ) : null
        }
        control={
          <Switch
            checked={hoverEnabled}
            onCheckedChange={(checked) => setHoverEnabled(Boolean(checked))}
            aria-label={gt`Reveal sidebar on left-edge hover`}
          />
        }
      />
      <SettingsRow
        {...toolbarSetting}
        description={gt`The toolbar is shown by default. Hide it to move Search and the project filter to the top of the sidebar.`}
        resetAction={
          hideToolbar ? (
            <SettingResetButton
              ariaLabel={gt`Reset sidebar toolbar to default`}
              onClick={() => setHideToolbar(false)}
            />
          ) : null
        }
        control={
          <Switch
            checked={hideToolbar}
            onCheckedChange={setHideToolbar}
            aria-label={toolbarSetting.title}
          />
        }
      />
      <SettingsRow
        {...setting("sidebar-usage-bars")}
        description={gt`Fill the sidebar usage bars with the share of each limit left, or the share used.`}
        resetAction={
          usageBarsMeasure !== "remaining" ? (
            <SettingResetButton
              ariaLabel={gt`Reset usage bars to default`}
              onClick={() => setUsageBarsMeasure("remaining")}
            />
          ) : null
        }
        control={
          <div className="w-full @min-[32rem]/settings-row:w-auto @min-[32rem]/settings-row:max-w-60">
            <Select
              value={usageBarsMeasure}
              onValueChange={(measure) => {
                if (measure === "remaining" || measure === "used") setUsageBarsMeasure(measure);
              }}
            >
              <SelectTrigger size="sm" className="w-full min-w-0" aria-label={gt`Usage bars`}>
                <SelectValue>{usageBarsMeasure === "used" ? gt`Used` : gt`Remaining`}</SelectValue>
              </SelectTrigger>
              <SelectPopup align="end" alignItemWithTrigger={false}>
                <SelectItem value="remaining">
                  <T>Remaining (default)</T>
                </SelectItem>
                <SelectItem value="used">
                  <T>Used</T>
                </SelectItem>
              </SelectPopup>
            </Select>
          </div>
        }
      />
    </>
  );
}
