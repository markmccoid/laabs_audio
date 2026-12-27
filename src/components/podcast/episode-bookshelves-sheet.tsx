import { useAuthStore } from "@/auth/auth-store";
import {
  BookshelfPickerView,
  type BookshelfPickerItem,
} from "@/components/settings/bookshelves/bookshelf-picker-view";
import { toSyncStatus } from "@/components/settings/bookshelves/bookshelf-settings-model";
import { usePodcastHomeShelves } from "@/hooks/use-podcast-home-shelves";
import { episodeIdentityKey } from "@/podcast/episode-identity";
import { selectPodcastShelfMembershipOptions } from "@/podcast/podcast-shelf-membership";
import {
  queuePodcastPlaylistOperation,
  replayPendingPodcastPlaylistOperations,
} from "@/podcast/podcast-playlist-sync";
import type { PodcastShelfEpisodeSnapshot } from "@/podcast/podcast-shelf-types";
import { usePodcastShelvesStore } from "@/store/podcast-shelves-store";
import { useLocalSearchParams } from "expo-router";

const param = (value: string | string[] | undefined) =>
  Array.isArray(value) ? value[0] : value;

export const EpisodeBookshelvesSheet = () => {
  const params = useLocalSearchParams<{
    libraryItemId?: string | string[];
    episodeId?: string | string[];
    episodeTitle?: string | string[];
    podcastTitle?: string | string[];
    coverUri?: string | string[];
    durationSeconds?: string | string[];
    publishedAt?: string | string[];
  }>();
  const identity = {
    libraryItemId: param(params.libraryItemId) ?? "",
    episodeId: param(params.episodeId) ?? "",
  };
  const key = episodeIdentityKey(identity);
  const { allShelves, scope } = usePodcastHomeShelves();
  const isOnline = useAuthStore((state) => state.isOnline !== false);
  const actions = usePodcastShelvesStore((state) => state.actions);
  const snapshot: PodcastShelfEpisodeSnapshot = {
    ...identity,
    title: param(params.episodeTitle)?.trim() || "Episode",
    podcastTitle: param(params.podcastTitle)?.trim() || "Podcast",
    cover: param(params.coverUri)?.trim() || null,
    coverFull: param(params.coverUri)?.trim() || null,
    durationSeconds: Math.max(0, Number(param(params.durationSeconds)) || 0),
    publishedAt: Number.isFinite(Number(param(params.publishedAt)))
      ? Number(param(params.publishedAt))
      : null,
  };
  const destinations = selectPodcastShelfMembershipOptions(
    allShelves,
    identity,
  );

  const toggle = (option: (typeof destinations)[number]) => {
    if (!scope || !key) return;
    const { shelf, isMember } = option;
    if (isMember) {
      actions.removeEpisodeFromShelf(shelf.id, identity, scope);
    } else {
      actions.addEpisodeToShelf(shelf.id, snapshot, scope);
    }
    if (shelf.kind === "playlistEpisode") {
      queuePodcastPlaylistOperation(
        {
          type: isMember ? "removeEpisodes" : "addEpisodes",
          shelfId: shelf.id,
          absPlaylistId: shelf.absPlaylistId,
          payload: {
            episodes: [identity],
          },
        },
        scope,
      );
      if (isOnline) void replayPendingPodcastPlaylistOperations(scope);
    }
  };

  const pickerItems = destinations.map<BookshelfPickerItem>(
    ({ shelf, isMember, isHiddenFromHome }) => ({
      id: shelf.id,
      title: shelf.title,
      kindTone: shelf.kind === "playlistEpisode" ? "playlist" : "custom",
      detail: shelf.episodeKeys.length === 1 ? "1 episode" : `${shelf.episodeKeys.length} episodes`,
      placement: isHiddenFromHome ? "notOnHome" : "onHome",
      syncStatus: shelf.kind === "playlistEpisode" ? toSyncStatus(shelf.syncState) : null,
      isSelected: isMember,
      isDisabled: !scope || !key,
    }),
  );

  return (
    <BookshelfPickerView
      shelves={pickerItems}
      emptyMessage="No Episode Shelves yet."
      onToggle={(shelfId) => {
        const option = destinations.find(({ shelf }) => shelf.id === shelfId);
        if (option) toggle(option);
      }}
    />
  );
};
