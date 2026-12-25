import type { PersistedClient, Persister } from "@tanstack/query-persist-client-core";
import type { QueryClient } from "@tanstack/react-query";
import { normalizeUserProgressByLibraryItemId, type UserServerState } from "../api/me-api";
import { mmkvQueryPersister } from "../store/mmkv-query-persister";
import { queryClient } from "./query-client";
import { queryKeys } from "./query-keys";

const isUserServerStateKey = (queryKey: readonly unknown[]) => {
  const [root, userKey, name] = queryKey;
  const [expectedRoot, , expectedName] = queryKeys.userServerState(null);
  return root === expectedRoot && typeof userKey === "string" && name === expectedName;
};

/** Saved data for every book, updated with what this launch has changed so far. */
const addLoadedToSaved = (saved: UserServerState, loaded: UserServerState): UserServerState => {
  const progressByLibraryItemId = normalizeUserProgressByLibraryItemId(saved);
  Object.entries(normalizeUserProgressByLibraryItemId(loaded)).forEach(([id, progress]) => {
    const savedProgress = progressByLibraryItemId[id];
    if (!savedProgress || progress.lastUpdate >= savedProgress.lastUpdate) {
      progressByLibraryItemId[id] = progress;
    }
  });

  const bookmarksByLibraryItemId = { ...saved.bookmarksByLibraryItemId };
  Object.entries(loaded.bookmarksByLibraryItemId ?? {}).forEach(([id, bookmarks]) => {
    const loadedTimes = new Set(bookmarks.map(({ time }) => time));
    bookmarksByLibraryItemId[id] = [
      ...bookmarks,
      ...(bookmarksByLibraryItemId[id] ?? []).filter(({ time }) => !loadedTimes.has(time)),
    ].sort((a, b) => b.time - a.time);
  });

  const hasLoadedFavorites = Object.keys(loaded.favoriteByLibraryItemId ?? {}).length > 0;
  return {
    ...saved,
    progressByLibraryItemId,
    bookmarksByLibraryItemId,
    favoriteByLibraryItemId: hasLoadedFavorites
      ? loaded.favoriteByLibraryItemId
      : saved.favoriteByLibraryItemId,
  };
};

/**
 * A launch from the car has no saved queries loaded, so its updates hold only the books played
 * there. They are newer than the saved copy, so restoring would keep them and drop every other
 * book. Combine the two first. The result keeps the saved age, so the phone UI still refreshes it.
 */
export const combineLoadedWithSaved = (client: QueryClient, saved: PersistedClient) => {
  saved.clientState.queries.forEach(({ queryKey, state }) => {
    if (!isUserServerStateKey(queryKey) || !state.data) return;
    const loaded = client.getQueryData<UserServerState>(queryKey);
    if (!loaded) return;
    client.setQueryData(queryKey, addLoadedToSaved(state.data as UserServerState, loaded), {
      updatedAt: state.dataUpdatedAt,
    });
  });
};

/** The phone UI's persister: `mmkvQueryPersister`, but restoring keeps progress made in the car. */
export const savedQueriesPersister: Persister = {
  ...mmkvQueryPersister,
  restoreClient: async () => {
    const saved = await mmkvQueryPersister.restoreClient();
    if (saved) combineLoadedWithSaved(queryClient, saved);
    return saved;
  },
};
