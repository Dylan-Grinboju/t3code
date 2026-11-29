import { matchesKeybindingShortcut, parseKeybindingShortcut } from "@t3tools/shared/keybindings";
import { Schema } from "effect";
import { useEffect } from "react";

import { useLocalStorage } from "../../hooks/useLocalStorage";
import { useStableCallback } from "../../hooks/useStableCallback";
import { registerCommands } from "../../shortcuts/dispatcher";
import { useYosiThreadGroups, yosiThreadGroupActions } from "./yosiThreadGroups";

const SEND_TO_GROUP_KEY = "t3code:yosi-send-to-group";

export const DEFAULT_SEND_TO_GROUP_SHORTCUT = "mod+shift+r";

const SendToGroup = Schema.Struct({
  groupId: Schema.NullOr(Schema.String),
  shortcut: Schema.String,
});

const SEND_TO_GROUP_OFF: typeof SendToGroup.Type = {
  groupId: null,
  shortcut: DEFAULT_SEND_TO_GROUP_SHORTCUT,
};

export function useYosiSendToGroup() {
  return useLocalStorage(SEND_TO_GROUP_KEY, SEND_TO_GROUP_OFF, SendToGroup);
}

export function useYosiSendToGroupShortcut(groupsShown: boolean, threadKey: string | null) {
  const [{ groupId, shortcut }] = useYosiSendToGroup();
  const groups = useYosiThreadGroups();
  const targetId =
    groupsShown && threadKey !== null
      ? (groups.find((group) => group.id === groupId)?.id ?? null)
      : null;
  const parsed = targetId === null ? null : parseKeybindingShortcut(shortcut);
  const onKeyDown = useStableCallback((event: KeyboardEvent) => {
    if (targetId === null || threadKey === null || parsed === null) return false;
    if (!matchesKeybindingShortcut(event, parsed, navigator.platform)) return false;
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) yosiThreadGroupActions.toggle(threadKey, targetId);
    return true;
  });
  const listening = parsed !== null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers the window shortcut while a thread is open and a target group is set
  useEffect(() => {
    if (!listening) return;
    return registerCommands({}, { capture: true, onKeyDown });
  }, [listening, onKeyDown]);
}
