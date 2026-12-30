import {
  DesktopDotEventSchema,
  DesktopDotCommandSchema,
  type DesktopDotCommand,
  type DesktopDotSnapshot,
} from "@t3tools/contracts/ipc";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { isExecutableFileWithNode } from "@t3tools/shared/shell";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import { DesktopCustomFrontend } from "../../app/DesktopCustomFrontend.ts";
import * as DesktopEnvironment from "../../app/DesktopEnvironment.ts";
import * as ElectronPowerMonitor from "../../electron/ElectronPowerMonitor.ts";
import * as DesktopIpc from "../DesktopIpc.ts";
import { DOT_AVAILABLE, DOT_COMMAND, DOT_READER, DOT_SNAPSHOT, DOT_UNREAD } from "../channels.ts";

const decode = Schema.decodeUnknownEffect(
  Schema.fromJsonString(
    Schema.Union([
      DesktopDotEventSchema,
      Schema.Struct({ type: Schema.Literal("resumed"), id: Schema.String }),
    ]),
  ),
);

type HelperCommand = DesktopDotCommand | { type: "resume"; id: string } | { type: "wake" };

type MessagePosition = { id: string; time: string };

function hasNewReply(
  messages: DesktopDotSnapshot["messages"],
  previous: MessagePosition | undefined,
) {
  const index = messages.findLastIndex((message) => !message.mine);
  const reply = messages[index];
  if (!reply || reply.id === previous?.id) return false;
  if (!previous || Date.parse(reply.time) > Date.parse(previous.time)) return true;
  const previousIndex = messages.findLastIndex((message) => message.id === previous.id);
  return previousIndex >= 0 && index > previousIndex;
}

interface DotView {
  id: string | undefined;
  verified: boolean;
  initialized: boolean;
}

const resolveDotHelper = Effect.fn("desktop.resolveDotHelper")(function* () {
  const environment = yield* DesktopEnvironment.DesktopEnvironment;
  if (!environment.isPackaged) {
    const path = (yield* HostProcess.Environment).T3_DOT_HELPER;
    return path && environment.path.isAbsolute(path) ? path : undefined;
  }
  if (environment.platform !== "darwin" || environment.processArch !== "arm64") return;
  const path = environment.path.join(environment.resourcesPath, "bin", "t3-dot");
  if (yield* Effect.promise(() => isExecutableFileWithNode(path))) return path;
});

