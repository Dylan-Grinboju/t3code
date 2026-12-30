import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import { DesktopDotCommandSchema } from "@t3tools/contracts/ipc";
import * as Schema from "effect/Schema";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Queue from "effect/Queue";
import * as Sink from "effect/Sink";
import * as Stream from "effect/Stream";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as TestClock from "effect/testing/TestClock";
import { expect, vi } from "vite-plus/test";
import { DesktopCustomFrontend } from "../../app/DesktopCustomFrontend.ts";
import * as DesktopEnvironment from "../../app/DesktopEnvironment.ts";
import * as DesktopConfig from "../../app/DesktopConfig.ts";
import * as ElectronPowerMonitor from "../../electron/ElectronPowerMonitor.ts";
import * as DesktopIpc from "../DesktopIpc.ts";
import { DOT_AVAILABLE, DOT_COMMAND, DOT_READER, DOT_SNAPSHOT, DOT_UNREAD } from "../channels.ts";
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
  const powerEvents = new Map<string, () => void>();
  const frontend = vi.fn<typeof DesktopCustomFrontend.Service.current>(() => undefined);
  const frame = { detached: false, send: (...args: unknown[]) => Queue.offerUnsafe(events, args) };
  const sender = {
    id: 1,
    mainFrame: frame,
    isDestroyed: () => false,
    isFocused: vi.fn(() => true),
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
      Layer.succeed(ElectronPowerMonitor.ElectronPowerMonitor, {
        ...ElectronPowerMonitor.make,
        onSimpleEvent: (name, listener) => Effect.sync(() => powerEvents.set(name, listener)),
      }),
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
  const emit = (event: unknown) => Queue.offer(output, JSON.stringify(event) + "\n");
  const receive = Effect.fn("test.dotReader.receive")(function* (id: string, event: unknown) {
    yield* emit(event);
    assert.deepEqual(yield* Queue.take(events), [DOT_SNAPSHOT, id, event]);
  });
  const available = () => {
    const event: DesktopIpc.DesktopIpcSyncEvent = { sender, returnValue: undefined };
    sync.get(DOT_AVAILABLE)!(event);
    return event.returnValue;
  };
  return {
    powerEvents,
    handlers,
    sender,
    frontend,
    call,
    receive,
    emit,
    writes,
    events,
    output,
    available,
    commands,
  };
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
    yield* app.call(DOT_READER, { id: null, open: true });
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
    const { sender, frontend, call, receive, writes, emit } = yield* setup({ override: "/dot" });
    const snapshot = {
      type: "snapshot",
      name: "Dot",
      connected: true,
      hasOlder: true,
      messages: [],
    };
    const command = { type: "send", text: "one\ntwo" };
    yield* call(DOT_READER, { id: null, open: true });
    yield* call(DOT_READER, { id: "first", open: true });
    assert.isFalse(yield* call(DOT_COMMAND, { id: "first", command }));
    yield* receive("first", snapshot);
    yield* call(DOT_READER, { id: "first", open: false });
    assert.isFalse(yield* call(DOT_COMMAND, { id: "first", command }));
    yield* emit({ ...snapshot, name: "Hidden" });
    yield* call(DOT_READER, { id: "second", open: true });
    assert.deepEqual(writes.splice(0), ['{"type":"resume","id":"second"}\n']);
    assert.isFalse(yield* call(DOT_COMMAND, { id: "second", command }));
    yield* emit({ type: "resumed", id: "first" });
    yield* emit({ ...snapshot, name: "Still hidden" });
    yield* emit({ type: "resumed", id: "second" });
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

it.effect(
  "keeps a single background reader and only reports new incoming messages until verified",
  () =>
    Effect.gen(function* () {
      const { call, receive, emit, commands, writes, sender, events, powerEvents } = yield* setup({
        override: "/dot",
      });
      const message = (id: number, mine = false) => ({
        id: String(id),
        mine,
        text: "private",
        time: `2026-12-29T08:00:0${id}Z`,
      });
      const snapshot = {
        type: "snapshot",
        name: "Dot",
        connected: true,
        hasOlder: false,
        messages: [message(2)],
      };
      yield* call(DOT_READER, { id: null, open: true });
      yield* emit(snapshot);
      yield* emit({ ...snapshot, messages: [message(1), message(2), message(3, true)] });
      yield* emit({ ...snapshot, messages: [message(2), message(3, true), message(4)] });
      assert.deepEqual(yield* Queue.take(events), [DOT_UNREAD, true]);
      yield* call(DOT_READER, { id: "a", open: true });
      yield* emit({ type: "resumed", id: "stale" });
      yield* emit(snapshot);
      yield* emit({ type: "resumed", id: "a" });
      yield* emit(snapshot);
      assert.deepEqual(yield* Queue.take(events), [DOT_UNREAD, false]);
      assert.deepEqual(yield* Queue.take(events), [DOT_SNAPSHOT, "a", snapshot]);
      yield* call(DOT_READER, { id: "a", open: false });
      yield* TestClock.adjust("12 hours");
      powerEvents.get("resume")!();
      expect(sender.off).not.toHaveBeenCalled();
      yield* emit({ ...snapshot, messages: [message(2), message(5)] });
      assert.deepEqual(yield* Queue.take(events), [DOT_UNREAD, true]);
      yield* call(DOT_READER, { id: "b", open: true });
      yield* emit({ type: "resumed", id: "b" });
      yield* emit(snapshot);
      assert.deepEqual(yield* Queue.take(events), [DOT_UNREAD, false]);
      assert.deepEqual(yield* Queue.take(events), [DOT_SNAPSHOT, "b", snapshot]);
      yield* receive("b", { ...snapshot, messages: [message(2), message(6)] });
      assert.deepEqual(commands, ["/dot"]);
      assert.deepEqual(
        writes.map((line) => JSON.parse(line)),
        [{ type: "resume", id: "a" }, { type: "wake" }, { type: "resume", id: "b" }],
      );
    }),
);

it.effect(
  "opening during startup shares the pending launch and a blurred chat remains unread until focus",
  () =>
    Effect.gen(function* () {
      const { call, receive, emit, commands, writes, sender, events } = yield* setup({
        override: "/dot",
      });
      const snapshot = {
        type: "snapshot",
        name: "Dot",
        connected: false,
        hasOlder: false,
        messages: [],
      };
      yield* call(DOT_READER, { id: null, open: true });
      yield* call(DOT_READER, { id: "chat", open: true });
      yield* receive("chat", snapshot);
      sender.isFocused.mockReturnValue(false);
      const update = {
        ...snapshot,
        messages: [{ id: "one", time: "2026-12-29T08:00:00Z", text: "private", mine: false }],
      };
      yield* emit(update);
      assert.deepEqual(yield* Queue.take(events), [DOT_UNREAD, true]);
      assert.deepEqual(yield* Queue.take(events), [DOT_SNAPSHOT, "chat", update]);
      sender.on.mock.calls.find(([name]) => name === "focus")?.[1]();
      assert.deepEqual(yield* Queue.take(events), [DOT_UNREAD, false]);
      assert.deepEqual(commands, ["/dot"]);
      assert.deepEqual(writes, []);
    }),
);

it.effect("does not reveal cached history if the helper exits before confirming sign-in", () =>
  Effect.gen(function* () {
    const { call, receive, emit, events, output } = yield* setup({ override: "/dot" });
    const snapshot = {
      type: "snapshot",
      name: "Dot",
      connected: true,
      hasOlder: false,
      messages: [],
    };
    yield* call(DOT_READER, { id: null, open: true });
    yield* call(DOT_READER, { id: "old", open: true });
    yield* receive("old", snapshot);
    yield* call(DOT_READER, { id: "old", open: false });
    yield* call(DOT_READER, { id: "new", open: true });
    yield* emit(snapshot);
    yield* Queue.shutdown(output);
    assert.deepEqual(yield* Queue.take(events), [DOT_SNAPSHOT, "new", null]);
    assert.isFalse(yield* call(DOT_COMMAND, { id: "new", command: { type: "older" } }));
  }),
);

it.effect("never starts before opt-in and stops even an open conversation on opt-out", () =>
  Effect.gen(function* () {
    const { call, commands, events, receive, sender, writes } = yield* setup({ override: "/dot" });
    yield* call(DOT_READER, { id: "early", open: true });
    assert.deepEqual(yield* Queue.take(events), [DOT_SNAPSHOT, "early", null]);
    assert.deepEqual(commands, []);
    yield* call(DOT_READER, { id: null, open: true });
    yield* call(DOT_READER, { id: "chat", open: true });
    yield* receive("chat", {
      type: "snapshot",
      name: "Dot",
      connected: true,
      hasOlder: false,
      messages: [],
    });
    const command = {
      type: "send",
      text: "",
      images: [
        {
          type: "image",
          name: "photo.png",
          mimeType: "image/png",
          sizeBytes: 8,
          dataUrl: "data:image/png;base64,iVBORw0KGgo=",
        },
      ],
    };
    assert.isTrue(yield* call(DOT_COMMAND, { id: "chat", command }));
    assert.deepEqual(JSON.parse(writes[0]!), command);
    yield* receive("chat", { type: "sent", ok: true });
    yield* call(DOT_READER, { id: null, open: false });
    assert.deepEqual(yield* Queue.take(events), [DOT_SNAPSHOT, "chat", null]);
    expect(sender.off).toHaveBeenCalledWith("destroyed", expect.any(Function));
    assert.isFalse(yield* call(DOT_COMMAND, { id: "chat", command }));
    yield* call(DOT_READER, { id: "disabled", open: true });
    assert.deepEqual(yield* Queue.take(events), [DOT_SNAPSHOT, "disabled", null]);
    assert.deepEqual(commands, ["/dot"]);
  }),
);

it("rejects empty sends, unsafe names and mismatched or excessive attachments", () => {
  const valid = Schema.is(DesktopDotCommandSchema);
  const image = {
    type: "image",
    name: "photo.png",
    mimeType: "image/png",
    sizeBytes: 8,
    dataUrl: "data:image/png;base64,iVBORw0KGgo=",
  };
  const send = (images: unknown[]) => valid({ type: "send", text: " ", images });
  expect(send([image])).toBe(true);
  expect(send([])).toBe(false);
  expect(send(Array.from({ length: 11 }, () => image))).toBe(false);
  for (const changes of [
    { name: "../photo.png" },
    { name: "" },
    { sizeBytes: 1 },
    { mimeType: "image/jpeg" },
    { mimeType: "image/svg+xml", dataUrl: "data:image/svg+xml;base64,iVBORw0KGgo=" },
  ]) {
    expect(send([{ ...image, ...changes }])).toBe(false);
  }
});
