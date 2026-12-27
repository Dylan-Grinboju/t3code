import { T, useGT } from "gt-react";
import type { FileDiffMetadata } from "@pierre/diffs";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { PullRequestRef } from "@t3tools/contracts/pullRequest";
import { maskMarkdownFrontmatter } from "@t3tools/shared/markdownFrontmatter";
import { BookOpenIcon } from "lucide-react";
import { useRef, useState } from "react";

import { resolveFileDiffPreviousPath } from "~/lib/diffRendering";
import { pullRequestEnvironment } from "~/state/pullRequests";
import { useAtomCommand } from "~/state/use-atom-command";
import { isMarkdownPreviewFile } from "../files/filePreviewMode";
import { Button } from "../ui/button";
import { Dialog, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from "../ui/dialog";
import { PullRequestMarkdown } from "./PullRequestMarkdown";

type PreviewState =
  | { readonly _tag: "loading" }
  | { readonly _tag: "ready"; readonly text: string }
  | { readonly _tag: "error" };

export const canPreviewPullRequestMarkdownFile = (
  fileDiff: FileDiffMetadata,
  path: string,
): boolean => fileDiff.type !== "deleted" && isMarkdownPreviewFile(path);

export function PullRequestMarkdownFilePreviewButton({
  fileDiff,
  path,
  reference,
  commit,
  cwd,
  environmentId,
}: {
  readonly fileDiff: FileDiffMetadata;
  readonly path: string;
  readonly reference: PullRequestRef;
  readonly commit: string | null;
  readonly cwd: string;
  readonly environmentId: EnvironmentId;
}) {
  const gt = useGT();
  const readFile = useAtomCommand(pullRequestEnvironment.diffFileContents);
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<PreviewState>({ _tag: "loading" });
  const request = useRef(0);

  const load = async () => {
    const id = ++request.current;
    setState({ _tag: "loading" });
    // The diff loader checks every hunk against the file, which fails on shortened lines.
    // A standalone preview only needs the complete file at the selected revision.
    const result = await readFile({
      environmentId,
      input: {
        ...reference,
        ...(commit === null ? {} : { commit }),
        changeType: fileDiff.type,
        oldPath: resolveFileDiffPreviousPath(fileDiff),
        newPath: path,
      },
    });
    if (id !== request.current) return;
    setState(
      result._tag === "Success"
        ? { _tag: "ready", text: result.value.newContents }
        : { _tag: "error" },
    );
  };

  return (
    <>
      <Button
        size="xs"
        variant="ghost-muted"
        aria-label={gt`Preview ${{ path }}`}
        onClick={(event) => {
          event.stopPropagation();
          setOpen(true);
          void load();
        }}
      >
        <BookOpenIcon />
        <span className="@max-xs:hidden">
          <T>Preview</T>
        </span>
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogPopup className="max-w-4xl">
          <DialogHeader>
            <DialogTitle dir="ltr" className="me-8 break-all">
              {path}
            </DialogTitle>
          </DialogHeader>
          <DialogPanel>
            {state._tag === "ready" ? (
              <PullRequestMarkdown
                text={maskMarkdownFrontmatter(state.text)}
                lineBreaks={false}
                cwd={cwd}
                environmentId={environmentId}
              />
            ) : state._tag === "error" ? (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <span>
                  <T>This file could not be loaded.</T>
                </span>
                <Button size="xs" variant="outline" onClick={() => void load()}>
                  <T>Retry</T>
                </Button>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                <T>Loading…</T>
              </p>
            )}
          </DialogPanel>
        </DialogPopup>
      </Dialog>
    </>
  );
}
