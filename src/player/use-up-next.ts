import { useHomeShelfScopeKey } from "@/hooks/use-home-shelf-scope-key";
import type { SFSymbol } from "expo-symbols";
import { useMemo } from "react";
import { toast } from "react-native-sonner";
import { usePlaybackStore } from "./playback-store";
import { selectPlayerDisplayMedia } from "./player-display-media";
import { selectUpNextItems, upNextStore, useUpNextStore } from "./up-next-store";

export const UP_NEXT_SYMBOL = "text.line.first.and.arrowtriangle.forward" satisfies SFSymbol;

/** The current sign-in and library's list, without the book the player shows. */
export const useUpNextItems = () => {
  const scopeKey = useHomeShelfScopeKey();
  const items = useUpNextStore((state) => selectUpNextItems(state, scopeKey));
  const shownBookId = usePlaybackStore((state) => {
    const { displayLibraryItemId, isEpisodePlayback } = selectPlayerDisplayMedia(state);
    return isEpisodePlayback ? null : displayLibraryItemId;
  });
  return useMemo(
    () => items.filter((item) => item.libraryItemId !== shownBookId),
    [items, shownBookId],
  );
};

export type UpNextBookActionId = "playNext" | "addToUpNext" | "removeFromUpNext";

export type UpNextBookAction = {
  id: UpNextBookActionId;
  label: string;
  systemImage: SFSymbol;
  onPress: () => void;
};

/**
 * What a book's menus offer for Up Next. Nothing for the loaded book, or for a finished one, which
 * would resume at its end.
 */
export const useUpNextBookActions = (
  book: { id: string; title?: string | null; author?: string | null },
  isFinished: boolean,
): UpNextBookAction[] => {
  const scopeKey = useHomeShelfScopeKey();
  const isLoaded = usePlaybackStore(
    (state) => state.libraryItemId === book.id && !state.episodeId && state.queue.length > 0,
  );
  const loadedBookId = usePlaybackStore((state) => (state.episodeId ? null : state.libraryItemId));
  const isListed = useUpNextStore((state) =>
    selectUpNextItems(state, scopeKey).some((item) => item.libraryItemId === book.id),
  );
  // The loaded book is hidden from the list, so the one after it counts as first.
  const isFirst = useUpNextStore(
    (state) =>
      selectUpNextItems(state, scopeKey).find((item) => item.libraryItemId !== loadedBookId)
        ?.libraryItemId === book.id,
  );
  if (!scopeKey || !book.id) return [];

  const { actions } = upNextStore.getState();
  const item = { libraryItemId: book.id, title: book.title, author: book.author };
  const canAdd = !isLoaded && !isFinished;
  const result: UpNextBookAction[] = [];

  if (canAdd && !isFirst) {
    result.push({
      id: "playNext",
      label: "Play Next",
      systemImage: UP_NEXT_SYMBOL,
      onPress: () => {
        actions.playNext(scopeKey, item);
        toast.success("First in Up Next");
      },
    });
  }
  if (canAdd && !isListed) {
    result.push({
      id: "addToUpNext",
      label: "Add to Up Next",
      systemImage: "text.append",
      onPress: () => {
        actions.addToEnd(scopeKey, item);
        toast.success("Added to Up Next");
      },
    });
  }
  if (isListed) {
    result.push({
      id: "removeFromUpNext",
      label: "Remove from Up Next",
      systemImage: "text.badge.minus",
      onPress: () => {
        actions.remove(scopeKey, book.id);
        toast.success("Removed from Up Next");
      },
    });
  }
  return result;
};
