import "../../index.css";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { RegistryContext } from "@effect/atom-react";
import { DEFAULT_SERVER_SETTINGS } from "@t3tools/contracts/settings";
import { RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import * as Effect from "effect/Effect";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { act, render } from "../../../test/render";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { type ThreadPopout, useThreadPopoutStore } from "../../threadPopoutStore";
import { botSettingsThreadAtom, openBotSettings } from "./botSettingsState";
import { makeThreadFixture } from "../../test-fixtures";
import { useQuietThreadShell, useQuietThreadShells } from "../../state/entities";
import { readEnvironmentScope, useEnvironmentScope } from "../../state/session";
import { serverEnvironment } from "../../state/server";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { disarmFreshSession, readFreshSessionArm } from "../chat/freshSessionArms";
import { BotSettingsDialog, BotSettingsDialogHost } from "./BotSettingsDialog";
import { useState } from "react";

vi.mock("../../state/entities", { spy: true });
vi.mock("../../state/session", { spy: true });
vi.mock("../../state/use-orchestration-command", { spy: true });

it("opens bot settings in the working window and cancels if that window closes", async () => {
  const shell = makeThreadFixture();
  const ref = scopeThreadRef(shell.environmentId, shell.id);
  vi.mocked(useQuietThreadShell).mockReturnValue(shell);
  vi.mocked(useQuietThreadShells).mockReturnValue([]);
  vi.mocked(useEnvironmentScope).mockReturnValue(true);
  const frame = document.body.appendChild(document.createElement("iframe"));
  const popups = frame.contentDocument!.body.appendChild(
    frame.contentDocument!.createElement("div"),
  );
  const popout = {
    key: scopedThreadKey(ref),
    threadRef: ref,
    window: frame.contentWindow!,
    popups,
    name: "settings",
    chat: frame.contentDocument!.body,
    ChatView: () => <div />,
    stopMirroringStyles: () => {},
  } satisfies ThreadPopout;
  const reset = () => useThreadPopoutStore.setState({ popouts: [], workingKey: null });
  using _cleanup = {
    [Symbol.dispose]: () => {
      reset();
      appAtomRegistry.set(botSettingsThreadAtom, null);
      frame.remove();
    },
  };
  useThreadPopoutStore.setState({ popouts: [popout], workingKey: popout.key });
  openBotSettings(ref);
  await using _screen = await render(
    <RegistryContext.Provider value={appAtomRegistry}>
      <BotSettingsDialogHost />
    </RegistryContext.Provider>,
  );
  expect(popups.querySelector('[role="dialog"]')).not.toBeNull();
  await act(() => useThreadPopoutStore.setState({ workingKey: null }));
  expect(popups.querySelector('[role="dialog"]')).not.toBeNull();
  await act(reset);
  expect(appAtomRegistry.get(botSettingsThreadAtom)).toBeNull();
  expect(document.querySelector('[role="dialog"]')).toBeNull();
});

it("keeps settings when disabling is canceled and removes them only after confirmation", async () => {
  const shell = makeThreadFixture({
    bot: {
      objective: "Review work",
      skillPath: "~/review/SKILL.md",
      statePath: "~/review.sqlite",
      freshAfterTurns: 12,
    },
  });
  const ref = scopeThreadRef(shell.environmentId, shell.id);
  const update = vi.fn().mockResolvedValue(AsyncResult.success(undefined));
  vi.mocked(useQuietThreadShell).mockReturnValue(shell);
  vi.mocked(useEnvironmentScope).mockReturnValue(true);
  vi.mocked(useOrchestrationCommand).mockReturnValue(update);
  function Settings() {
    const [open, setOpen] = useState(true);
    return open ? <BotSettingsDialog threadRef={ref} onClose={() => setOpen(false)} /> : null;
  }
  await using _screen = await render(<Settings />);
  const dialog = page.getByRole("dialog", { name: "Bot settings" });
  await userEvent.click(dialog.getByRole("button", { name: "Activity", exact: true }));
  await expect.element(dialog.getByRole("button", { name: "History", exact: true })).toBeDisabled();
  await userEvent.click(dialog.getByRole("button", { name: "Quiet", exact: true }));
  await userEvent.click(dialog.getByRole("button", { name: "History", exact: true }));
  await expect
    .element(dialog.getByRole("button", { name: "History", exact: true }))
    .toHaveAttribute("aria-pressed", "true");
  await userEvent.fill(
    dialog.getByRole("textbox", { name: "Standing objective" }),
    "Keep my edits",
  );
  await userEvent.click(dialog.getByRole("button", { name: "Disable bot", exact: true }));
  const warning = page.getByRole("alertdialog", { name: "Disable bot?" });
  await expect.element(warning).toBeVisible();
  expect(update).not.toHaveBeenCalled();
  await userEvent.click(warning.getByRole("button", { name: "Cancel" }));
  await expect.element(warning).not.toBeInTheDocument();
  await expect
    .element(dialog.getByRole("textbox", { name: "Standing objective" }))
    .toHaveValue("Keep my edits");
  expect(update).not.toHaveBeenCalled();
  await userEvent.click(dialog.getByRole("button", { name: "Disable bot", exact: true }));
  await userEvent.click(warning.getByRole("button", { name: "Disable bot", exact: true }));
  await expect.element(dialog).not.toBeInTheDocument();
  expect(update).toHaveBeenCalledExactlyOnceWith({
    environmentId: ref.environmentId,
    input: { threadId: ref.threadId, bot: null },
  });
});

it("suggests a separate state path and lets two bots intentionally share one", async () => {
  const shell = makeThreadFixture({ id: ThreadId.make("releases"), bot: null });
  const existing = makeThreadFixture({
    id: ThreadId.make("reviews"),
    title: "Review desk",
    bot: {
      skillPath: "~/review.md",
      statePath: "~/review.sqlite",
      objective: "Review",
      freshAfterTurns: 12,
    },
  });
  vi.mocked(useQuietThreadShell).mockReturnValue(shell);
  vi.mocked(useQuietThreadShells).mockReturnValue([existing, shell]);
  vi.mocked(useEnvironmentScope).mockReturnValue(true);
  await using screen = await render(
    <BotSettingsDialog
      threadRef={scopeThreadRef(shell.environmentId, shell.id)}
      onClose={() => {}}
    />,
  );
  const path = screen.getByRole("textbox", { name: "Durable work state path" });
  await expect.element(path).toHaveValue("~/.local/share/t3/bots/bot-releases/work.sqlite");
  await userEvent.fill(path, "~/review.sqlite");
  await expect.element(screen.getByText(/Also used by Review desk/)).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "Save bot" })).toBeEnabled();
  const relative = makeThreadFixture({
    id: ThreadId.make("relative"),
    title: "Work bot",
    bot: {
      skillPath: "./SKILL.md",
      statePath: "./work.sqlite",
      objective: "Work",
      freshAfterTurns: 0,
    },
  });
  vi.mocked(useQuietThreadShells).mockReturnValue([relative, shell]);
  await userEvent.fill(path, "work.sqlite");
  await expect.element(screen.getByText(/Also used by Work bot/)).toBeVisible();
});

