import { useAtomValue } from "@effect/atom-react";
import { ASSISTANT_CITATION_MAX_COMMENT_LENGTH } from "@t3tools/contracts/assistantCitations";
import {
  ChatAttachmentId,
  getProviderAttachmentLimitError,
  isProviderSendTurnSupportedImageMimeType,
  PROVIDER_SEND_TURN_MAX_IMAGE_BYTES,
  PROVIDER_SEND_TURN_SUPPORTED_IMAGE_MIME_TYPES,
  type UploadChatImageAttachment,
} from "@t3tools/contracts/chatAttachment";
import { DESKTOP_DOT_MAX_IMAGES, isValidDotImageName } from "@t3tools/contracts/ipc";
import { useGT } from "gt-react";
import { QuoteIcon, XIcon } from "lucide-react";
import { useRef, useState } from "react";
import { composerSubmissionIntentForKey } from "../../composer-logic";
import { useClientSettings } from "../../hooks/useSettings";
import { readFileAsDataUrl } from "../../lib/imageCompression";
import { randomUUID } from "../../lib/utils";
import { primaryServerKeybindingsAtom } from "../../state/server";
import { textDirection } from "../../textDirection";
import {
  ComposerPromptEditorTiptap,
  type ComposerPromptEditorHandle,
} from "../ComposerPromptEditorTiptap";
import { ContextChip, ContextChipAction, ContextChipLabel } from "../ContextChip";
import { ComposerAttachButton } from "../chat/ComposerAttachmentStrip";
import { ComposerPrimaryActions } from "../chat/ComposerPrimaryActions";
import { composerMainSurfaceClassName, ComposerSurface } from "../chat/ComposerSurface";
import { ExpandedImageDialog } from "../chat/ExpandedImageDialog";
import { EMPTY_COMPOSER_CONTEXT_RECORDS } from "../composerContextPresentation";
import { Button } from "../ui/button";

export interface DotQuote {
  id: number;
  text: string;
  comment: string;
}

interface DotComposerProps {
  draft: string;
  quotes: readonly DotQuote[];
  images: readonly UploadChatImageAttachment[];
  sent: "idle" | "pending" | "failed";
  onEdit: (text: string) => void;
  onEditQuote: (quote: DotQuote, comment: string | null) => void;
  onImagesChange: (images: readonly UploadChatImageAttachment[]) => void;
  onSend: () => void;
}

function focusComment(input: HTMLTextAreaElement | null) {
  input?.focus();
  input?.setSelectionRange(input.value.length, input.value.length);
}

const noSkills = [] as const;

