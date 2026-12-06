import { mmkvStorage } from "@/store/mmkv-storage";
import { useStore } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { createStore } from "zustand/vanilla";
import type { JournalRating } from "./journal-format";

/**
 * Device copy of each user's Journal Sidecar data (for now, book ratings).
 * The device keeps the rating so the detail screen shows it at once and a
 * rating made offline is pushed later; `dirty` marks one not yet uploaded.
 */

export type LocalJournalEntry = {
  rating: JournalRating | null;
  dirty: boolean;
};

/** Whether the active LAABS Companion serves Journal Sidecars. */
export type JournalSupport = "unknown" | "supported" | "unsupported";

type PersistedState = {
  entriesByUser: Record<string, Record<string, LocalJournalEntry>>;
};

type JournalSidecarState = PersistedState & {
  supportBySession: Record<string, JournalSupport>;
};

export const journalSidecarStore = createStore<JournalSidecarState>()(
  persist(() => ({ entriesByUser: {}, supportBySession: {} }) as JournalSidecarState, {
    name: "journal-sidecar",
    storage: createJSONStorage(() => mmkvStorage),
    version: 1,
    partialize: ({ supportBySession: _support, ...persisted }) => persisted,
    merge: (persisted, current) => ({ ...current, ...(persisted as Partial<PersistedState>) }),
  }),
);

export const useJournalSidecarStore = <T,>(selector: (state: JournalSidecarState) => T) =>
  useStore(journalSidecarStore, selector);

export const journalStateActions = {
  setEntry(userKey: string, libraryItemId: string, entry: LocalJournalEntry) {
    journalSidecarStore.setState((state) => ({
      entriesByUser: {
        ...state.entriesByUser,
        [userKey]: { ...(state.entriesByUser[userKey] ?? {}), [libraryItemId]: entry },
      },
    }));
  },

  setSupport(sessionKey: string, support: JournalSupport) {
    if (journalSidecarStore.getState().supportBySession[sessionKey] === support) return;
    journalSidecarStore.setState((state) => ({
      supportBySession: { ...state.supportBySession, [sessionKey]: support },
    }));
  },
};
