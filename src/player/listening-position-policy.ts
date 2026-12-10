/** Ordering checks are independent from transport state and position filtering. */
export type ListeningPositionOrder = {
  playbackGeneration?: number | null;
  positionRevision?: number | null;
  positionSequence?: number | null;
};

export const isStaleListeningPositionEvent = (
  current: ListeningPositionOrder,
  incoming: ListeningPositionOrder,
) => {
  if (current.playbackGeneration != null && incoming.playbackGeneration != null) {
    if (incoming.playbackGeneration !== current.playbackGeneration) {
      return incoming.playbackGeneration < current.playbackGeneration;
    }
  }
  if (current.positionRevision != null && incoming.positionRevision != null) {
    if (incoming.positionRevision !== current.positionRevision) {
      return incoming.positionRevision < current.positionRevision;
    }
  }
  return current.positionSequence != null && incoming.positionSequence != null &&
    incoming.positionSequence < current.positionSequence;
};

export const resolveConfirmedLoadPosition = (
  result: { positionMs: number } | void,
  requestedPositionMs: number,
) => result && Number.isFinite(result.positionMs)
  ? Math.max(0, result.positionMs)
  : Math.max(0, requestedPositionMs);

export const resolvePendingMarkUnreadPositionMs = (
  nativeResume: { committedAt: number } | null | undefined,
  intent: { intentKind?: string | null; updatedAt: number } | null | undefined,
) =>
  nativeResume && intent?.intentKind === "mark_unread" && intent.updatedAt > nativeResume.committedAt
    ? 0
    : null;

/**
 * True when resolveNativeResumePosition will not consult the fallback (server/cache)
 * position at all, so a load need not wait for fresh server progress.
 */
export const nativeResumeOverridesServer = (
  nativeResume: { sequence: number; syncedThroughSequence: number } | null | undefined,
  pendingExplicitPositionMs?: number | null,
) =>
  Boolean(nativeResume) &&
  (pendingExplicitPositionMs != null || nativeResume!.sequence > nativeResume!.syncedThroughSequence);

export const resolveNativeResumePosition = (payload: {
  fallbackPositionMs: number;
  nativePositionMs: number;
  nativeSequence: number;
  syncedThroughSequence: number;
  pendingExplicitPositionMs?: number | null;
}) => {
  if (
    nativeResumeOverridesServer(
      { sequence: payload.nativeSequence, syncedThroughSequence: payload.syncedThroughSequence },
      payload.pendingExplicitPositionMs,
    )
  ) {
    // Explicit user intent must not be defeated by a historical high-water mark.
    return payload.pendingExplicitPositionMs ?? payload.nativePositionMs;
  }
  return Math.max(payload.fallbackPositionMs, payload.nativePositionMs);
};

/** Within this of the end a Listening Position counts as finished (the player's isFinished rule). */
export const LISTENING_END_TOLERANCE_MS = 3000;

/** True when resuming would start with no audio left to play. */
export const isAtListeningEnd = (state: { positionMs: number; durationMs: number }) =>
  state.durationMs > 0 && state.positionMs >= state.durationMs - LISTENING_END_TOLERANCE_MS;
