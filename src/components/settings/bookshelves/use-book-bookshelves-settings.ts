import { selectAccessMode, useAuthStore } from "@/auth/auth-store";
import { isLocalOnlyAccessMode } from "@/auth/local-only-access-mode";
import { useHomeShelves, type HomeCustomShelf } from "@/hooks/use-home-shelves";
import { useDeviceBooksActions } from "@/store/device-books-store";
import { useSettingsActions } from "@/store/settings-store";
import { useMemo } from "react";
import { Alert } from "react-native";
import {
  alertPlaylistNotCreated,
  confirmConvertToPlaylist,
  confirmDeletePlaylist,
  confirmDeleteShelf,
  confirmRemoveFromApp,
} from "./bookshelf-confirmations";
import { toBookBookshelfSettingsItem } from "./bookshelf-settings-model";
import type { BookshelvesSettingsController } from "./bookshelf-settings-types";
import { useServerPlaylists } from "./use-server-playlists";

export const useBookBookshelvesSettings = (): BookshelvesSettingsController => {
  const activeLibraryId = useAuthStore((state) => state.activeLibraryId);
  const activeLibraryUserKey = useAuthStore((state) => state.activeLibraryUserKey);
  const isLocalOnly = useAuthStore((state) => isLocalOnlyAccessMode(selectAccessMode(state)));
  const isOnline = useAuthStore((state) => state.isOnline !== false);
  const bookActions = useDeviceBooksActions();
  const { clearHomeShelf, setHomeShelfItemCount, setHomeShelfOrder, setHomeShelfVisibility } =
    useSettingsActions();
  const { homeScopeKey, shelves } = useHomeShelves();
  const { canCreatePlaylistNamed, refreshPlaylists } = useServerPlaylists();
  const scope = { userKey: activeLibraryUserKey, libraryId: activeLibraryId };
  const activeShelves = useMemo(
    () => shelves.filter((shelf) => !(shelf.kind === "playlist" && shelf.isSuppressed)),
    [shelves],
  );
  const shelfItems = useMemo(() => activeShelves.map(toBookBookshelfSettingsItem), [activeShelves]);
  const suppressedShelves = useMemo(
    () =>
      shelves
        .filter((shelf) => shelf.kind === "playlist")
        .filter((shelf) => shelf.isSuppressed)
        .map((shelf) => ({
          id: shelf.id,
          title: shelf.title,
          itemLabel: shelf.bookIds.length === 1 ? "1 book" : `${shelf.bookIds.length} books`,
          isMissing: false,
        })),
    [shelves],
  );

  const reorderShelves = (orderedShelfIds: string[]) =>
    setHomeShelfOrder(homeScopeKey, [
      ...orderedShelfIds,
      ...suppressedShelves.map((shelf) => shelf.id),
    ]);

  const showAtTop = (shelfId: string) => {
    setHomeShelfVisibility(homeScopeKey, shelfId, true);
    reorderShelves([shelfId, ...activeShelves.map((shelf) => shelf.id)]);
  };

  const convertToPlaylist = async (shelf: HomeCustomShelf) => {
    if (!(await canCreatePlaylistNamed(shelf.title))) return;
    const playlistId = await bookActions.createPlaylistShelf({ name: shelf.title }, scope);
    if (!playlistId) {
      Alert.alert("Unable to convert", "Could not create playlist shelf.");
      return;
    }
    await bookActions.addBooksToPlaylistShelfOptimistic(playlistId, shelf.bookIds, scope);
    setHomeShelfVisibility(homeScopeKey, playlistId, shelf.isVisible);
    setHomeShelfItemCount(homeScopeKey, playlistId, shelf.homeItemCount);
    reorderShelves(activeShelves.map(({ id }) => (id === shelf.id ? playlistId : id)));
    bookActions.deleteCustomShelf(shelf.id, scope);
    clearHomeShelf(homeScopeKey, shelf.id);
  };

  return {
    scopeKey: homeScopeKey,
    shelves: shelfItems,
    suppressedShelves,
    canCreatePlaylist: !isLocalOnly && isOnline,
    refreshPlaylists,
    addShelf: async ({ name, kind }) => {
      if (kind === "playlist" && !(await canCreatePlaylistNamed(name))) return null;
      const shelfId =
        kind === "playlist"
          ? await bookActions.createPlaylistShelf({ name }, scope)
          : bookActions.createCustomShelf(name, scope);
      if (!shelfId) {
        if (kind === "playlist") alertPlaylistNotCreated();
        return null;
      }
      showAtTop(shelfId);
      return shelfId;
    },
    addRemovedPlaylist: (shelfId) => {
      bookActions.restoreSuppressedPlaylist(shelfId, scope);
      showAtTop(shelfId);
    },
    renameShelf: (shelfId, name) => {
      const shelf = activeShelves.find((candidate) => candidate.id === shelfId);
      const nextName = name.trim();
      if (!shelf || !nextName || nextName === shelf.title) return;
      if (shelf.kind === "custom") bookActions.renameCustomShelf(shelfId, nextName, scope);
      if (shelf.kind === "playlist") {
        void bookActions.renamePlaylistShelfOptimistic(shelfId, nextName, scope);
      }
    },
    setHomeItemCount: (shelfId, count) => setHomeShelfItemCount(homeScopeKey, shelfId, count),
    runAction: (shelfId, action) => {
      const shelf = activeShelves.find((candidate) => candidate.id === shelfId);
      if (shelf?.kind === "custom") {
        if (action === "convert") {
          confirmConvertToPlaylist(shelf.title, () => void convertToPlaylist(shelf));
        }
        if (action === "delete") {
          confirmDeleteShelf(shelf.title, () => {
            bookActions.deleteCustomShelf(shelfId, scope);
            clearHomeShelf(homeScopeKey, shelfId);
          });
        }
      }
      if (shelf?.kind === "playlist") {
        if (action === "removeFromApp") {
          confirmRemoveFromApp(shelf.title, () =>
            bookActions.suppressPlaylistShelf(shelfId, scope),
          );
        }
        if (action === "delete") {
          confirmDeletePlaylist(shelf.title, () => {
            clearHomeShelf(homeScopeKey, shelfId);
            void bookActions.deletePlaylistShelfFromServer(shelfId, scope);
          });
        }
      }
    },
    toggleVisibility: (shelfId, nextVisibility) =>
      setHomeShelfVisibility(homeScopeKey, shelfId, nextVisibility),
    reorderShelves,
    restoreSuppressedShelf: (shelfId) => bookActions.restoreSuppressedPlaylist(shelfId, scope),
  };
};
