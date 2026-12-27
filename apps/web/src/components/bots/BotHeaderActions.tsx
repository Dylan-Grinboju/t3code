import { useGT } from "gt-react";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { ListTodoIcon, Settings2Icon } from "lucide-react";
import { usePanelTransitionDurationMs } from "../../panelAnimations";
import { useQuietThreadShell } from "../../state/entities";
import { Button } from "../ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { BotStatus } from "./BotIdentity";
import { BotSkillReload } from "./BotSkillReload";
import { BotSyncButton } from "./BotSyncButton";
import { BotWorkPanel } from "./BotWorkPanel";
import { botStatus, isVisibleBot } from "./botPresentation";
import { openBotSettings } from "./botSettingsState";

export function BotHeaderActions({ threadRef }: { threadRef: ScopedThreadRef }) {
  const gt = useGT();
  const shell = useQuietThreadShell(threadRef);
  const transitionDurationMs = usePanelTransitionDurationMs();
  if (!shell?.bot) return null;
  return (
    <div key={scopedThreadKey(threadRef)} className="flex shrink-0 items-center gap-1">
      <BotStatus status={botStatus(shell)} />
      {isVisibleBot(shell) && (
        <>
          <BotSkillReload threadRef={threadRef} shell={shell} />
          <BotSyncButton threadRef={threadRef} />
        </>
      )}
      <Popover>
        <PopoverTrigger
          render={
            <Button
              variant="ghost-muted"
              size="icon-sm"
              aria-label={gt`Bot work`}
              title={gt`Bot work`}
            />
          }
        >
          <ListTodoIcon aria-hidden />
        </PopoverTrigger>
        <PopoverPopup
          transitionDurationMs={transitionDurationMs}
          align="end"
          width="lg"
          padding="none"
          aria-label={gt`Bot work`}
        >
          <BotWorkPanel threadRef={threadRef} />
        </PopoverPopup>
      </Popover>
      <Button
        variant="ghost-muted"
        size="icon-sm"
        aria-label={gt`Bot settings`}
        title={gt`Bot settings`}
        onClick={() => openBotSettings(threadRef)}
      >
        <Settings2Icon aria-hidden />
      </Button>
    </div>
  );
}
