import { playlistsApi, type PlaylistSummary } from "@/api/playlists-api";
import { useAuthStore } from "@/auth/auth-store";
import { usePodcastHomeShelves } from "@/hooks/use-podcast-home-shelves";
import { orderPodcastShelfItems } from "@/podcast/podcast-home-shelves";
import {
  queuePodcastPlaylistOperation,
  reconcilePodcastPlaylists,
  replayPendingPodcastPlaylistOperations,
} from "@/podcast/podcast-playlist-sync";
import {
  selectPodcastPlaylistShelves,
  selectSuppressedPodcastPlaylistIds,
  usePodcastShelvesStore,
} from "@/store/podcast-shelves-store";
import { useSettingsActions, useSettingsStore } from "@/store/settings-store";
import { useMemo } from "react";
import { Alert } from "react-native";
import {
  alertPlaylistNotCreated,
  confirmConvertToPlaylist,
  confirmDeletePlaylist,
  confirmDeleteShelf,
  confirmRemoveFromApp,
  confirmRemoveMissingShelf,
} from "./bookshelf-confirmations";
import { isMissingPlaylist } from "./bookshelf-kinds";
import {
  toMissingPodcastPlaylistSettingsItem,
  toPodcastBookshelfSettingsItem,
} from "./bookshelf-settings-model";
import type {
  BookshelfSettingsItem,
  BookshelvesSettingsController,
} from "./bookshelf-settings-types";
import { useServerPlaylists } from "./use-server-playlists";

