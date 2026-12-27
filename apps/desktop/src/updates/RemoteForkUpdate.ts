import type { DesktopUpdateState } from "@t3tools/contracts/ipc";
import { isNewerForkRelease, parseForkReleaseTag } from "@t3tools/shared/forkRelease";
import * as Effect from "effect/Effect";
import type * as FileSystem from "effect/FileSystem";
import type * as Path from "effect/Path";
import type * as HttpClient from "effect/http/HttpClient";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import * as ElectronApp from "../electron/ElectronApp.ts";
import {
  checkLatestForkRelease,
  downloadForkUpdate,
  forkUpdateHost,
  getForkUpdateState,
  startForkUpdateInstall,
  type ForkUpdateHost,
} from "./ForkUpdate.ts";

interface ForkBuild {
  readonly repository: string;
  readonly tag: string;
}

declare const __T3CODE_BUILD_FORK__: ForkBuild | null;

export interface PreparedForkUpdate {
  readonly version: string;
  readonly ready: Effect.Effect<boolean>;
  readonly install: Effect.Effect<string | null>;
}

export type RemoteForkUpdate = (
  state: DesktopUpdateState,
) => Effect.Effect<PreparedForkUpdate | null, string>;

export const makeRemoteForkUpdate = Effect.fn("makeRemoteForkUpdate")(function* (
  build: ForkBuild,
  host: ForkUpdateHost,
  quit: Effect.Effect<void>,
) {
  const context = yield* Effect.context<
    | FileSystem.FileSystem
    | Path.Path
    | HttpClient.HttpClient
    | ChildProcessSpawner.ChildProcessSpawner
  >();
  const prepare: RemoteForkUpdate = Effect.fn("RemoteForkUpdate.prepare")(function* (
    state: DesktopUpdateState,
  ) {
    const { tag } = yield* checkLatestForkRelease(build.repository).pipe(
      Effect.mapError(() => "Could not check the latest fork release."),
    );
    const latest = parseForkReleaseTag(tag);
    if (!latest || parseForkReleaseTag(build.tag)?.version !== state.currentVersion) {
      return yield* Effect.fail("Invalid fork release tag.");
    }
    if (!isNewerForkRelease(tag, build.tag)) return null;
    const { version } = latest;
    if (state.notAppliedVersion === version && version !== state.currentVersion) {
      return yield* Effect.fail(
        `Update ${version} did not apply. Retry it from the desktop app there.`,
      );
    }
    const cached = yield* getForkUpdateState(host);
    if (cached.status === "installing") return yield* Effect.fail("A fork install is in progress.");
    if (cached.status === "downloaded" && cached.tag && isNewerForkRelease(cached.tag, tag)) {
      return yield* Effect.fail("The downloaded fork release is newer than the published release.");
    }
    const download =
      cached.status === "downloaded" && cached.tag === tag
        ? cached
        : yield* downloadForkUpdate(host, build.repository, tag);
    if (download.status !== "downloaded" || download.tag !== tag || download.message) {
      return yield* Effect.fail(download.message ?? "The requested fork release is not ready.");
    }
    const ready = getForkUpdateState(host).pipe(
      Effect.map((local) => local.status === "downloaded" && local.tag === tag && !local.message),
      Effect.provide(context),
    );
    const install = Effect.gen(function* () {
      const started = yield* startForkUpdateInstall(host, tag);
      if (started.status !== "installing" || started.tag !== tag) {
        return started.message ?? "The prepared fork update is no longer available.";
      }
      yield* quit;
      return null;
    }).pipe(Effect.provide(context));
    return { version, ready, install };
  }, Effect.provide(context));
  return prepare;
});

export const isForkBuild =
  typeof __T3CODE_BUILD_FORK__ !== "undefined" && Boolean(__T3CODE_BUILD_FORK__?.repository);

export const remoteForkUpdate = Effect.gen(function* () {
  if (typeof __T3CODE_BUILD_FORK__ === "undefined" || !__T3CODE_BUILD_FORK__?.repository) return;
  const host = yield* forkUpdateHost;
  const app = yield* ElectronApp.ElectronApp;
  return yield* makeRemoteForkUpdate(__T3CODE_BUILD_FORK__, host, app.quit);
});
