import { parseGitRemoteRepository } from "@t3tools/shared/git";
import { stableStringify } from "@t3tools/shared/relaySigning";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Hex from "effect/encoding/Hex";

const upstream = "pingdotgg/t3code";

export const ApproveUpstreamPullRequest = Context.Reference<
  (request: { readonly message: string; readonly state: string }) => Effect.Effect<boolean>
>("t3/github/ApproveUpstreamPullRequest", { defaultValue: () => () => Effect.succeed(false) });

export const approveForkPullRequest = Effect.fn("GitHub.approveForkPullRequest")(function* (
  target: { readonly host: string; readonly owner: string; readonly name: string },
  input: {
    readonly headSelector: string;
    readonly baseRefName: string;
    readonly title: string;
    readonly draft?: boolean;
  },
  body: string,
  remotes: readonly { readonly url: string }[],
) {
  if (
    target.host.toLowerCase() !== "github.com" ||
    `${target.owner}/${target.name}`.toLowerCase() !== upstream
  )
    return true;
  const { headSelector, baseRefName, title, draft } = input;
  const fromFork =
    headSelector.toLowerCase().startsWith("dylan-grinboju:") ||
    remotes.some(({ url }) => parseGitRemoteRepository(url)?.path === "dylan-grinboju/t3code");
  if (!fromFork && remotes.length > 0) return true;
  const approve = yield* ApproveUpstreamPullRequest;
  const bytes = new TextEncoder().encode(
    stableStringify([upstream, headSelector, baseRefName, title, body, draft === true]),
  );
  const digest = Hex.encode(
    new Uint8Array(yield* Effect.promise(() => crypto.subtle.digest("SHA-256", bytes))),
  );
  return yield* approve({
    state: `upstream-pr ${digest}`,
    message: `Open a public ${draft ? "draft " : ""}PR on ${upstream} from ${headSelector} into ${baseRefName}? This publishes ${stableStringify(title)} outside Dylan-Grinboju/t3code (request ${digest.slice(0, 12)}).`,
  });
});
