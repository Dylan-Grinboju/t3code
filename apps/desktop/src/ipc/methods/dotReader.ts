import { DesktopDotSnapshotSchema } from "@t3tools/contracts/ipc";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import { webContents } from "electron";
import { DesktopCustomFrontend } from "../../app/DesktopCustomFrontend.ts";
import * as DesktopEnvironment from "../../app/DesktopEnvironment.ts";
import * as DesktopIpc from "../DesktopIpc.ts";
import { DOT_AVAILABLE, DOT_READER, DOT_SNAPSHOT } from "../channels.ts";

const decode = Schema.decodeUnknownEffect(Schema.fromJsonString(DesktopDotSnapshotSchema));

export const installDotReader = Effect.fn("desktop.installDotReader")(function* () {
  const ipc = yield* DesktopIpc.DesktopIpc;
  const environment = yield* DesktopEnvironment.DesktopEnvironment;
  const frontend = yield* DesktopCustomFrontend;
  const helper = (yield* HostProcess.Environment).T3_DOT_HELPER;
  const enabled = !environment.isPackaged && !!helper && environment.path.isAbsolute(helper);
  yield* ipc.handleSync({
    channel: DOT_AVAILABLE,
    trace: false,
    handler: () => Effect.succeed(enabled && !frontend.current()),
  });
  if (!enabled || !helper) return;
  const switches = yield* Semaphore.make(1);
  const scope = yield* Effect.scope;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  let active: { id: string; fiber: Fiber.Fiber<void> } | undefined;
  yield* ipc.handle(
    DesktopIpc.makeIpcMethod({
      channel: DOT_READER,
      payload: Schema.Struct({ id: Schema.String, open: Schema.Boolean }),
      result: Schema.Void,
      handler: Effect.fn("desktop.dotReader")(function* ({ id, open }, event) {
        if (!event || frontend.current()) return;
        const sender = webContents.fromId(event.sender.id);
        if (!sender || sender.mainFrame !== event.senderFrame) return;
        if (!open && active?.id !== id) return;
        if (active) yield* Fiber.interrupt(active.fiber);
        active = undefined;
        if (!open || sender.isDestroyed() || sender.mainFrame !== event.senderFrame) return;
        const frame = sender.mainFrame;
        const read = Effect.gen(function* () {
          const child = yield* spawner.spawn(
            ChildProcess.make(helper, [], {
              cwd: environment.homeDirectory,
              stdin: "ignore",
              stdout: "pipe",
              stderr: "ignore",
              extendEnv: true,
            }),
          );
          yield* child.stdout.pipe(
            Stream.decodeText(),
            Stream.splitLines,
            Stream.mapEffect((line) => decode(line)),
            Stream.runForEach((snapshot) =>
              Effect.sync(() => {
                if (!frame.detached) frame.send(DOT_SNAPSHOT, id, snapshot);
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
        active = { id, fiber };
        const stop = () => fiber.interruptUnsafe();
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
