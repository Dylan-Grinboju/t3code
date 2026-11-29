import { parseKeybindingShortcut } from "@t3tools/shared/keybindings";
import { T, useGT } from "gt-react";
import { useState, type KeyboardEvent } from "react";

import { formatShortcutLabel } from "../../keybindings";
import { useYosiFeatures } from "../../lib/yosiFeatures";
import { DEFAULT_SEND_TO_GROUP_SHORTCUT, useYosiSendToGroup } from "../sidebar/yosiSendToGroup";
import { useYosiThreadGroups } from "../sidebar/yosiThreadGroups";
import { Button } from "../ui/button";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { keybindingFromKeyboardEvent } from "./KeybindingsSettings.logic";
import { SettingResetButton, SettingsRow, SettingsUnavailableGroup } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";

const OFF = "__off__";

export function YosiSendToGroupSetting() {
  const gt = useGT();
  const setting = useSearchableSetting();
  const [yosiFeatures] = useYosiFeatures();
  const groups = useYosiThreadGroups();
  const [{ groupId, shortcut }, setSendToGroup] = useYosiSendToGroup();
  const [recording, setRecording] = useState(false);
  const group = groups.find((candidate) => candidate.id === groupId);
  const parsed = parseKeybindingShortcut(shortcut);
  const shortcutLabel = parsed ? formatShortcutLabel(parsed) : shortcut;
  const unavailable = !yosiFeatures || groups.length === 0;

  const record = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (!recording || event.key === "Tab" || event.repeat) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Escape") {
      setRecording(false);
      return;
    }
    if (!event.metaKey && !event.ctrlKey && !event.altKey) return;
    const next = keybindingFromKeyboardEvent(event, navigator.platform);
    if (!next || !parseKeybindingShortcut(next)) return;
    setRecording(false);
    setSendToGroup({ groupId, shortcut: next });
  };

  return (
    <SettingsUnavailableGroup
      message={
        unavailable ? gt("Needs Yosi features on and at least one thread group.") : undefined
      }
    >
      <SettingsRow
        {...setting("yosi-send-to-group")}
        description={gt(
          "Pick a group, then press the shortcut in an open thread to move it into that group, and again to take it out. Off by default, as upstream. While on, the shortcut does this instead of anything else on the same keys, such as Force Reload.",
        )}
        resetAction={
          group !== undefined || shortcut !== DEFAULT_SEND_TO_GROUP_SHORTCUT ? (
            <SettingResetButton
              ariaLabel={gt("Reset send thread to group to default")}
              onClick={() =>
                setSendToGroup({ groupId: null, shortcut: DEFAULT_SEND_TO_GROUP_SHORTCUT })
              }
            />
          ) : null
        }
        control={
          <div className="flex w-full items-center gap-2 sm:w-64">
            <Select
              value={group?.id ?? OFF}
              disabled={unavailable}
              onValueChange={(value) =>
                setSendToGroup({ groupId: value === OFF ? null : value, shortcut })
              }
            >
              <SelectTrigger
                size="sm"
                className="w-full min-w-0"
                aria-label={gt("Send thread to group")}
              >
                <SelectValue>{group?.name ?? gt("Off")}</SelectValue>
              </SelectTrigger>
              <SelectPopup align="end" alignItemWithTrigger={false}>
                <SelectItem value={OFF}>
                  <T>Off (default)</T>
                </SelectItem>
                {groups.map((candidate) => (
                  <SelectItem key={candidate.id} value={candidate.id}>
                    {candidate.name}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
            <Button
              type="button"
              size="sm"
              variant={recording ? "secondary" : "outline"}
              className="shrink-0"
              disabled={unavailable}
              aria-pressed={recording}
              aria-label={gt("Change send thread to group shortcut, currently {shortcut}", {
                shortcut: shortcutLabel,
              })}
              data-keybinding-capture=""
              onClick={() => setRecording(true)}
              onBlur={() => setRecording(false)}
              onKeyDown={record}
            >
              {recording ? gt("Press shortcut") : shortcutLabel}
            </Button>
          </div>
        }
      />
    </SettingsUnavailableGroup>
  );
}
