import { useStore } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { createStore } from "zustand/vanilla";
import type { BookDetailRouteSource } from "../navigation/book-links";
import { mmkvStorage } from "../store/mmkv-storage";

/**
 * The saved list of books waiting to download, downloading, or failed. Finished
 * books leave the queue. Live percentages are kept apart in
 * `download-progress-store.ts`, because every change here is written to disk.
 */

export type DownloadQueueStatus = "queued" | "downloading" | "failed";
export type DownloadFailureKind = "network" | "storage" | "server" | "other";

export type DownloadQueueItem = {
  id: string;
  /** Only books today; podcast episodes still use their own store. */
  kind: "book";
  libraryItemId: string;
  /** The Audiobookshelf User Identity that asked for it. Only their session may fetch it. */
  ownerUserId: string;
  title: string | null;
  author: string | null;
  sourceBookRoute: BookDetailRouteSource | null;
  addedAt: number;
  status: DownloadQueueStatus;
  failure: { kind: DownloadFailureKind; message: string } | null;
  /** Set when the user ticked "Also transcribe after download". */
  transcribeLocale: string | null;
};

export type NewDownloadQueueItem = Pick<DownloadQueueItem, "libraryItemId" | "ownerUserId"> &
  Partial<
    Pick<DownloadQueueItem, "title" | "author" | "sourceBookRoute" | "transcribeLocale">
  >;

export type DownloadQueueState = {
  items: DownloadQueueItem[];
  actions: {
    add: (item: NewDownloadQueueItem) => DownloadQueueItem;
    update: (id: string, patch: Partial<Omit<DownloadQueueItem, "id">>) => void;
    /** Clear a failure and put the item at the back of the queue. */
    requeue: (id: string) => void;
    remove: (id: string) => void;
  };
};

export const downloadQueueItemId = (ownerUserId: string, libraryItemId: string) =>
  `${ownerUserId}:${libraryItemId}`;

/** Nothing is transferring when the app starts, so an interrupted book is simply waiting again. */
export const restoreDownloadQueueItems = (value: unknown): DownloadQueueItem[] => {
  if (!Array.isArray(value)) return [];
  return value.flatMap((raw) => {
    const item = raw as Partial<DownloadQueueItem> | null;
    if (!item?.libraryItemId || !item.ownerUserId) return [];
    return [
      {
        id: downloadQueueItemId(item.ownerUserId, item.libraryItemId),
        kind: "book" as const,
        libraryItemId: item.libraryItemId,
        ownerUserId: item.ownerUserId,
        title: item.title ?? null,
        author: item.author ?? null,
        sourceBookRoute: item.sourceBookRoute ?? null,
        addedAt: item.addedAt ?? 0,
        status: item.status === "failed" ? ("failed" as const) : ("queued" as const),
        failure: item.status === "failed" ? (item.failure ?? null) : null,
        transcribeLocale: item.transcribeLocale ?? null,
      },
    ];
  });
};

export const downloadQueueStore = createStore<DownloadQueueState>()(
  persist(
    (set, get) => ({
      items: [],
      actions: {
        add: (input) => {
          const id = downloadQueueItemId(input.ownerUserId, input.libraryItemId);
          const existing = get().items.find((item) => item.id === id);
          if (existing) return existing;
          const item: DownloadQueueItem = {
            id,
            kind: "book",
            libraryItemId: input.libraryItemId,
            ownerUserId: input.ownerUserId,
            title: input.title?.trim() || null,
            author: input.author?.trim() || null,
            sourceBookRoute: input.sourceBookRoute ?? null,
            addedAt: Date.now(),
            status: "queued",
            failure: null,
            transcribeLocale: input.transcribeLocale ?? null,
          };
          set((state) => ({ items: [...state.items, item] }));
          return item;
        },
        update: (id, patch) =>
          set((state) => ({
            items: state.items.map((item) => (item.id === id ? { ...item, ...patch } : item)),
          })),
        requeue: (id) =>
          set((state) => {
            const item = state.items.find((candidate) => candidate.id === id);
            if (!item) return state;
            return {
              items: [
                ...state.items.filter((candidate) => candidate.id !== id),
                { ...item, status: "queued", failure: null },
              ],
            };
          }),
        remove: (id) =>
          set((state) =>
            state.items.some((item) => item.id === id)
              ? { items: state.items.filter((item) => item.id !== id) }
              : state,
          ),
      },
    }),
    {
      name: "laabs-download-queue",
      version: 1,
      storage: createJSONStorage(() => mmkvStorage),
      partialize: (state) => ({ items: state.items }),
      merge: (persisted, current) => ({
        ...current,
        items: restoreDownloadQueueItems((persisted as { items?: unknown } | undefined)?.items),
      }),
    },
  ),
);

export const useDownloadQueueStore = <T,>(selector: (state: DownloadQueueState) => T) =>
  useStore(downloadQueueStore, selector);

export const selectQueueItemForBook = (
  state: DownloadQueueState,
  libraryItemId: string | null | undefined,
  ownerUserId: string | null | undefined,
) =>
  libraryItemId && ownerUserId
    ? state.items.find((item) => item.id === downloadQueueItemId(ownerUserId, libraryItemId))
    : undefined;