it("edits and resets a bot's icon color without changing its standing settings", async () => {
  const bot = {
    objective: "Review work",
    skillPath: "~/review/SKILL.md",
    statePath: "~/review.sqlite",
    freshAfterTurns: 12,
    iconColor: "green" as const,
  };
  const shell = makeThreadFixture({ bot });
  const ref = scopeThreadRef(shell.environmentId, shell.id);
  const update = vi.fn().mockResolvedValue(AsyncResult.success(undefined));
  const onClose = vi.fn();
  vi.mocked(useQuietThreadShell).mockReturnValue(shell);
  vi.mocked(useEnvironmentScope).mockReturnValue(true);
  vi.mocked(useOrchestrationCommand).mockReturnValue(update);
  await using screen = await render(<BotSettingsDialog threadRef={ref} onClose={onClose} />);
  const colors = page.getByRole("group", { name: "Bot icon color" });
  await expect
    .element(colors.getByRole("button", { name: "Green", exact: true }))
    .toHaveAttribute("aria-pressed", "true");
  await userEvent.click(colors.getByRole("button", { name: "Purple", exact: true }));
  await userEvent.click(page.getByRole("button", { name: "rocket", exact: true }));
  const updated = { ...bot, skillPath: "~/recent/SKILL.md" };
  vi.mocked(useQuietThreadShell).mockReturnValue({ ...shell, bot: updated });
  await screen.rerender(<BotSettingsDialog threadRef={{ ...ref }} onClose={onClose} />);
  await expect
    .element(page.getByRole("combobox", { name: "Skill" }))
    .toHaveValue(updated.skillPath);
  await userEvent.click(page.getByRole("button", { name: "Save bot", exact: true }));
  await vi.waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(update).toHaveBeenLastCalledWith({
    environmentId: ref.environmentId,
    input: { threadId: ref.threadId, bot: { ...updated, iconColor: "purple", glyph: "rocket" } },
  });
  await screen.rerender(<BotSettingsDialog key="reset" threadRef={ref} onClose={onClose} />);
  await userEvent.click(page.getByRole("button", { name: "Default", exact: true }));
  await userEvent.click(page.getByRole("button", { name: "Save bot", exact: true }));
  await vi.waitFor(() => expect(onClose).toHaveBeenCalledTimes(2));
  const { iconColor: _iconColor, ...defaultBot } = updated;
  expect(update).toHaveBeenLastCalledWith({
    environmentId: ref.environmentId,
    input: { threadId: ref.threadId, bot: defaultBot },
  });
});

