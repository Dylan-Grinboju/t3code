import {
  DesktopDotEventSchema,
  DesktopDotCommandSchema,
  type DesktopDotCommand,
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
import * as DesktopIpc from "../DesktopIpc.ts";
import { DOT_AVAILABLE, DOT_COMMAND, DOT_READER, DOT_SNAPSHOT } from "../channels.ts";

const decode = Schema.decodeUnknownEffect(Schema.fromJsonString(DesktopDotEventSchema));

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
  let active:
    | {
        id: string;
        frame: Electron.WebFrameMain;
        fiber: Fiber.Fiber<void>;
        write: (command: DesktopDotCommand) => Effect.Effect<boolean>;
      }
    | undefined;
  yield* ipc.handle(
    DesktopIpc.makeIpcMethod({
      channel: DOT_COMMAND,
      payload: Schema.Struct({ id: Schema.String, command: DesktopDotCommandSchema }),
      result: Schema.Boolean,
      handler: Effect.fn("desktop.dotCommand")(function* ({ id, command }, event) {
        if (!active || active.id !== id || !event || frontend.current()) return false;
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
      payload: Schema.Struct({ id: Schema.String, open: Schema.Boolean }),
      result: Schema.Void,
      handler: Effect.fn("desktop.dotReader")(function* ({ id, open }, event) {
        if (!event || frontend.current()) return;
        const sender = event.sender as Electron.WebContents;
        if (sender.isDestroyed() || sender.mainFrame !== event.senderFrame) return;
        if (!open && (active?.id !== id || active.frame !== event.senderFrame)) return;
        if (active) yield* Fiber.interrupt(active.fiber);
        active = undefined;
        if (!open || sender.isDestroyed() || sender.mainFrame !== event.senderFrame) return;
        const frame = sender.mainFrame;
        let input: ChildProcessSpawner.ChildProcessHandle["stdin"] | undefined;
        const pending = new Set<DesktopDotCommand["type"]>();
        const write = (command: DesktopDotCommand) => {
          if (!input || pending.has(command.type)) return Effect.succeed(false);
          pending.add(command.type);
          return Stream.run(
            Stream.encodeText(Stream.make(JSON.stringify(command) + "\n")),
            input,
          ).pipe(
            Effect.match({
              onSuccess: () => true,
              onFailure: () => {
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
                if (event.type === "snapshot") input = child.stdin;
                else pending.delete(event.type === "sent" ? "send" : "older");
                if (!frame.detached && !frontend.current()) frame.send(DOT_SNAPSHOT, id, event);
              }),
            ),
          );
        });
        const fiber = yield* read.pipe(
          Effect.scoped,
          Effect.ignoreCause(),
          Effect.ensuring(
            Effect.sync(() => {
              if (!frame.detached) frame.send(DOT_SNAPSHOT, id, null);
            }),
          ),
          Effect.forkIn(scope),
        );
        active = { id, frame, fiber, write };
        const stop = () => {
          input = undefined;
          fiber.interruptUnsafe();
        };
        sender.once("destroyed", stop);
        sender.once("render-process-gone", stop);
        const navigating = (details: Electron.WebContentsDidStartNavigationEventParams) => {
          if (details.isMainFrame && !details.isSameDocument) stop();
        };
        sender.on("did-start-navigation", navigating);
        fiber.addObserver(() => {
          sender.off("destroyed", stop);
          sender.off("render-process-gone", stop);
          sender.off("did-start-navigation", navigating);
          if (active?.fiber === fiber) active = undefined;
        });
      }, switches.withPermits(1)),
    }),
  );
});