export const installDotReader = Effect.fn("desktop.installDotReader")(function* () {
  const ipc = yield* DesktopIpc.DesktopIpc;
  const environment = yield* DesktopEnvironment.DesktopEnvironment;
  const frontend = yield* DesktopCustomFrontend;
  const helper = yield* resolveDotHelper();
  yield* ipc.handleSync({
    channel: DOT_AVAILABLE,
    trace: false,
    handler: () => Effect.succeed(!!helper && !frontend.current()),
  });
  if (!helper) return;
  const switches = yield* Semaphore.make(1);
  const scope = yield* Effect.scope;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const enabled = new WeakSet<Electron.WebFrameMain>();
  let active:
    | {
        view: DotView;
        frame: Electron.WebFrameMain;
        fiber: Fiber.Fiber<void>;
        write: (command: HelperCommand) => Effect.Effect<boolean>;
      }
    | undefined;
  const powerMonitor = yield* ElectronPowerMonitor.ElectronPowerMonitor;
  const runFork = Effect.runForkWith(yield* Effect.context<never>());
  yield* powerMonitor.onSimpleEvent("resume", () => {
    if (active) runFork(switches.withPermits(1)(active.write({ type: "wake" })));
  });
  yield* ipc.handle(
    DesktopIpc.makeIpcMethod({
      channel: DOT_COMMAND,
      payload: Schema.Struct({ id: Schema.String, command: DesktopDotCommandSchema }),
      result: Schema.Boolean,
      handler: Effect.fn("desktop.dotCommand")(function* ({ id, command }, event) {
        if (
          !active ||
          active.view.id !== id ||
          !active.view.verified ||
          !event ||
          frontend.current()
        )
          return false;
        if (
          active.frame !== event.senderFrame ||
          active.frame.detached ||
          (event.sender as Electron.WebContents).mainFrame !== active.frame
        )
          return false;
        return yield* active.write(command);
      }, switches.withPermits(1)),
    }),
  );
  yield* ipc.handle(
    DesktopIpc.makeIpcMethod({
      channel: DOT_READER,
      payload: Schema.Struct({ id: Schema.NullOr(Schema.String), open: Schema.Boolean }),
      result: Schema.Void,
      handler: Effect.fn("desktop.dotReader")(function* ({ id, open }, event) {
        if (!event || frontend.current()) return;
        const sender = event.sender as Electron.WebContents;
        if (sender.isDestroyed() || sender.mainFrame !== event.senderFrame) return;
        const current = active;
        if (id === null) {
          if (!open) {
            enabled.delete(sender.mainFrame);
            if (current?.frame === sender.mainFrame) yield* Fiber.interrupt(current.fiber);
            return;
          }
          enabled.add(sender.mainFrame);
        } else if (!enabled.has(sender.mainFrame)) {
          if (open) sender.mainFrame.send(DOT_SNAPSHOT, id, null);
          return;
        }
        if (!open) {
          if (!current || current.view.id !== id || current.frame !== event.senderFrame) return;
          current.view.id = undefined;
          current.view.verified = false;
          return;
        }
        if (current && current.frame === event.senderFrame) {
          if (id === null) return;
          current.view.id = id;
          if (!current.view.initialized) {
            current.view.verified = true;
            return;
          }
          current.view.verified = false;
          if (yield* current.write({ type: "resume", id })) return;
          current.view.id = undefined;
        }
        if (current) yield* Fiber.interrupt(current.fiber);
        active = undefined;
        if (sender.isDestroyed() || sender.mainFrame !== event.senderFrame) return;
        const frame = sender.mainFrame;
        const view: DotView = { id: id ?? undefined, verified: id !== null, initialized: false };
        let unread = false;
        let latest: MessagePosition | undefined;
        const setUnread = (value: boolean) => {
          if (unread === value || frame.detached || frontend.current()) return;
          unread = value;
          frame.send(DOT_UNREAD, value);
        };
        const onFocus = () => {
          if (view.verified && view.id !== undefined) setUnread(false);
        };
        let input: ChildProcessSpawner.ChildProcessHandle["stdin"] | undefined;
        const pending = new Set<DesktopDotCommand["type"]>();
        const write = (command: HelperCommand) => {
          if (!input) return Effect.succeed(false);
          if (command.type === "send" || command.type === "older") {
            if (pending.has(command.type)) return Effect.succeed(false);
            pending.add(command.type);
          }
          return Stream.run(
            Stream.encodeText(Stream.make(JSON.stringify(command) + "\n")),
            input,
          ).pipe(
            Effect.match({
              onSuccess: () => true,
              onFailure: () => {
                if (command.type === "send" || command.type === "older")
                  pending.delete(command.type);
                return false;
              },
            }),
          );
        };
        const read = Effect.gen(function* () {
          const child = yield* spawner.spawn(
            ChildProcess.make(helper, [], {
              cwd: environment.homeDirectory,
              stdin: { stream: "pipe", endOnDone: false },
              stdout: "pipe",
              stderr: "ignore",
              extendEnv: true,
            }),
          );
          yield* child.stdout.pipe(
            Stream.decodeText(),
            Stream.splitLines,
            Stream.mapEffect((line) => decode(line)),
            Stream.runForEach((event) =>
              Effect.sync(() => {
                if (event.type === "resumed") {
                  if (view.id === event.id) view.verified = true;
                  return;
                }
                if (event.type === "snapshot") {
                  input = child.stdin;
                  const last = event.messages.at(-1);
                  if (view.verified && view.id !== undefined && sender.isFocused()) {
                    setUnread(false);
                  } else if (
                    view.initialized &&
                    !unread &&
                    last?.id !== latest?.id &&
                    hasNewReply(event.messages, latest)
                  ) {
                    setUnread(true);
                  }
                  latest = last && { id: last.id, time: last.time };
                  view.initialized = true;
                } else pending.delete(event.type === "sent" ? "send" : "older");
                if (
                  view.id !== undefined &&
                  view.verified &&
                  !frame.detached &&
                  !frontend.current()
                ) {
                  frame.send(DOT_SNAPSHOT, view.id, event);
                }
              }),
            ),
          );
        });
        const fiber = yield* read.pipe(
          Effect.scoped,
          Effect.ignoreCause(),
          Effect.ensuring(
            Effect.sync(() => {
              input = undefined;
              setUnread(false);
              if (view.id !== undefined && !frame.detached) frame.send(DOT_SNAPSHOT, view.id, null);
            }),
          ),
          Effect.forkIn(scope),
        );
        active = { view, frame, fiber, write };
        const stop = () => {
          input = undefined;
          fiber.interruptUnsafe();
        };
        sender.once("destroyed", stop);
        sender.once("render-process-gone", stop);
        const navigating = (details: Electron.WebContentsDidStartNavigationEventParams) => {
          if (details.isMainFrame && !details.isSameDocument) stop();
        };
        sender.on("focus", onFocus);
        sender.on("did-start-navigation", navigating);
        fiber.addObserver(() => {
          sender.off("focus", onFocus);
          sender.off("destroyed", stop);
          sender.off("render-process-gone", stop);
          sender.off("did-start-navigation", navigating);
          if (active?.fiber === fiber) active = undefined;
        });
      }, switches.withPermits(1)),
    }),
  );
});
