import { isAudiobookFinishedAtTapTime } from "./finished-book-start-over";
import type { PlaybackStoreState } from "./playback-store";
import { selectPlayerDisplayMedia } from "./player-display-media";

/**
 * The item Up Next shows as playing. The player keeps a finished book as its last one, and loads it
 * again at launch, but its turn is over.
 */
export const selectUpNextNowPlayingId = (state: PlaybackStoreState): string | null => {
  const { displayLibraryItemId, isPlaybackStartAttempt, isEpisodePlayback } =
    selectPlayerDisplayMedia(state);
  if (!displayLibraryItemId) return null;
  if (isPlaybackStartAttempt) return displayLibraryItemId;
  if (state.playbackState === "ended") return null;
  return !isEpisodePlayback && isAudiobookFinishedAtTapTime(displayLibraryItemId)
    ? null
    : displayLibraryItemId;
};

/** The same, when it is a book: an episode never hides a book in the list. */
export const selectUpNextNowPlayingBookId = (state: PlaybackStoreState) =>
  selectPlayerDisplayMedia(state).isEpisodePlayback ? null : selectUpNextNowPlayingId(state);
