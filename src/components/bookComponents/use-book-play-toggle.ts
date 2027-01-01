import { useAuthStore } from "@/auth/auth-store";
import { canUseAudiobookshelfServer } from "@/auth/server-connection";
import { isImportedAudiobookId } from "@/imported/imported-audiobook-identity";
import { useOpenPlayer } from "@/navigation/use-open-player";
import { playbackStore, usePlaybackStore } from "@/player";
import { watchBookPlaybackStart } from "@/player/book-playback-start-watcher";
import {
  isPlaybackControlTarget,
  resolvePlaybackControls,
} from "@/player/playback-controls-policy";
import { requestPlaybackToggleForIdentity } from "@/player/request-playback-toggle";
import { showPlaybackError } from "@/player/show-playback-error";
import { usePlaybackControls } from "@/player/use-playback-controls";
import { selectHasPlayableBookDownload, useDeviceBooksStore } from "@/store/device-books-store";
import { useImportedBooksStore } from "@/store/imported-books-store";

/** Play and pause for one book page: whether it can start now, and what a tap does. */
export const useBookPlayToggle = ({
  libraryItemId,
  openPlayerOnPlaybackStart,
}: {
  libraryItemId: string | undefined;
  openPlayerOnPlaybackStart: boolean;
}) => {
  const isOnline = useAuthStore((state) => state.isOnline);
  const serverConnectionStatus = useAuthStore((state) => state.serverConnectionStatus);
  const playbackError = usePlaybackStore((state) => state.error);
  const currentLibraryItemId = usePlaybackStore((state) => state.libraryItemId);
  const currentEpisodeId = usePlaybackStore((state) => state.episodeId);
  const isDownloaded = useDeviceBooksStore((state) => {
    if (!libraryItemId) return false;
    return selectHasPlayableBookDownload(state, libraryItemId);
  });
  const isImportedPlayable = useImportedBooksStore((state) =>
    isImportedAudiobookId(libraryItemId)
      ? Boolean(state.importedBooksById[libraryItemId]?.audioPresent)
      : false,
  );

  const canUseServer = canUseAudiobookshelfServer({
    isOnline,
    serverConnectionStatus,
  });
  const isBookActive =
    Boolean(libraryItemId) && currentLibraryItemId === libraryItemId && !currentEpisodeId;
  const canStart = isImportedAudiobookId(libraryItemId)
    ? isImportedPlayable
    : canUseServer || isDownloaded || Boolean(isBookActive && playbackError);
  const { canToggle, action } = usePlaybackControls({ libraryItemId }, canStart);

  const openPlayer = useOpenPlayer();

  const handleTogglePlay = async () => {
    if (!libraryItemId) return;
    const state = playbackStore.getState();
    const isTarget = isPlaybackControlTarget(state, { libraryItemId });
    const tappedAction = resolvePlaybackControls({
      hasIdentity: true,
      isTarget,
      requestedPlaybackState: state.requestedPlaybackState,
      isPlaying: isTarget && state.playbackState === "playing",
    }).action;
    const stopWatchingStart =
      openPlayerOnPlaybackStart && tappedAction === "play"
        ? watchBookPlaybackStart(libraryItemId, openPlayer)
        : null;
    try {
      await requestPlaybackToggleForIdentity({ libraryItemId }, canStart);
    } catch (error) {
      showPlaybackError(error);
    } finally {
      stopWatchingStart?.();
    }
  };

  return { action, canToggle, handleTogglePlay };
};
