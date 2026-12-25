import { createEmptyUserServerState, type UserBookProgress, type UserServerState } from "../api/me-api";
import { recordResumeSnapshotForOwner } from "../carplay/carplay-resume-snapshot-store";
import { upsertShadowServerProgressProjection } from "../data/sqlite/server-progress-projection";
import { isImportedAudiobookId } from "../imported/imported-audiobook-identity";
import { queryClient } from "../query/query-client";
import { queryKeys } from "../query/query-keys";
import { invalidateSqliteOverlayProjections } from "../query/sqlite-invalidation";

/**
 * Update every device copy of a book's server progress. Resume Resolution takes the furthest of
 * these copies, so one left behind after a seek back would bring the old position back.
 */
export const updateServerProgressCache = (
  userKey: string | null,
  payload: {
    libraryItemId: string;
    currentTimeSeconds: number;
    durationSeconds: number;
    isFinished: boolean;
  },
  /** Whose position this is. Differs from `userKey` when signed out, and for Imported Audiobooks. */
  listenerKey: string | null = userKey,
) => {
  recordResumeSnapshotForOwner(
    {
      libraryItemId: payload.libraryItemId,
      currentTimeSeconds: payload.currentTimeSeconds,
      durationSeconds: payload.durationSeconds,
      isFinished: payload.isFinished,
      updatedAt: Date.now(),
    },
    listenerKey,
  );

  // The user server state cache mirrors Audiobookshelf; Imported Audiobooks are never in it.
  if (!userKey || isImportedAudiobookId(payload.libraryItemId)) return;

  const previousState = queryClient.getQueryData<UserServerState>(
    queryKeys.userServerState(userKey),
  );
  const previousProgress = previousState?.progressByLibraryItemId[payload.libraryItemId];
  const now = Date.now();
  const resolvedDuration =
    payload.durationSeconds > 0 ? payload.durationSeconds : (previousProgress?.duration ?? 0);
  const progressPercent =
    resolvedDuration > 0
      ? Math.max(0, Math.min(1, payload.currentTimeSeconds / resolvedDuration))
      : (previousProgress?.progressPercent ?? 0);

  const nextProgress: UserBookProgress = {
    progressId: previousProgress?.progressId ?? `${payload.libraryItemId}:local`,
    libraryItemId: payload.libraryItemId,
    mediaItemId: previousProgress?.mediaItemId,
    duration: resolvedDuration,
    progressPercent,
    currentTime: payload.currentTimeSeconds,
    isFinished: payload.isFinished,
    hideFromContinueListening: previousProgress?.hideFromContinueListening ?? false,
    startedAt: previousProgress?.startedAt ?? now,
    finishedAt: payload.isFinished ? (previousProgress?.finishedAt ?? now) : null,
    lastUpdate: now,
  };

  queryClient.setQueryData<UserServerState>(queryKeys.userServerState(userKey), (oldState) => {
    const nextState = oldState ?? createEmptyUserServerState(userKey);
    return {
      ...nextState,
      progressByLibraryItemId: {
        ...nextState.progressByLibraryItemId,
        [payload.libraryItemId]: nextProgress,
      },
    };
  });

  upsertShadowServerProgressProjection(userKey, nextProgress, { markPlayed: true })
    .then(() => {
      invalidateSqliteOverlayProjections(queryClient);
    })
    .catch((error) => {
      if (__DEV__) {
        console.warn("[sqlite-progress] Unable to upsert server progress projection", error);
      }
    });
};