export function DotComposer({
  draft,
  quotes,
  images,
  sent,
  onEdit,
  onEditQuote,
  onImagesChange,
  onSend,
}: DotComposerProps) {
  const gt = useGT();
  const editor = useRef<ComposerPromptEditorHandle>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [cursor, setCursor] = useState(draft.length);
  const [preview, setPreview] = useState<number | null>(null);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const sendShortcut = useClientSettings((settings) => settings.sendShortcut);
  const richText = useClientSettings((settings) => settings.composerRichTextEnabled);
  const sending = sent === "pending";
  const canSend =
    !sending && !reading && (draft.trim().length > 0 || quotes.length > 0 || images.length > 0);
  const send = () => {
    if (!canSend) return;
    setError(null);
    onSend();
  };

  const attach = async (files: File[]) => {
    if (!files.length || sending || reading) return;
    const incoming = files.map((file) => ({
      type: "image" as const,
      name: file.name,
      mimeType: file.type,
      sizeBytes: file.size,
    }));
    if (
      images.length + files.length > DESKTOP_DOT_MAX_IMAGES ||
      incoming.some(
        ({ name, sizeBytes, mimeType }) =>
          !isValidDotImageName(name) ||
          sizeBytes === 0 ||
          sizeBytes > PROVIDER_SEND_TURN_MAX_IMAGE_BYTES ||
          !isProviderSendTurnSupportedImageMimeType(mimeType),
      ) ||
      getProviderAttachmentLimitError([...images, ...incoming])
    ) {
      setError(
        gt`Attach up to 10 GIF, JPEG, PNG or WebP images, 10 MiB each and 80 MiB total. Use simple filenames up to 128 characters.`,
      );
      return;
    }
    setReading(true);
    setError(null);
    try {
      const added = await Promise.all(
        incoming.map(async (item, i) => ({
          ...item,
          id: ChatAttachmentId.make(randomUUID()),
          dataUrl: await readFileAsDataUrl(files[i]!),
        })),
      );
      onImagesChange([...images, ...added]);
    } catch {
      setError(gt`Could not read image data.`);
    }
    setReading(false);
  };

  return (
    <div className="px-6 pt-2 pb-5">
      <ComposerSurface.Shell>
        {error && (
          <p role="alert" className="relative z-10 px-4 pt-3 text-sm text-destructive">
            {error}
          </p>
        )}
        {sent === "failed" && (
          <p
            role="alert"
            className="relative z-10 px-4 pt-3 text-sm text-destructive"
          >{gt`Delivery unconfirmed. Check the conversation before trying again.`}</p>
        )}
        <ComposerSurface.Host>
          <form
            className={composerMainSurfaceClassName()}
            onSubmit={(event) => {
              event.preventDefault();
              send();
            }}
            onDragOver={(event) => {
              if (event.dataTransfer.types.includes("Files")) event.preventDefault();
            }}
            onDropCapture={(event) => {
              if (!event.dataTransfer.types.includes("Files")) return;
              event.preventDefault();
              event.stopPropagation();
              void attach(Array.from(event.dataTransfer.files));
            }}
          >
            <div data-chat-composer-body="true" className="relative px-4 pt-3.5 pb-2 sm:pt-4">
              {quotes.length > 0 && (
                <div className="max-h-[30dvh] space-y-2 overflow-y-auto px-1 py-1 text-sm">
                  {quotes.map((quote) => (
                    <div
                      key={quote.id}
                      data-citation-comment-editor="true"
                      className="rounded-xl bg-muted/60 px-2.5 pt-2 pb-1"
                    >
                      <ContextChip
                        kind="citation"
                        data-assistant-citation-chip="true"
                        className="flex w-full gap-1.5"
                      >
                        <QuoteIcon aria-hidden="true" />
                        <ContextChipLabel
                          className="flex-1"
                          dir={textDirection(quote.text)}
                          title={quote.text}
                        >
                          {quote.text}
                        </ContextChipLabel>
                        <ContextChipAction
                          aria-label={gt`Remove citation`}
                          disabled={sending}
                          onClick={() => {
                            onEditQuote(quote, null);
                            editor.current?.focus();
                          }}
                        >
                          <XIcon aria-hidden="true" />
                        </ContextChipAction>
                      </ContextChip>
                      <textarea
                        ref={focusComment}
                        dir="auto"
                        rows={1}
                        className="field-sizing-content block max-h-32 w-full resize-none bg-transparent py-1 outline-none placeholder:text-muted-foreground"
                        aria-label={gt`Comment on selected text`}
                        placeholder={gt`Add an optional comment...`}
                        value={quote.comment}
                        maxLength={ASSISTANT_CITATION_MAX_COMMENT_LENGTH}
                        readOnly={sending}
                        onChange={(event) => onEditQuote(quote, event.currentTarget.value)}
                        onKeyDown={(event) => {
                          if (
                            event.nativeEvent.isComposing ||
                            event.keyCode === 229 ||
                            event.shiftKey ||
                            event.altKey
                          )
                            return;
                          if (event.key !== "Enter" && event.key !== "Escape") return;
                          event.preventDefault();
                          event.stopPropagation();
                          editor.current?.focus();
                          if (
                            event.key === "Enter" &&
                            !event.repeat &&
                            (event.metaKey || event.ctrlKey)
                          )
                            send();
                        }}
                      />
                    </div>
                  ))}
                </div>
              )}
              {images.length > 0 && (
                <div className="mb-3 flex gap-2 overflow-x-auto">
                  {images.map((image, index) => (
                    <div
                      key={image.id}
                      className="relative size-16 shrink-0 overflow-hidden rounded-lg border border-border/80"
                    >
                      <button
                        type="button"
                        className="size-full cursor-zoom-in"
                        aria-label={gt`Preview ${{ name: image.name }}`}
                        onClick={() => setPreview(index)}
                      >
                        <img
                          src={image.dataUrl}
                          alt={image.name}
                          className="size-full object-cover"
                        />
                      </button>
                      <Button
                        type="button"
                        variant="secondary"
                        size="icon-xs"
                        className="absolute top-1 right-1"
                        disabled={sending || reading}
                        aria-label={gt`Remove ${{ name: image.name }}`}
                        onClick={() => {
                          onImagesChange(images.filter((_, i) => i !== index));
                          setError(null);
                          editor.current?.focus();
                        }}
                      >
                        <XIcon />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
              <ComposerPromptEditorTiptap
                editorRef={editor}
                value={draft}
                cursor={cursor}
                disabled={sending}
                placeholder={gt`Message your Dot`}
                ariaLabel={gt`Message your Dot`}
                richTextEnabled={richText}
                skills={noSkills}
                contextRecords={EMPTY_COMPOSER_CONTEXT_RECORDS}
                onChange={(value, nextCursor, _expanded, _adjacent, _ids, changed) => {
                  setCursor(nextCursor);
                  if (changed) onEdit(value);
                }}
                onPaste={(event) => {
                  if (!event.clipboardData.files.length) return;
                  event.preventDefault();
                  event.stopPropagation();
                  void attach(Array.from(event.clipboardData.files));
                }}
                onCommandKeyDown={(key, event) => {
                  if (key !== "Enter") return false;
                  if (
                    composerSubmissionIntentForKey({
                      event,
                      keybindings,
                      context: {},
                      isDraftThread: false,
                      sendShortcut,
                      prompt: draft,
                      isSoftwareKeyboardOpen: false,
                      hasSoftwareKeyboard: false,
                    }) !== "foreground"
                  )
                    return false;
                  send();
                  return true;
                }}
              />
            </div>
            <div className="flex items-center justify-between gap-2 px-2.5 pb-2.5">
              <input
                type="file"
                multiple
                className="hidden"
                ref={picker}
                disabled={sending || reading}
                accept={PROVIDER_SEND_TURN_SUPPORTED_IMAGE_MIME_TYPES.join(",")}
                onChange={(event) => {
                  void attach(Array.from(event.currentTarget.files ?? []));
                  event.currentTarget.value = "";
                  editor.current?.focus();
                }}
              />
              <ComposerAttachButton onOpenPicker={() => picker.current?.click()} />
              <ComposerPrimaryActions
                canOperateThread
                compact={false}
                pendingAction={null}
                isRunning={false}
                canInterrupt={false}
                isSendBusy={sending}
                isSendHeld={false}
                sendDisabledReason={null}
                isEnvironmentUnavailable={false}
                isPreparingWorktree={false}
                hasSendableContent={canSend}
                preserveComposerFocusOnPointerDown
                onPreviousPendingQuestion={() => {}}
                onInterrupt={() => {}}
              />
            </div>
          </form>
        </ComposerSurface.Host>
      </ComposerSurface.Shell>
      {preview !== null && images[preview] && (
        <ExpandedImageDialog
          preview={{
            index: preview,
            images: images.map((image) => ({
              src: image.dataUrl,
              name: image.name,
              mimeType: image.mimeType,
            })),
          }}
          onClose={() => setPreview(null)}
        />
      )}
    </div>
  );
}
