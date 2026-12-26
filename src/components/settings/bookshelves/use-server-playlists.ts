import type { PlaylistSummary } from "@/api/playlists-api";
import { useAuthStore } from "@/auth/auth-store";
import { isSameShelfName } from "@/library/shelf-names";
import { queryKeys } from "@/query/query-keys";
import { useQueryClient } from "@tanstack/react-query";
import { alertPlaylistExists, alertPlaylistNotCreated } from "./bookshelf-confirmations";

/** The library's playlists as the server has them now, not as they were last loaded. */
export const useServerPlaylists = () => {
  const queryClient = useQueryClient();
  const libraryId = useAuthStore((state) => state.activeLibraryId);
  const userKey = useAuthStore((state) => state.activeLibraryUserKey);
  const queryKey = queryKeys.libraryPlaylists(userKey, libraryId);

  /** Null if the server can't be reached. */
  const refreshPlaylists = async () => {
    try {
      await queryClient.refetchQueries({ queryKey, exact: true }, { throwOnError: true });
      return queryClient.getQueryData<PlaylistSummary[]>(queryKey) ?? null;
    } catch {
      return null;
    }
  };

  return {
    refreshPlaylists,
    /** Audiobookshelf allows playlists with the same name, so this has to look first. */
    canCreatePlaylistNamed: async (name: string) => {
      const playlists = await refreshPlaylists();
      if (!playlists) {
        alertPlaylistNotCreated();
        return false;
      }
      const existing = playlists.find((playlist) => isSameShelfName(playlist.name, name));
      if (existing) alertPlaylistExists(existing.name);
      return !existing;
    },
    /** Without this, the next look at the loaded playlists would take a new one for missing. */
    addLoadedPlaylist: (created: PlaylistSummary) =>
      queryClient.setQueryData<PlaylistSummary[]>(queryKey, (current) =>
        current ? [...current.filter(({ id }) => id !== created.id), created] : current,
      ),
  };
};
