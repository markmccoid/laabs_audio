import { clearReliableTimer, setReliableTimeout, type ReliableTimer } from "../utils/reliable-timer";

// Stage-aware budgets for streamed playback start (ADR-0007).
// Keeping per-stage budgets separate prevents slow session metadata from
// starving native media preparation, while preserving bounded worst-case failure.
export const PLAY_INFO_REQUEST_TIMEOUT_MS = 25_000;
export const PLAY_INFO_RETRY_DELAY_MS = 500;
export const PLAY_INFO_STAGE_TIMEOUT_MS = 52_000;

export const NATIVE_PREPARE_IDLE_TIMEOUT_MS = 20_000;
export const NATIVE_PREPARE_MAX_TIMEOUT_MS = 60_000;
// If a DirectPlay remote stream has not reached readyToPlay within this window
// (for example, a large-moov M4B on a 2 Mbps link), switch to ABS HLS transcode
// so playback can start from ~60 KB segments instead of waiting 50+ seconds.
export const DIRECT_PLAY_HLS_FALLBACK_TIMEOUT_MS = 12_000;

export const PLAYBACK_MOVEMENT_IDLE_TIMEOUT_MS = 20_000;
export const PLAYBACK_MOVEMENT_MAX_TIMEOUT_MS = 30_000;

// Outer wall-clock ceiling for a full streamed start (metadata + native prepare + movement).
export const STREAMED_PLAYBACK_START_MAX_TIMEOUT_MS = 90_000;
// Default single-stage timeout (e.g. resuming an already-loaded stream).
export const STREAMED_PLAYBACK_START_TIMEOUT_MS = 20_000;
// In-place resume budget before rebuilding a stale/expired streamed session on Play.
export const STREAM_RESUME_IN_PLACE_TIMEOUT_MS = 8_000;
// Automatic recovery of an interrupted stream: each attempt gets its own budget,
// so a dead reused session cannot starve the fresh one that follows it.
export const STREAM_RECOVERY_ATTEMPT_TIMEOUT_MS = 60_000;
// Ends a recovery attempt whose own JS timer was suspended (checked on native heartbeats).
export const STREAM_RECOVERY_BACKSTOP_MS = 65_000;
// How long recovery holds a stalled stream while the device has no network. Bounded so
// audio cannot start by itself long after the listener has moved on.
export const STREAM_RECOVERY_OFFLINE_WAIT_MS = 10 * 60_000;
// After the network returns, time for the existing player to resume before a rebuild.
export const STREAM_RECOVERY_RESUME_GRACE_MS = 5_000;
export const LOCAL_PLAYBACK_SESSION_ID = "local";

export type LocalPlaybackFallbackTarget =
  | {
      kind: "book";
      libraryItemId: string;
    }
  | {
      kind: "episode";
      libraryItemId: string;
      episodeId: string;
    };

export const resolveLocalPlaybackFallbackTarget = (payload: {
  libraryItemId: string | null;
  episodeId: string | null;
  sessionId: string | null;
}): LocalPlaybackFallbackTarget | null => {
  if (payload.sessionId !== LOCAL_PLAYBACK_SESSION_ID || !payload.libraryItemId) {
    return null;
  }
  if (payload.episodeId) {
    return {
      kind: "episode",
      libraryItemId: payload.libraryItemId,
      episodeId: payload.episodeId,
    };
  }
  return {
    kind: "book",
    libraryItemId: payload.libraryItemId,
  };
};

export const runLocalPlaybackFallback = async (
  target: LocalPlaybackFallbackTarget,
  handlers: {
    loadBook: (
      target: Extract<LocalPlaybackFallbackTarget, { kind: "book" }>,
    ) => Promise<unknown>;
    loadEpisode: (
      target: Extract<LocalPlaybackFallbackTarget, { kind: "episode" }>,
    ) => Promise<unknown>;
  },
) => {
  if (target.kind === "episode") {
    return handlers.loadEpisode(target);
  }
  return handlers.loadBook(target);
};

export class StreamedPlaybackStartFailureError extends Error {
  constructor(message = "Couldn’t load the audio. Tap Play to try again.") {
    super(message);
    this.name = "StreamedPlaybackStartFailureError";
  }
}

export const isStreamedPlaybackStartFailure = (
  error: unknown,
): error is StreamedPlaybackStartFailureError =>
  error instanceof StreamedPlaybackStartFailureError ||
  (error instanceof Error && error.name === "StreamedPlaybackStartFailureError");

export class PlaybackCancelledError extends Error {
  constructor() { super("Playback request superseded"); this.name = "PlaybackCancelledError"; }
}

export class PlaybackStorageFailureError extends Error {
  constructor() {
    super("Couldn’t save your listening position. Playback was paused. Tap Play to try again.");
    this.name = "PlaybackStorageFailureError";
  }
}

// React Native's AbortController polyfill discards abort(reason).
const playbackAbortReasons = new WeakMap<AbortSignal, Error>();
export const abortPlaybackAttempt = (controller: AbortController, error: Error) => {
  if (controller.signal.aborted) return;
  playbackAbortReasons.set(controller.signal, error);
  controller.abort();
};
export const playbackAbortReason = (signal?: AbortSignal): Error =>
  (signal && playbackAbortReasons.get(signal)) ?? signal?.reason ?? new PlaybackCancelledError();

/** A bounded stage always releases its timer and cancellation subscription. */
export const withPlaybackStartTimeout = async <T>(
  promise: Promise<T>,
  timeoutMs = STREAMED_PLAYBACK_START_TIMEOUT_MS,
  signal?: AbortSignal,
  timeoutError: Error = new StreamedPlaybackStartFailureError(),
): Promise<T> => {
  let timer: ReliableTimer | undefined;
  let abort: (() => void) | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setReliableTimeout(() => reject(timeoutError), Math.max(0, timeoutMs));
        abort = () => reject(playbackAbortReason(signal));
        if (signal?.aborted) abort();
        else signal?.addEventListener("abort", abort, { once: true });
      }),
    ]);
  } finally {
    if (timer) clearReliableTimer(timer);
    if (abort) signal?.removeEventListener("abort", abort);
  }
};
