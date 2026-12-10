import { MiniPlayerBottomAccessory } from "@/components/main-player/mini-player-bottom-accessory";
import { useCachedBookSummary } from "@/hooks/abs-data-hooks";
import { usePlaybackStore, usePlayerDisplayMedia } from "@/player";
import { resolveStoredDownloadCoverUri, useDeviceBooksStore } from "@/store/device-books-store";
import { useThemeColors } from "@/theme/use-app-theme";
import { requestPlaybackToggleForIdentity } from "@/player/request-playback-toggle";
import { showPlaybackError } from "@/player/show-playback-error";
import { NativeTabs } from "expo-router/unstable-native-tabs";

export default function TabLayout() {
  const playerDisplayMedia = usePlayerDisplayMedia();
  const miniPlayerLibraryItemId = playerDisplayMedia.displayLibraryItemId;
  const playbackError = usePlaybackStore((state) => state.error);
  const isEpisodePlayback = playerDisplayMedia.isEpisodePlayback;
  const localCoverUri = useDeviceBooksStore((state) =>
    !isEpisodePlayback && miniPlayerLibraryItemId
      ? resolveStoredDownloadCoverUri(state.downloadedBookData[miniPlayerLibraryItemId])
      : null,
  );
  // Local-only (SQLite summary + downloads): this layout is always mounted, and a network
  // item-details fetch here would compete with the stream at exactly the moment it starts.
  const currentBook = useCachedBookSummary(
    isEpisodePlayback ? undefined : miniPlayerLibraryItemId || undefined,
  );
  // Fallbacks from the loaded queue for books with no SQLite summary (Imported
  // Audiobooks, downloaded-only mode). Only a local cover is used; the remote one is
  // the Now Playing URL, and CoverImage already builds a thumb from the item id.
  const queueAuthor = usePlaybackStore((state) =>
    state.libraryItemId === miniPlayerLibraryItemId ? state.queue[0]?.author : undefined,
  );
  const queueLocalArtworkUri = usePlaybackStore((state) => {
    const artworkUri = state.libraryItemId === miniPlayerLibraryItemId ? state.queue[0]?.artworkUri : undefined;
    return artworkUri?.startsWith("file:") ? artworkUri : undefined;
  });
  const themeColors = useThemeColors();
  const hasLoadedMedia = playerDisplayMedia.hasLoadedMedia;
  const shouldShowMiniPlayer = hasLoadedMedia || playerDisplayMedia.isPlaybackStartAttempt ||
    Boolean(playbackError && miniPlayerLibraryItemId);
  const title = isEpisodePlayback
    ? (playerDisplayMedia.displayTitle ?? "Episode")
    : (currentBook?.title ?? playerDisplayMedia.displayTitle);
  const author = isEpisodePlayback
    ? (playerDisplayMedia.displaySecondaryTitle ?? "Podcast")
    : (currentBook?.author ?? queueAuthor);
  const coverUri = isEpisodePlayback ? undefined : (currentBook?.coverFull ?? queueLocalArtworkUri);
  const handleToggle = async () => {
    try {
      await requestPlaybackToggleForIdentity({ libraryItemId: miniPlayerLibraryItemId,
        episodeId: playerDisplayMedia.displayEpisodeId });
    } catch (error) {
      showPlaybackError(error);
    }
  };

  return (
    <NativeTabs
      minimizeBehavior="onScrollDown"
      backgroundColor={themeColors.surface}
      tintColor={themeColors.accent}
      iconColor={{ default: themeColors.textMuted, selected: themeColors.accent }}
      labelStyle={{
        default: { color: themeColors.textMuted },
        selected: { color: themeColors.accent, fontWeight: "600" },
      }}
    >
      <NativeTabs.Trigger name="(home)">
        <NativeTabs.Trigger.Label>Home</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="house.fill" md="home" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="library">
        <NativeTabs.Trigger.Label>Lists</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="books.vertical.fill" md="library_books" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="settings">
        <NativeTabs.Trigger.Icon sf="gear" md="settings" />
        <NativeTabs.Trigger.Label>Settings</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      {/* expo-router's `role` only sets screens' `systemItem` (the magnifier icon). The native
          UISearchTab needs screens' own `ios.role`, and iOS 27 only gives it the detached
          trailing slot + tab-bar search field while `automaticallyActivatesSearch` is on. */}
      <NativeTabs.Trigger
        name="search"
        role="search"
        unstable_nativeProps={{ ios: { role: "search", automaticallyActivatesSearch: true } }}
      >
        <NativeTabs.Trigger.Label>Search</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>

      {shouldShowMiniPlayer && (
        <NativeTabs.BottomAccessory>
          <MiniPlayerBottomAccessory
            author={author}
            coverUri={coverUri}
            isEpisodePlayback={isEpisodePlayback}
            libraryItemId={miniPlayerLibraryItemId}
            episodeId={playerDisplayMedia.displayEpisodeId}
            localCoverUri={localCoverUri}
            themeColors={themeColors}
            title={title}
            onToggle={handleToggle}
          />
        </NativeTabs.BottomAccessory>
      )}
    </NativeTabs>
  );
}