it("retries a sync command edit after the bot settings were saved", async () => {
  const bot = {
    objective: "Review work",
    skillPath: "~/review/SKILL.md",
    statePath: "~/review.sqlite",
    freshAfterTurns: 12,
  };
  const shell = makeThreadFixture({
    bot,
    latestRun: {
      runId: RunId.make("completed-run"),
      status: "completed",
      requestedAt: null,
      startedAt: null,
      completedAt: null,
      assistantMessageId: null,
    },
  });
  const ref = scopeThreadRef(shell.environmentId, shell.id);
  const key = scopedThreadKey(ref);
  using _arm = { [Symbol.dispose]: () => disarmFreshSession(key) };
  const config = Atom.make<import("@t3tools/contracts/server").ServerConfig | null>(null);
  using _config = vi.spyOn(serverEnvironment, "configValueAtom").mockReturnValue(config);
  const registry = AtomRegistry.make({
    initialValues: [
      [
        config,
        {
          environment: { capabilities: { botSync: true, freshContext: true } },
          settings: {
            ...DEFAULT_SERVER_SETTINGS,
            botSyncCommands: { [shell.id]: "sync previous" },
          },
        },
        { skipInitialRun: true },
      ],
    ],
  });
  registry.mount(config);
  using _registry = { [Symbol.dispose]: () => registry.dispose() };
  const update = vi.fn().mockResolvedValue(AsyncResult.success(undefined));
  const onClose = vi.fn();
  vi.mocked(useQuietThreadShell).mockReturnValue(shell);
  vi.mocked(useEnvironmentScope).mockReturnValue(true);
  vi.mocked(readEnvironmentScope).mockReturnValue(true);
  vi.mocked(useOrchestrationCommand).mockReturnValue(update);
  await using _screen = await render(
    <RegistryContext value={registry}>
      <BotSettingsDialog threadRef={ref} onClose={onClose} />
    </RegistryContext>,
  );
  using saveSettings = vi
    .spyOn(serverEnvironment.updateSettings, "run")
    .mockReturnValueOnce(Effect.die(new Error("Disconnected")))
    .mockReturnValueOnce(Effect.succeed(DEFAULT_SERVER_SETTINGS));
  const dialog = page.getByRole("dialog", { name: "Bot settings" });
  const command = dialog.getByRole("textbox", { name: "Background sync command" });
  await expect.element(command).toHaveValue("sync previous");
  await expect.element(dialog.getByRole("button", { name: "Reload skill" })).toBeVisible();
  await userEvent.fill(
    dialog.getByRole("textbox", { name: "Standing objective" }),
    "Review all work",
  );
  await userEvent.fill(command, "");
  const save = dialog.getByRole("button", { name: "Save bot" });
  await userEvent.click(dialog.getByRole("button", { name: "Save and reload on next message" }));
  expect(update).toHaveBeenCalledWith({
    environmentId: ref.environmentId,
    input: { threadId: ref.threadId, bot: { ...bot, objective: "Review all work" } },
  });
  await expect
    .element(dialog.getByRole("alert"))
    .toHaveTextContent(
      "Bot settings saved. Could not save the sync command. Click Save bot to retry.",
    );
  expect(onClose).not.toHaveBeenCalled();
  expect(readFreshSessionArm(key)).toBeDefined();
  await userEvent.click(save);
  await vi.waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(saveSettings).toHaveBeenLastCalledWith(registry, {
    environmentId: ref.environmentId,
    input: { patch: { botSyncCommands: { [shell.id]: null } } },
  });
});
