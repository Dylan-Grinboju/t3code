import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Queue from "effect/Queue";
import * as Sink from "effect/Sink";
import * as Stream from "effect/Stream";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import { vi } from "vite-plus/test";
import { DesktopCustomFrontend } from "../../app/DesktopCustomFrontend.ts";
import * as DesktopEnvironment from "../../app/DesktopEnvironment.ts";
import * as DesktopConfig from "../../app/DesktopConfig.ts";
import * as DesktopIpc from "../DesktopIpc.ts";
import { DOT_AVAILABLE, DOT_COMMAND, DOT_READER, DOT_SNAPSHOT } from "../channels.ts";
import { installDotReader } from "./dotReader.ts";

const setup = Effect.fn("test.dotReader")(function* ({
  override,
  resourcesPath,
  platform = "darwin",
}: { override?: string; resourcesPath?: string; platform?: NodeJS.Platform } = {}) {
  const handlers = new Map<string, DesktopIpc.DesktopIpcHandleListener>();
  const sync = new Map<string, DesktopIpc.DesktopIpcSyncListener>();
  const commands: string[] = [];
  const events = yield* Queue.unbounded<unknown[]>();
  const output = yield* Queue.unbounded<string>();
  const writes: string[] = [];
  const frontend = vi.fn<typeof DesktopCustomFrontend.Service.current>(() => undefined);
  const frame = { detached: false, send: (...args: unknown[]) => Queue.offerUnsafe(events, args) };
  const sender = {
    id: 1,
    mainFrame: frame,
    isDestroyed: () => false,
    on: vi.fn(),
    once: vi.fn(),
    off: vi.fn(),
  };
  const spawner = ChildProcessSpawner.make((command) => {
    if (command._tag === "StandardCommand") commands.push(command.command);
    return Effect.succeed(
      ChildProcessSpawner.makeHandle({
        pid: ChildProcessSpawner.ProcessId(1),
        stdout: Stream.encodeText(Stream.fromQueue(output)),
        stdin: Sink.forEach((bytes: Uint8Array) =>
          Effect.sync(() => writes.push(new TextDecoder().decode(bytes))),
        ),
        stderr: Stream.empty,
        all: Stream.empty,
        exitCode: Effect.never,
        exitStatus: Effect.never,
        isRunning: Effect.succeed(true),
        kill: () => Effect.void,
        unref: Effect.succeed(Effect.void),
        getInputFd: () => Sink.drain,
        getOutputFd: () => Stream.empty,
      }),
    );
  });
  yield* installDotReader().pipe(
    Effect.provideService(HostProcess.Environment, override ? { T3_DOT_HELPER: override } : {}),
    Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
    Effect.provide([
      DesktopEnvironment.layer({
        dirname: "/repo/apps/desktop/dist-electron",
        homeDirectory: "/home",
        platform,
        processArch: "arm64",
        appVersion: "0.1.0",
        appPath: "/repo/apps/desktop",
        isPackaged: resourcesPath !== undefined,
        resourcesPath: resourcesPath ?? "/resources",
        runningUnderArm64Translation: false,
      }).pipe(Layer.provide([Path.layer, DesktopConfig.layerTest({})])),
      Layer.succeed(DesktopCustomFrontend, {
        current: frontend,
        start: Effect.void,
        choose: () => Effect.undefined,
        restore: Effect.void,
        onChange: () => Effect.void,
      }),
      DesktopIpc.layerTest({
        handle: (channel, listener) => handlers.set(channel, listener),
        removeHandler: (channel) => handlers.delete(channel),
        on: (channel, listener) => sync.set(channel, listener),
        removeAllListeners: vi.fn(),
      }),
    ]),
  );
  const call = (channel: string, payload: unknown) =>
    Effect.promise(() =>
      Promise.resolve(handlers.get(channel)!({ sender, senderFrame: sender.mainFrame }, payload)),
    );
  const receive = Effect.fn("test.dotReader.receive")(function* (id: string, event: unknown) {
    yield* Queue.offer(output, JSON.stringify(event) + "\n");
    assert.deepEqual(yield* Queue.take(events), [DOT_SNAPSHOT, id, event]);
  });
  const available = () => {
    const event: DesktopIpc.DesktopIpcSyncEvent = { sender, returnValue: undefined };
    sync.get(DOT_AVAILABLE)!(event);
    return event.returnValue;
  };
  return { handlers, sender, frontend, call, receive, writes, events, available, commands };
});

