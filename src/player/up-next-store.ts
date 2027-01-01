import { useStore } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { createStore } from "zustand/vanilla";
import { mmkvStorage } from "../store/mmkv-storage";

/**
 * Up Next: the books the listener picked to hear after the current one, in their order. It is not
 * a shelf and stays on this device. Each scope (sign-in and library) has its own list. A book stays
 * until it is finished or removed; while it is loaded in the player, the UI hides it.
 *
 * `playbackStore.queue` is something else: the audio files of the loaded book.
 */
export type UpNextItem = {
  libraryItemId: string;
  /** Saved so a row can name its book when the library can't be read. */
  title: string | null;
  author: string | null;
  addedAt: number;
};

export type NewUpNextItem = Pick<UpNextItem, "libraryItemId"> &
  Partial<Pick<UpNextItem, "title" | "author">>;

export type UpNextState = {
  itemsByScope: Record<string, UpNextItem[]>;
  actions: {
    /** Puts the book first, moving it there if it is already in the list. */
    playNext: (scopeKey: string, item: NewUpNextItem) => void;
    /** Puts the book last. A book already in the list keeps its place. */
    addToEnd: (scopeKey: string, item: NewUpNextItem) => void;
    remove: (scopeKey: string, libraryItemId: string) => void;
    /** For a book that no longer exists on this device. */
    removeFromAllScopes: (libraryItemId: string) => void;
    /** Books missing from `orderedIds`, such as the hidden loaded one, keep their place. */
    reorder: (scopeKey: string, orderedIds: readonly string[]) => void;
    clear: (scopeKey: string) => void;
  };
};

const EMPTY_ITEMS: UpNextItem[] = [];

const toItem = ({ libraryItemId, title, author }: NewUpNextItem): UpNextItem => ({
  libraryItemId,
  title: title?.trim() || null,
  author: author?.trim() || null,
  addedAt: Date.now(),
});

/** Keeps what is readable from disk: one entry per book, and no empty lists. */
export const restoreUpNextItems = (value: unknown): UpNextState["itemsByScope"] => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const restored: UpNextState["itemsByScope"] = {};
  for (const [scopeKey, list] of Object.entries(value)) {
    if (!Array.isArray(list)) continue;
    const items = new Map<string, UpNextItem>();
    for (const raw of list as (Partial<UpNextItem> | null)[]) {
      const id = raw?.libraryItemId;
      if (typeof id !== "string" || !id || items.has(id)) continue;
      items.set(id, {
        libraryItemId: id,
        title: typeof raw?.title === "string" ? raw.title : null,
        author: typeof raw?.author === "string" ? raw.author : null,
        addedAt: typeof raw?.addedAt === "number" ? raw.addedAt : 0,
      });
    }
    if (items.size > 0) restored[scopeKey] = [...items.values()];
  }
  return restored;
};

export const upNextStore = createStore<UpNextState>()(
  persist(
    (set) => {
      const update = (scopeKey: string, change: (items: UpNextItem[]) => UpNextItem[]) =>
        set((state) => {
          const items = state.itemsByScope[scopeKey] ?? EMPTY_ITEMS;
          const next = change(items);
          if (next === items) return state;
          const { [scopeKey]: _previous, ...others } = state.itemsByScope;
          return { itemsByScope: next.length > 0 ? { ...others, [scopeKey]: next } : others };
        });
      const without = (items: UpNextItem[], libraryItemId: string) =>
        items.some((item) => item.libraryItemId === libraryItemId)
          ? items.filter((item) => item.libraryItemId !== libraryItemId)
          : items;

      return {
        itemsByScope: {},
        actions: {
          playNext: (scopeKey, item) =>
            update(scopeKey, (items) => [toItem(item), ...without(items, item.libraryItemId)]),
          addToEnd: (scopeKey, item) =>
            update(scopeKey, (items) =>
              items.some(({ libraryItemId }) => libraryItemId === item.libraryItemId)
                ? items
                : [...items, toItem(item)],
            ),
          remove: (scopeKey, libraryItemId) =>
            update(scopeKey, (items) => without(items, libraryItemId)),
          removeFromAllScopes: (libraryItemId) => {
            for (const scopeKey of Object.keys(upNextStore.getState().itemsByScope)) {
              update(scopeKey, (items) => without(items, libraryItemId));
            }
          },
          reorder: (scopeKey, orderedIds) =>
            update(scopeKey, (items) => {
              const byId = new Map(items.map((item) => [item.libraryItemId, item]));
              const ordered = [...new Set(orderedIds)].flatMap((id) => byId.get(id) ?? []);
              const moving = new Set(ordered);
              return items.map((item) => (moving.has(item) ? ordered.shift()! : item));
            }),
          clear: (scopeKey) => update(scopeKey, () => []),
        },
      };
    },
    {
      name: "laabs-up-next",
      version: 1,
      storage: createJSONStorage(() => mmkvStorage),
      partialize: (state) => ({ itemsByScope: state.itemsByScope }),
      merge: (persisted, current) => ({
        ...current,
        itemsByScope: restoreUpNextItems(
          (persisted as { itemsByScope?: unknown } | undefined)?.itemsByScope,
        ),
      }),
    },
  ),
);

export const selectUpNextItems = (state: UpNextState, scopeKey: string | null | undefined) =>
  (scopeKey ? state.itemsByScope[scopeKey] : undefined) ?? EMPTY_ITEMS;

export const useUpNextStore = <T>(selector: (state: UpNextState) => T) =>
  useStore(upNextStore, selector);
