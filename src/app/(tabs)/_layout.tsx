import { MiniPlayerBottomAccessory } from "@/components/main-player/mini-player-bottom-accessory";
import { useCachedBookSummary } from "@/hooks/abs-data-hooks";
import { isImportedAudiobookId } from "@/imported/imported-audiobook-identity";
import { resolveImportedCoverUri, useImportedBookRecord } from "@/imported/use-imported-books";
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
  const bookLibraryItemId = !isEpisodePlayback ? miniPlayerLibraryItemId || undefined : undefined;
  const localCoverUri = useDeviceBooksStore((state) =>
    bookLibraryItemId
      ? resolveStoredDownloadCoverUri(state.downloadedBookData[bookLibraryItemId])
      : null,
  );
  const downloadedDetails = useDeviceBooksStore((state) =>
    bookLibraryItemId ? state.downloadedDetailsById[bookLibraryItemId] : undefined,
  );
  const importedRecord = useImportedBookRecord(
    bookLibraryItemId && isImportedAudiobookId(bookLibraryItemId) ? bookLibraryItemId : null,
  );
  const importedCoverUri = importedRecord ? resolveImportedCoverUri(importedRecord) : null;
  // Local-only (SQLite summary + downloads + imported): this layout is always mounted, and a
  // network item-details fetch here would compete with the stream at the moment it starts.
  const currentBook = useCachedBookSummary(bookLibraryItemId);
  // Fallbacks from the loaded queue for books with no SQLite summary. Only a local cover
  // is used; CoverImage already builds a thumb URL from the item id for remote books.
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
  const downloadedTitle = downloadedDetails?.media?.metadata?.title;
  const downloadedAuthor =
    downloadedDetails?.media?.metadata?.authorName ??
    downloadedDetails?.media?.metadata?.authors
      ?.map((entry) => entry.name)
      .filter(Boolean)
      .join(", ");
  const title = isEpisodePlayback
    ? (playerDisplayMedia.displayTitle ?? "Episode")
    : (currentBook?.title ?? importedRecord?.title ?? downloadedTitle ?? playerDisplayMedia.displayTitle);
  const author = isEpisodePlayback
    ? (playerDisplayMedia.displaySecondaryTitle ?? "Podcast")
    : (currentBook?.author ?? importedRecord?.author ?? downloadedAuthor ?? queueAuthor);
  const coverUri = isEpisodePlayback
    ? undefined
    : (currentBook?.cover ?? importedCoverUri ?? queueLocalArtworkUri);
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
