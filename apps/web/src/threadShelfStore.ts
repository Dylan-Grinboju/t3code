import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { AssistantCitation } from "@t3tools/contracts/assistantCitations";
import { ChatImageAttachment } from "@t3tools/contracts/chatAttachment";
import { type OrchestrationV2ProjectedTurnItem } from "@t3tools/contracts/orchestrationV2";
import { type ScopedThreadRef } from "@t3tools/contracts/environment";
import * as Schema from "effect/Schema";
import { create } from "zustand";
import { subscribeLocalStorageKey } from "./hooks/useLocalStorage";

const Shelf = Schema.Struct({
  pins: Schema.Array(AssistantCitation),
  images: Schema.Array(ChatImageAttachment),
  dismissedImages: Schema.Array(Schema.String),
});
export type ThreadShelf = typeof Shelf.Type;
const Shelves = Schema.Record(Schema.String, Shelf);
const decodeShelves = Schema.decodeUnknownSync(Shelves);
const isImageAttachment = Schema.is(ChatImageAttachment);
export const THREAD_SHELF_STORAGE_KEY = "t3code:thread-shelves:v1";
export const EMPTY_THREAD_SHELF: ThreadShelf = { pins: [], images: [], dismissedImages: [] };

export function shelfPinKey(citation: AssistantCitation) {
  return JSON.stringify([citation.messageId, citation.start, citation.end, citation.text]);
}

export function collectShelfImages(items: ReadonlyArray<OrchestrationV2ProjectedTurnItem>) {
  const images = new Map<string, ChatImageAttachment>();
  for (const { item } of items) {
    if (item.type !== "user_message" || item.senderThreadId) continue;
    for (const attachment of item.attachments) {
      if (isImageAttachment(attachment)) images.set(attachment.id, attachment);
    }
  }
  return [...images.values()].reverse();
}

interface ThreadShelfStore {
  shelves: Record<string, ThreadShelf>;
  refresh: () => void;
  pin: (citation: AssistantCitation) => boolean;
  unpin: (citation: AssistantCitation) => boolean;
  rememberImages: (ref: ScopedThreadRef, images: ReadonlyArray<ChatImageAttachment>) => boolean;
  dismissImage: (ref: ScopedThreadRef, imageId: string) => boolean;
  restoreImages: (ref: ScopedThreadRef) => boolean;
}

export function createThreadShelfStore(storage: Pick<Storage, "getItem" | "setItem">) {
  let stored: string | null = null;
  const store = create<ThreadShelfStore>()((set, get) => {
    const refresh = () => {
      try {
        const raw = storage.getItem(THREAD_SHELF_STORAGE_KEY);
        if (raw === stored) return;
        stored = raw;
        set({ shelves: raw ? decodeShelves(JSON.parse(raw)) : {} });
      } catch {
        // A corrupt or inaccessible local shelf must not prevent the thread opening.
      }
    };
    const update = (ref: ScopedThreadRef, change: (shelf: ThreadShelf) => ThreadShelf) => {
      const key = scopedThreadKey(ref);
      const cached = get().shelves[key] ?? EMPTY_THREAD_SHELF;
      const proposed = change(cached);
      if (proposed === cached) return true;
      // Another tab may have written before its storage event reached us.
      refresh();
      const current = get().shelves[key] ?? EMPTY_THREAD_SHELF;
      const next = current === cached ? proposed : change(current);
      if (next === current) return true;
      const shelves = { ...get().shelves, [key]: next };
      try {
        const value = JSON.stringify(shelves);
        storage.setItem(THREAD_SHELF_STORAGE_KEY, value);
        stored = value;
      } catch {
        return false;
      }
      set({ shelves });
      return true;
    };
    return {
      shelves: {},
      refresh,
      pin: (citation) =>
        update(citation, (shelf) =>
          shelf.pins.some((pin) => shelfPinKey(pin) === shelfPinKey(citation))
            ? shelf
            : { ...shelf, pins: [citation, ...shelf.pins] },
        ),
      unpin: (citation) =>
        update(citation, (shelf) => ({
          ...shelf,
          pins: shelf.pins.filter((pin) => shelfPinKey(pin) !== shelfPinKey(citation)),
        })),
      rememberImages: (ref, images) =>
        update(ref, (shelf) => {
          const known = new Set(shelf.images.map((image) => image.id));
          const added = images.filter((image) => !known.has(image.id));
          return added.length ? { ...shelf, images: [...added, ...shelf.images] } : shelf;
        }),
      dismissImage: (ref, imageId) =>
        update(ref, (shelf) => ({
          ...shelf,
          dismissedImages: [...new Set([...shelf.dismissedImages, imageId])],
        })),
      restoreImages: (ref) => update(ref, (shelf) => ({ ...shelf, dismissedImages: [] })),
    };
  });
  store.getState().refresh();
  return store;
}

export const useThreadShelfStore = createThreadShelfStore({
  getItem: (key) => localStorage.getItem(key),
  setItem: (key, value) => localStorage.setItem(key, value),
});

if (typeof window !== "undefined") {
  const unsubscribe = subscribeLocalStorageKey(
    THREAD_SHELF_STORAGE_KEY,
    useThreadShelfStore.getState().refresh,
  );
  import.meta.hot?.dispose(unsubscribe);
}