export const usePodcastBookshelvesSettings = (): BookshelvesSettingsController => {
  const { allShelves, scope, scopeKey } = usePodcastHomeShelves();
  const { addLoadedPlaylist, canCreatePlaylistNamed, refreshPlaylists } = useServerPlaylists();
  const status = useAuthStore((state) => state.status);
  const isOnline = useAuthStore((state) => state.isOnline !== false);
  const actions = usePodcastShelvesStore((state) => state.actions);
  const playlistShelves = usePodcastShelvesStore((state) =>
    selectPodcastPlaylistShelves(state, scopeKey),
  );
  const suppressedIds = usePodcastShelvesStore((state) =>
    selectSuppressedPodcastPlaylistIds(state, scopeKey),
  );
  const shelfSettingsById = useSettingsStore((state) =>
    scopeKey ? (state.homeShelvesByScope[scopeKey]?.shelfSettingsById ?? {}) : {},
  );
  const storedOrder = useSettingsStore((state) =>
    scopeKey ? (state.homeShelvesByScope[scopeKey]?.shelfOrder ?? []) : [],
  );
  const { clearHomeShelf, setHomeShelfItemCount, setHomeShelfOrder, setHomeShelfVisibility } =
    useSettingsActions();
  const suppressedSet = useMemo(() => new Set(suppressedIds), [suppressedIds]);
  const missingShelves = useMemo(
    () => playlistShelves.filter((shelf) => shelf.syncState === "missing"),
    [playlistShelves],
  );
  const activeItems = useMemo(
    () =>
      orderPodcastShelfItems(
        [
          ...allShelves
            .filter((shelf) => !(shelf.kind === "playlistEpisode" && suppressedSet.has(shelf.id)))
            .map(toPodcastBookshelfSettingsItem),
          ...missingShelves
            .filter((shelf) => !suppressedSet.has(shelf.id))
            .map((shelf) =>
              toMissingPodcastPlaylistSettingsItem(shelf, shelfSettingsById[shelf.id]),
            ),
        ],
        storedOrder,
      ),
    [allShelves, missingShelves, shelfSettingsById, storedOrder, suppressedSet],
  );
  const suppressedShelves = useMemo(
    () =>
      playlistShelves
        .filter((shelf) => suppressedSet.has(shelf.id))
        .map((shelf) => ({
          id: shelf.id,
          title: shelf.name,
          itemLabel:
            shelf.episodeKeys.length === 1 ? "1 episode" : `${shelf.episodeKeys.length} episodes`,
          isMissing: shelf.syncState === "missing",
        })),
    [playlistShelves, suppressedSet],
  );
  const canCreatePlaylist = Boolean(scope && status === "authenticated" && isOnline);

  const reorderShelves = (orderedShelfIds: string[]) =>
    setHomeShelfOrder(scopeKey, [
      ...orderedShelfIds,
      ...suppressedShelves.map((shelf) => shelf.id),
    ]);

  const showAtTop = (shelfId: string) => {
    setHomeShelfVisibility(scopeKey, shelfId, true);
    reorderShelves([shelfId, ...activeItems.map((shelf) => shelf.id)]);
  };

  const createPlaylist = async (name: string) => {
    if (!scope || !canCreatePlaylist) return null;
    try {
      const created = await playlistsApi.createEpisodePlaylist({
        libraryId: scope.libraryId,
        name,
        items: [],
      });
      if (!created) return null;
      reconcilePodcastPlaylists([created], scope, Date.now(), false);
      addLoadedPlaylist(created);
      return `playlist:${created.id}`;
    } catch {
      return null;
    }
  };

  const convertToPlaylist = async (shelf: BookshelfSettingsItem) => {
    if (!scope || !(await canCreatePlaylistNamed(shelf.title))) return;
    const createdPlaylists: PlaylistSummary[] = [];
    const playlistId = await actions.convertDeviceShelfToPlaylist(
      shelf.id,
      async ({ name, episodes }) => {
        const created = await playlistsApi.createEpisodePlaylist({
          libraryId: scope.libraryId,
          name,
          items: episodes.map(({ libraryItemId, episodeId }) => ({ libraryItemId, episodeId })),
        });
        if (!created) throw new Error("Playlist creation failed");
        createdPlaylists.push(created);
        return {
          absPlaylistId: created.id,
          name: created.name,
          description: created.description,
          createdAt: created.createdAt,
          updatedAt: created.updatedAt,
        };
      },
      scope,
    );
    if (!playlistId) {
      Alert.alert("Unable to convert", "Could not create playlist shelf.");
      return;
    }
    createdPlaylists.forEach(addLoadedPlaylist);
    setHomeShelfVisibility(scopeKey, playlistId, shelf.isVisible);
    setHomeShelfItemCount(scopeKey, playlistId, shelf.homeItemCount);
    reorderShelves(activeItems.map(({ id }) => (id === shelf.id ? playlistId : id)));
    clearHomeShelf(scopeKey, shelf.id);
  };

  const queuePlaylistOperation = (
    shelfId: string,
    operation: { type: "rename"; payload: { name: string } } | { type: "delete"; payload: object },
  ) => {
    const absPlaylistId = playlistShelves.find((shelf) => shelf.id === shelfId)?.absPlaylistId;
    if (!scope || !absPlaylistId) return;
    queuePodcastPlaylistOperation({ ...operation, shelfId, absPlaylistId }, scope);
    if (isOnline) void replayPendingPodcastPlaylistOperations(scope);
  };

  return {
    scopeKey,
    shelves: activeItems,
    suppressedShelves,
    canCreatePlaylist,
    refreshPlaylists,
    addShelf: async ({ name, kind }) => {
      if (!scope) return null;
      if (kind === "playlist" && !(await canCreatePlaylistNamed(name))) return null;
      const shelfId =
        kind === "playlist" ? await createPlaylist(name) : actions.createDeviceShelf(name, scope);
      if (!shelfId) {
        if (kind === "playlist") alertPlaylistNotCreated();
        return null;
      }
      showAtTop(shelfId);
      return shelfId;
    },
    addRemovedPlaylist: (shelfId) => {
      if (!scope) return;
      actions.restorePlaylistShelf(shelfId, scope);
      showAtTop(shelfId);
    },
    renameShelf: (shelfId, name) => {
      const shelf = activeItems.find((candidate) => candidate.id === shelfId);
      const nextName = name.trim();
      if (!scope || !shelf || !nextName || nextName === shelf.title) return;
      actions.renameShelf(shelfId, nextName, scope);
      if (shelf.kindTone === "playlist") {
        queuePlaylistOperation(shelfId, { type: "rename", payload: { name: nextName } });
      }
    },
    setHomeItemCount: (shelfId, count) => setHomeShelfItemCount(scopeKey, shelfId, count),
    runAction: (shelfId, action) => {
      const shelf = activeItems.find((candidate) => candidate.id === shelfId);
      if (!scope || !shelf) return;
      const deleteLocally = () => {
        actions.deleteShelf(shelfId, scope);
        clearHomeShelf(scopeKey, shelfId);
      };
      if (action === "convert") {
        confirmConvertToPlaylist(shelf.title, () => void convertToPlaylist(shelf));
      } else if (action === "removeFromApp") {
        confirmRemoveFromApp(shelf.title, () => actions.suppressPlaylistShelf(shelfId, scope));
      } else if (isMissingPlaylist(shelf)) {
        confirmRemoveMissingShelf(shelf.title, deleteLocally);
      } else if (shelf.kindTone === "playlist") {
        confirmDeletePlaylist(shelf.title, () => {
          queuePlaylistOperation(shelfId, { type: "delete", payload: {} });
          clearHomeShelf(scopeKey, shelfId);
        });
      } else {
        confirmDeleteShelf(shelf.title, deleteLocally);
      }
    },
    toggleVisibility: (shelfId, nextVisibility) =>
      setHomeShelfVisibility(scopeKey, shelfId, nextVisibility),
    reorderShelves,
    restoreSuppressedShelf: (shelfId) => {
      if (scope) actions.restorePlaylistShelf(shelfId, scope);
    },
  };
};
