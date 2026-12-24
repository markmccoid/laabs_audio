import { isImportedAudiobookId } from "../imported/imported-audiobook-identity";
import { hasUnsyncedListening } from "../player/listening-position-policy";
import { playbackStore } from "../player/playback-store";
import {
  getEpisodeProgressSyncIntent,
  recordEpisodeProgressSyncIntent,
} from "../podcast/episode-progress-intent-store";
import { nativeListeningPosition } from "./native-listening-position";
import {
  clearSyncedProgressSyncIntent,
  getPendingProgressSyncIntent,
  recordProgressSyncIntent,
} from "./progress-sync-intent-store";

const SAME_POSITION_SECONDS = 1;

/**
 * Queue the last loaded book's or episode's saved position when the server has not received it.
 * Call before sending the queues. The queues miss listening since their last entry when the app is
 * killed while playing offline, and seeks made while paused offline; the ledger has both.
 *
 * Only the last loaded item can be missed: leaving an item queues its position.
 * Never throws: the existing queues must still be sent.
 */
export const queueUnsyncedListening = async (userKey: string): Promise<void> => {
  try {
    const { libraryItemId, episodeId, ownerId, playbackState } = playbackStore.getState();
    if (!libraryItemId || isImportedAudiobookId(libraryItemId)) return;
    if (ownerId && ownerId !== userKey) return;
    // Regular syncs are about to send a newer position than the one read here.
    if (playbackState === "playing") return;
    if (nativeListeningPosition.capability() !== "native") return;

    const record = await nativeListeningPosition.get({ ownerId: userKey, libraryItemId, episodeId });
    // Records without a change mark come from builds that also marked mere loads as unsynced.
    // Those may still win when played, but must not be sent on their own.
    if (!record || record.evidenceSequence == null || !hasUnsyncedListening(record)) return;

    const currentTimeSeconds = record.positionMs / 1000;
    const isQueued = (queued: { seconds: number; isFinished: boolean } | null) =>
      Boolean(queued) &&
      queued!.isFinished === record.isFinished &&
      Math.abs(queued!.seconds - currentTimeSeconds) < SAME_POSITION_SECONDS;
    const { bookTitle, secondaryTitle } = playbackStore.getState();
    const progress = {
      libraryItemId,
      currentTimeSeconds,
      durationSeconds: record.durationMs / 1000,
      isFinished: record.isFinished,
      userKey,
      trigger: "native_checkpoint_restore",
      title: bookTitle,
    };

    if (episodeId) {
      const queued = getEpisodeProgressSyncIntent(libraryItemId, episodeId, userKey);
      if (isQueued(queued && { seconds: queued.currentTimeSeconds, isFinished: queued.isFinished })) return;
      recordEpisodeProgressSyncIntent({ ...progress, episodeId, podcastTitle: secondaryTitle });
      return;
    }

    const queued = getPendingProgressSyncIntent(libraryItemId, userKey);
    // The book queue drops a zero it cannot tell from a failed load. This one is a real seek or
    // restart, so replace the older entry, even one already at zero, and say so.
    const isAtStart = !record.isFinished && currentTimeSeconds < 1;
    if (isQueued(queued && { seconds: queued.currentTime, isFinished: queued.isFinished }) &&
        (!isAtStart || queued?.intentKind === "mark_unread")) return;
    if (isAtStart && queued) {
      clearSyncedProgressSyncIntent({ libraryItemId, userKey, syncedThroughUpdatedAt: queued.updatedAt });
    }
    recordProgressSyncIntent({ ...progress, ...(isAtStart ? { intentKind: "mark_unread" as const } : {}) });
  } catch (error) {
    if (__DEV__) console.warn("[queue-unsynced-listening] failed", error);
  }
};
