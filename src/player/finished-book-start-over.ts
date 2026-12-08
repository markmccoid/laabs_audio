import { Alert } from "react-native";
import { authStore } from "@/auth/auth-store";
import { createEmptyUserServerState, type UserServerState } from "@/api/me-api";
import { displayedListeningPositionStore } from "@/progress/displayed-listening-position";
import { queryClient } from "@/query/query-client";
import { queryKeys } from "@/query/query-keys";
import { isAtListeningEnd } from "./listening-position-policy";
import { playbackStore } from "./playback-store";

/**
 * Synchronous, tap-time check: would pressing Play resume this audiobook at its end?
 * Kept synchronous so ordinary Play/Pause taps are dispatched without waiting.
 */
export const isAudiobookFinishedAtTapTime = (libraryItemId: string): boolean => {
  const playback = playbackStore.getState();
  if (playback.libraryItemId === libraryItemId && !playback.episodeId) {
    if (playback.playbackState === "ended") return true;
    // A loaded book's own position is authoritative over cached progress.
    if (playback.durationMs > 0) return isAtListeningEnd(playback);
  }

  const displayed = displayedListeningPositionStore.getState().byLibraryItemId[libraryItemId];
  if (displayed) return displayed.isFinished || isAtListeningEnd(displayed);

  const userKey = authStore.getState().activeLibraryUserKey;
  if (!userKey) return false;
  const progress = (queryClient.getQueryData<UserServerState>(queryKeys.userServerState(userKey)) ??
    createEmptyUserServerState(userKey)).progressByLibraryItemId[libraryItemId];
  return Boolean(progress?.isFinished);
};

/** Resolves true when the listener chooses to start the finished book over. */
export const confirmStartOverFinishedBook = (title?: string | null): Promise<boolean> =>
  new Promise((resolve) => {
    Alert.alert(
      "Book Finished",
      title ? `You've finished "${title}". Start over from the beginning?` : "You've finished this book. Start over from the beginning?",
      [
        { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
        { text: "Start Over", onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