it.effect("keeps the Dot command channel unavailable without the local helper", () =>
  Effect.gen(function* () {
    const { handlers } = yield* setup();
    assert.isFalse(handlers.has(DOT_COMMAND));
    assert.isFalse(handlers.has(DOT_READER));
  }),
);

it.effect("packaged Macs only expose the bundled Dot executable to the built-in frontend", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const resourcesPath = yield* fs.makeTempDirectoryScoped({ prefix: "Dot Resources " });
    const helper = `${resourcesPath}/bin/t3-dot`;
    const options = { resourcesPath, override: "/untrusted" };
    const missing = yield* setup(options);
    assert.isFalse(missing.available());
    assert.isFalse(missing.handlers.has(DOT_READER));
    yield* fs.makeDirectory(`${resourcesPath}/bin`);
    yield* fs.writeFileString(helper, "", { mode: 0o755 });
    assert.isFalse((yield* setup({ ...options, platform: "linux" })).available());
    const app = yield* setup(options);
    assert.isTrue(app.available());
    app.frontend.mockReturnValueOnce({ assetDirectory: "/custom" });
    assert.isFalse(app.available());
    yield* app.call(DOT_READER, { id: "chat", open: true });
    yield* app.receive("chat", {
      type: "snapshot",
      name: "Dot",
      connected: true,
      hasOlder: false,
      messages: [],
    });
    assert.deepEqual(app.commands, [helper]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect("only the active Dot session in the original desktop frame can send messages", () =>
  Effect.gen(function* () {
    const { sender, frontend, call, receive, writes, events } = yield* setup({ override: "/dot" });
    const snapshot = {
      type: "snapshot",
      name: "Dot",
      connected: true,
      hasOlder: true,
      messages: [],
    };
    const command = { type: "send", text: "one\ntwo" };
    yield* call(DOT_READER, { id: "first", open: true });
    assert.isFalse(yield* call(DOT_COMMAND, { id: "first", command }));
    yield* receive("first", snapshot);
    yield* call(DOT_READER, { id: "first", open: false });
    assert.deepEqual(yield* Queue.take(events), [DOT_SNAPSHOT, "first", null]);
    yield* call(DOT_READER, { id: "second", open: true });
    yield* receive("second", snapshot);
    assert.isFalse(yield* call(DOT_COMMAND, { id: "first", command }));
    frontend.mockReturnValueOnce({ assetDirectory: "/custom" });
    assert.isFalse(yield* call(DOT_COMMAND, { id: "second", command }));
    assert.deepEqual(writes, []);
    assert.isTrue(yield* call(DOT_COMMAND, { id: "second", command }));
    assert.isFalse(yield* call(DOT_COMMAND, { id: "second", command }));
    yield* receive("second", snapshot);
    assert.isFalse(yield* call(DOT_COMMAND, { id: "second", command }));
    yield* receive("second", { type: "sent", ok: true });
    assert.isTrue(yield* call(DOT_COMMAND, { id: "second", command: { type: "older" } }));
    yield* receive("second", { type: "older", ok: true });
    sender.mainFrame = { detached: false, send: vi.fn() };
    assert.isFalse(yield* call(DOT_COMMAND, { id: "second", command }));
    assert.deepEqual(writes, [JSON.stringify(command) + "\n", '{"type":"older"}\n']);
  }),
);
