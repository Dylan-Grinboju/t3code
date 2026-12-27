import { useGT } from "gt-react";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { ListTodoIcon, Settings2Icon } from "lucide-react";
import { useState } from "react";
import { observeResize } from "../../lib/observeResize";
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
  const [layout, setLayout] = useState<"full" | "icons" | "menu">("full");
  const attach = (element: HTMLDivElement | null) => {
    // A thread tab portals these buttons into a slot that sizes itself to the buttons.
    const header = element?.closest("[data-side-chat-pane]") ?? element?.parentElement;
    if (!header) return;
    return observeResize(header, ([entry]) => {
      if (!entry) return;
      const width = entry.contentRect.width;
      setLayout(width < 204 ? "menu" : width < 660 ? "icons" : "full");
    });
  };
  if (!shell?.bot) return null;
  const actions = (
    <>
      <BotStatus status={botStatus(shell)} compact={layout === "icons"} />
      {isVisibleBot(shell) && (
        <>
          <BotSkillReload threadRef={threadRef} shell={shell} compact={layout === "icons"} />
          <BotSyncButton threadRef={threadRef} compact={layout === "icons"} />
        </>
      )}
    </>
  );
  return (
    <div
      key={scopedThreadKey(threadRef)}
      ref={attach}
      className="flex shrink-0 items-center gap-0.5"
    >
      {layout !== "menu" && actions}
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
          {layout === "menu" && (
            <div className="flex flex-wrap items-center gap-2 border-b p-3">{actions}</div>
          )}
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
