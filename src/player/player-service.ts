import { meApi, type UserServerState } from "../api/me-api";
import { playbackApi } from "../api/playback-api";
import { sessionsApi } from "../api/sessions-api";
import { buildNowPlayingArtworkUrl } from "../api/cover-urls";
import { resolvePreciseTiming } from "./mp3-timing-probe";
import { authStore } from "../auth/auth-store";
import { canUseAudiobookshelfServer } from "../auth/server-connection";
import {
  getCarPlayResumeSnapshotForCandidateIds,
  recordCarPlayResumeSnapshot,
} from "../carplay/carplay-resume-snapshot";
import { resolveListeningOwnerKey } from "../auth/listening-owner";
import { isImportedAudiobookId } from "../imported/imported-audiobook-identity";
import {
  buildImportedAudiobookSession,
  ImportedAudioUnavailableError,
} from "../imported/imported-audiobook-session";
import { resolveDocumentRelativePath } from "../store/fileSystemAccess";
import { importedBooksStore } from "../store/imported-books-store";
import { queryClient } from "../query/query-client";
import { queryKeys } from "../query/query-keys";
import { fetchReconciledUserServerState } from "../query/user-server-state-reconcile";
import { displayedListeningPositionStore } from "../progress/displayed-listening-position";
import { claimListeningMutation } from "../progress/listening-position-order";
import { commitListeningStateCommand } from "../progress/commit-listening-state-command";
import { syncListeningPosition } from "../progress/listening-position-sync";
import { recordProgressSyncIntent } from "../progress/progress-sync-intent-store";
import { recordEpisodeProgressSyncIntent, getEpisodeProgressSyncIntent } from "../podcast/episode-progress-intent-store";
import {
  nativeListeningPosition,
  type ListeningPositionRecord,
  type ListeningContext,
} from "../progress/native-listening-position";
import {
  isAtListeningEnd,
  isStaleListeningPositionEvent,
  resolveConfirmedLoadPosition,
  hasUnsyncedListening,
  LISTENING_EVIDENCE_TOLERANCE_MS,
  nativeResumeOverridesServer,
  resolveNativeResumePosition,
  resolvePendingMarkUnreadPositionMs,
} from "./listening-position-policy";
import { chooseResumeResolutionCandidate } from "../progress/resume-resolution";
import { updateServerProgressCache } from "../progress/server-progress-cache";
import { resolveEpisodeResumePositionSeconds } from "../podcast/episode-progress-facade";
import {
  DEFAULT_BOOK_PLAYBACK_RATE,
  deviceBooksStore,
  resolveStoredDownloadCoverUri,
  resolveStoredDownloadTrackUri,
  selectIsBookFullyDownloaded,
  selectBookPlaybackRate,
  selectBookPlaybackRateIfStored,
  type PendingProgressSync,
  type DownloadTrack,
} from "../store/device-books-store";
import {
  deviceEpisodeDownloadsStore,
  resolveDownloadedEpisodePlayback,
  resolveStoredEpisodeDownloadTrackUri,
  selectIsEpisodePlaybackDownloadReady,
} from "../store/device-episode-downloads-store";
import { resolveEpisodePlaybackSource } from "../podcast/episode-download-facade";
import {
  progressLogStore,
  type ProgressLogSessionKind,
  type ProgressResolutionCandidate,
  type ProgressResolutionSource,
  type ServerProgressFetchResult,
} from "../store/progress-log-store";
import { clampPlaybackRateToRange, settingsStore } from "../store/settings-store";
import type { AudiobookSession, AudioTrack } from "../types/absTypes";
import { resolveAutoRewindDecision, type AutoRewindDecision } from "./auto-rewind";
import { createAudioEngine, type AudioEngineStatus, type AudioEngineLoadResult } from "./audio-engine";
import { buildChapterIndex, findChapterForPosition, findTrackForPosition } from "./chapters";
import { temporaryPlaybackStore } from "./temporary-playback-store";
import { resolveTemporaryPlaybackAvailability } from "./temporary-playback-availability";
import {
  consumeBookmarkRelocationUndo,
  invalidateBookmarkRelocationUndo,
} from "./bookmark-relocation-undo";
import {
  canAdvanceTemporaryPlaybackToTrack,
  clampTemporaryPlaybackPosition,
} from "./temporary-playback-policy";
import { describeLocalAudioSourceUri } from "./local-audio-source-diagnostics";
import {
  isPlaybackControlIntentBlocking,
  PLAYBACK_CONTROL_INTENT_STALE_MS,
} from "./playback-control-intent";
import {
  DIRECT_PLAY_HLS_FALLBACK_TIMEOUT_MS,
  isStreamedPlaybackStartFailure,
  LOCAL_PLAYBACK_SESSION_ID,
  NATIVE_PREPARE_MAX_TIMEOUT_MS,
  PLAYBACK_MOVEMENT_IDLE_TIMEOUT_MS,
  PLAYBACK_MOVEMENT_MAX_TIMEOUT_MS,
  PLAY_INFO_STAGE_TIMEOUT_MS,
  resolveLocalPlaybackFallbackTarget,
  runLocalPlaybackFallback,
  StreamedPlaybackStartFailureError,
  withPlaybackStartTimeout,
  STREAM_RECOVERY_ATTEMPT_TIMEOUT_MS,
  STREAM_RECOVERY_BACKSTOP_MS,
  STREAM_RECOVERY_OFFLINE_WAIT_MS,
  STREAM_RECOVERY_RESUME_GRACE_MS,
  STREAM_RESUME_IN_PLACE_TIMEOUT_MS,
  STREAMED_PLAYBACK_START_MAX_TIMEOUT_MS,
  STREAMED_PLAYBACK_START_TIMEOUT_MS,
  PlaybackCancelledError,
  PlaybackStorageFailureError,
  abortPlaybackAttempt,
  playbackAbortReason,
} from "./playback-start-attempt";
import {
  DIRECT_PLAY_PROGRESS_GRACE_MS,
  HLS_HEDGE_LIKELY_FAST_DELAY_MS,
  HLS_HEDGE_WARMUP_DELAY_MS,
  LARGE_MOOV_BYTES,
  POLICY_HLS_READY_TIMEOUT_MS,
  canTryDirectPlayAfterHlsFailure,
  isNonFallbackAuthOrStorageError,
  resolveHlsFallbackReason,
  streamHlsPolicy,
  type HlsFallbackReason,
  type InitialPlayDecision,
} from "./stream-hls-policy";
import {
  buildHlsSegmentUrl,
  resolveMissingStartSegment,
  waitForHlsStartSegment,
  type HlsStartSegmentOutcome,
} from "./hls-start-segment";
import {
  resolvePlaybackSourceTransition,
  type PlaybackSourceTransition,
  type PlaybackSourceTransitionTarget,
} from "./playback-source-transition";
import { NativeModules } from "react-native";
import type { PlaybackStoreState } from "./playback-store";
import { playbackStore } from "./playback-store";
import { buildPlaybackQueue } from "./queue";
import { resolveSourceFileKeys } from "./source-resolver";
import { ListeningTimeTracker } from "@/progress/listening-time-tracker";
import { localListeningRecorder } from "@/listening-stats/local-listening-recorder";
import { uploadLocalListening } from "@/listening-stats/local-listening-upload";
import type { PitchCorrectionQuality, PlaybackQueueItem } from "./types";
import { clearReliableTimer, setReliableTimeout, type ReliableTimer } from "../utils/reliable-timer";

const SYNC_INTERVAL_MS = 5 * 60 * 1000;
const PAUSE_SYNC_DEDUPE_WINDOW_MS = 2000;
const DEBUG_PLAYBACK_EVENTS = false;
const CHAPTER_RESTART_THRESHOLD_MS = 3000;
const LOCAL_SESSION_ID = LOCAL_PLAYBACK_SESSION_ID;
const PLAY_START_PROGRESS_FLOOR_TOLERANCE_SECONDS = 5;
const LOCAL_PLAYBACK_PROGRESS_TIMEOUT_MS = 4000;
const LOCAL_PLAYBACK_PROGRESS_POLL_INTERVAL_MS = 250;
const LOCAL_PLAYBACK_PROGRESS_MIN_DELTA_MS = 250;
const STALE_ZERO_PROGRESS_GUARD_SECONDS = 5;
const LOAD_PROGRESS_FETCH_TIMEOUT_MS = 350;
const EPISODE_PROGRESS_FETCH_TIMEOUT_MS = 1500;
const ACTIVE_STREAM_SESSION_MAX_AGE_MS = 30 * 60 * 1000;

const isHlsMimeType = (mimeType?: string | null) => {
  const normalized = mimeType?.trim().toLowerCase();
  return normalized === "application/vnd.apple.mpegurl" || normalized === "application/x-mpegurl";
};

/** Audiobookshelf PlayMethod: 0 = DirectPlay, 1 = DirectStream, 2 = Transcode (HLS), 3 = Local. */
const PLAY_METHOD_TRANSCODE = 2;

/** Native could not land on the start position, although the stream itself opened. */
const isIncompleteSeekFailure = (error: unknown) =>
  error instanceof Error && /seek did not complete/i.test(error.message);

/** Native lost its player. A failed position save also reports ERROR, but must not be rebuilt over. */
const isRecoverableTransportFailure = (status: { state?: AudioEngineStatus["state"]; reason?: string }) =>
  status.state === "ERROR" && !status.reason?.includes("storage") &&
  status.reason !== "listening-position-save-failed" && status.reason !== "position-save-failed";

const isDirectPlayEligibleForHlsFallback = (
  session: Pick<AudiobookSession, "playMethod" | "audioTracks"> | null | undefined,
  queue: PlaybackQueueItem[],
) => {
  if (!session || !queue.length) return false;
  if (session.playMethod !== 0 && session.playMethod !== 1) return false;
  return !queue.some((track) => track.source.isLocal || isHlsMimeType(track.source.mimeType));
};

export { resolveHlsFallbackReason, type HlsFallbackReason };

/**
 * Probe the following file's MP3 timing once this one is loaded, so a file boundary in a
 * multi-file book reads a cached verdict instead of waiting on a range request. Never
 * rejects; the result is cached by the probe.
 */
const warmNextTrackTiming = (queue: PlaybackQueueItem[], loadedTrack: PlaybackQueueItem) => {
  const next = queue[queue.indexOf(loadedTrack) + 1];
  if (next && !next.source.isLocal) void resolvePreciseTiming(next.source);
};
const POST_PREVIEW_STATUS_GUARD_MS = 2000;
/** How far before its start a preview's first reported position may land and still count. */
const TEMPORARY_START_TOLERANCE_MS = 1500;
const POST_PREVIEW_RESTORED_POSITION_TOLERANCE_MS = 1500;
const SKIP_BURST_SETTLE_MS = 300;
const SKIP_BURST_MAX_MS = 2000;
/** Native accepts a seek that lands within 2 s of its target. */
const OWN_SEEK_RECEIPT_TOLERANCE_MS = 2_000;
const NATIVE_SEEK_PAUSE_GUARD_MS = 1500;
type ProgressSyncReason =
  | "interval"
  | "pause"
  | "external_pause"
  | "seek"
  | "auto_rewind"
  | "close"
  | "logout"
  | "finish"
  | "natural_completion"
  | "download_deleted";
type CachedUserServerStateSource =
  | "unavailable"
  | "cache_hit"
  | "fetch_success"
  | "fetch_failed"
  | "skipped_fetch";
type FreshServerProgressFetchResultPayload =
  | {
      status: "applied" | "ignored_as_stale";
      progress: Awaited<ReturnType<typeof meApi.getProgress>>;
      cachedCurrentTimeSeconds: number;
      cachedLastUpdate: number;
    }
  | {
      status: "failed";
      errorMessage: string;
    };

type TemporaryPlaybackRestoreState = {
  libraryItemId: string | null;
  episodeId: string | null;
  positionMs: number;
  queueWasLoaded: boolean;
};

type TemporaryPlaybackSession = {
  id: number;
  surface: "bookmark-list" | "clip-editor" | "bookmark-sheet";
  libraryItemId: string;
  episodeId: string | null;
  bookmarkId: string | null;
  bookmarkTitle: string | null;
  kind: "point" | "clip";
  startMs: number;
  endMs: number | null;
  restoreState: TemporaryPlaybackRestoreState;
  currentTrackIndex: number;
  stoppedAtEnd: boolean;
  retainEndedState: boolean;
  /**
   * False until the engine has been seeked to the start and has reported a position
   * inside the range. Until then status ticks may still carry the previous preview's
   * position (for instance past a just-moved clip end) and must not end this one.
   */
  startConfirmed: boolean;
};

export type DownloadedBookDeletionPlaybackSnapshot = {
  libraryItemId: string;
  wasActiveLocalSession: boolean;
  wasPlaying: boolean;
  positionMs: number;
};

export type DownloadedEpisodeDeletionPlaybackSnapshot = {
  libraryItemId: string;
  episodeId: string;
  wasActiveLocalSession: boolean;
  wasPlaying: boolean;
  positionMs: number;
  episodeTitle: string | null;
  podcastTitle: string | null;
};

type SkipBurst = {
  libraryItemId: string;
  targetPositionMs: number;
  startedAt: number;
  lastUpdatedAt: number;
};

export type PlaybackControlResult =
  | { status: "accepted"; intentId: string }
  | {
      status: "ignored";
      reason: "intent_active";
      activeIntentKind: "start" | "play" | "pause";
    }
  | { status: "already_satisfied"; state: "playing" | "paused" };

export type BookmarkRelocationUndoToken = {
  id: string;
  relocated: {
    libraryItemId: string;
    episodeId: string | null;
    previousPositionMs: number;
  };
  previous: {
    libraryItemId: string;
    episodeId: string | null;
    positionMs: number;
    title: string | null;
    secondaryTitle: string | null;
  };
};

const secondsToMs = (value: number) => Math.max(0, Math.round(value * 1000));
const msToSeconds = (value: number) => Math.max(0, Math.floor(value / 1000));
const raceWithTimeout = <T>(request: Promise<T>, timeoutMs: number): Promise<T | null> => {
  let timer: ReliableTimer | undefined;
  return Promise.race([
    request,
    new Promise<null>((resolve) => {
      timer = setReliableTimeout(() => resolve(null), timeoutMs);
    }),
  ]).finally(() => {
    if (timer) clearReliableTimer(timer);
  });
};
const clampPlaybackRate = (rate: number) => {
  const { playbackRateRangeMin, playbackRateRangeMax } = settingsStore.getState();
  return clampPlaybackRateToRange(rate, {
    min: playbackRateRangeMin,
    max: playbackRateRangeMax,
  });
};

const pickNewestProgress = <
  T extends {
    libraryItemId?: string;
    mediaItemId?: string;
    lastUpdate?: number;
  },
>(
  entries: T[],
) =>
  entries.reduce<T | null>((latest, current) => {
    if (!latest) return current;
    const latestUpdate = Math.max(0, Math.floor(latest.lastUpdate ?? 0));
    const currentUpdate = Math.max(0, Math.floor(current.lastUpdate ?? 0));
    return currentUpdate >= latestUpdate ? current : latest;
  }, null);

const pickNewestQueuedProgress = (entries: PendingProgressSync[]) =>
  entries.reduce<PendingProgressSync | null>((latest, current) => {
    if (!latest) return current;
    const latestUpdate = Math.max(0, Math.floor(latest.updatedAt ?? 0));
    const currentUpdate = Math.max(0, Math.floor(current.updatedAt ?? 0));
    return currentUpdate >= latestUpdate ? current : latest;
  }, null);

const resolveQueueDurationMs = (queue: PlaybackQueueItem[]) => {
  const lastTrack = queue[queue.length - 1];
  if (!lastTrack) return 0;
  return Math.max(0, lastTrack.startOffsetMs + lastTrack.durationMs);
};

type StreamStartFailureStage = "play_info" | "native_prepare" | "playing_confirm" | "other";

/** A server session resolved into everything a start attempt needs to load it. */
type StreamStartSession = {
  session: AudiobookSession;
  sessionId: string;
  queue: PlaybackQueueItem[];
  durationMs: number;
  chapterIndex: ReturnType<typeof buildChapterIndex>;
  playMethod: number | null;
};
type FetchTranscodedSession = (options?: { parallelSession?: boolean }) => Promise<StreamStartSession>;

type StreamStartMetrics = {
  startedAtMs: number;
  libraryItemId: string;
  episodeId: string | null;
  title: string | null;
  playInfoMs: number | null;
  playInfoRetries: number;
  reusedSession: boolean;
  playMethod: number | null;
  mimeType: string | null;
  startPositionMs: number;
  nativeReadyMs: number | null;
  seekMs: number | null;
  loadMs: number | null;
  playingMs: number | null;
  nativeAutoStarted: boolean;
  initialHlsReason?: InitialPlayDecision extends { preferHls: true; reason: infer R } ? R | null : string | null;
  hlsFallbackTriggered: boolean;
  hlsFallbackReason: HlsFallbackReason | null;
  hlsHedgeWarmed?: boolean;
  /** How long DirectPlay was given before switching to HLS. */
  directPlayAbandonedMs?: number;
  hlsSeekRetried?: boolean;
  /** Set when the server had to transcode the starting segment first. */
  hlsStartSegmentWait?: { outcome: HlsStartSegmentOutcome; waitedMs: number };
  directPlayFallbackTriggered?: boolean;
  hlsPlayInfoMs: number | null;
  logged: boolean;
};

type ActiveStreamSessionRecord = {
  sessionId: string;
  libraryItemId: string;
  episodeId: string | null;
  ownerId: string | null;
  serverUrl: string | null;
  session: AudiobookSession;
  createdAtMs: number;
};

type NativeStartObserver = (
  target: { libraryItemId: string; episodeId: string | null },
  start: Promise<unknown>,
) => void;

// Orchestrates playback between the UI, store, and audio engine.
class PlayerService {
  private playbackActionEpoch = 0;
  private playbackAttempt: { epoch: number; controller: AbortController; deadline: number; timer: ReliableTimer; detach: () => void } | null = null;

  private beginPlaybackAttempt(
    signal?: AbortSignal,
    timeoutMs = STREAMED_PLAYBACK_START_MAX_TIMEOUT_MS,
  ) {
    this.finishPlaybackAttempt();
    const controller = new AbortController();
    const abort = () => abortPlaybackAttempt(controller, playbackAbortReason(signal));
    if (signal?.aborted) abort();
    else signal?.addEventListener("abort", abort, { once: true });
    const attempt = {
      epoch: this.playbackActionEpoch, controller,
      deadline: Date.now() + timeoutMs,
      timer: setReliableTimeout(() => abortPlaybackAttempt(controller, new StreamedPlaybackStartFailureError()), timeoutMs),
      detach: () => signal?.removeEventListener("abort", abort),
    };
    this.playbackAttempt = attempt;
    return attempt;
  }

  private finishPlaybackAttempt(attempt = this.playbackAttempt) {
    if (!attempt) return;
    clearReliableTimer(attempt.timer);
    attempt.detach();
    if (this.playbackAttempt === attempt) this.playbackAttempt = null;
  }

  private async awaitPlaybackStep<T>(task: Promise<T>, epoch: number, stageTimeoutMs?: number) {
    const attempt = this.playbackAttempt;
    if (epoch !== this.playbackActionEpoch) throw new PlaybackCancelledError();
    const attemptRemaining =
      attempt?.epoch === epoch ? Math.max(0, attempt.deadline - Date.now()) : undefined;
    const effectiveTimeoutMs =
      attemptRemaining !== undefined && stageTimeoutMs !== undefined
        ? Math.min(attemptRemaining, stageTimeoutMs)
        : stageTimeoutMs ?? attemptRemaining;
    const value = await withPlaybackStartTimeout(
      task,
      effectiveTimeoutMs,
      attempt?.epoch === epoch ? attempt.controller.signal : undefined,
    );
    if (epoch !== this.playbackActionEpoch) throw new PlaybackCancelledError();
    if (attempt && Date.now() >= attempt.deadline) abortPlaybackAttempt(attempt.controller, new StreamedPlaybackStartFailureError());
    if (attempt?.controller.signal.aborted) throw playbackAbortReason(attempt.controller.signal);
    return value;
  }

  private logStreamStartMetrics(
    outcome: "started" | "paused" | "failed",
    metrics: StreamStartMetrics,
    failure?: { stage: StreamStartFailureStage; reason: string },
  ) {
    if (metrics.logged) return;
    metrics.logged = true;
    const totalMs = Math.max(0, Date.now() - metrics.startedAtMs);
    // What the HLS policy knows once this start has finished, to explain the next start.
    const serverUrl = this.sessionServerUrl;
    const estimatedBytesPerSec = streamHlsPolicy.getEstimatedBytesPerSec(serverUrl);
    console.log(
      "[player-service][stream-start]",
      JSON.stringify({
        outcome,
        libraryItemId: metrics.libraryItemId,
        ...(metrics.episodeId ? { episodeId: metrics.episodeId } : {}),
        title: metrics.title,
        playInfoMs: metrics.playInfoMs,
        playInfoRetries: metrics.playInfoRetries,
        reusedSession: metrics.reusedSession,
        playMethod: metrics.playMethod,
        mimeType: metrics.mimeType,
        startPositionMs: metrics.startPositionMs,
        nativeReadyMs: metrics.nativeReadyMs,
        seekMs: metrics.seekMs,
        loadMs: metrics.loadMs,
        playingMs: metrics.playingMs ?? (outcome === "started" ? totalMs : null),
        totalMs,
        nativeAutoStarted: metrics.nativeAutoStarted,
        moovSizeBytes:
          streamHlsPolicy.getStoredRecord(serverUrl, metrics.libraryItemId, metrics.episodeId)
            ?.moovSizeBytes ?? null,
        estimatedKBps: estimatedBytesPerSec === null ? null : Math.round(estimatedBytesPerSec / 1024),
        ...(metrics.directPlayAbandonedMs !== undefined
          ? { directPlayAbandonedMs: metrics.directPlayAbandonedMs }
          : {}),
        ...(metrics.hlsSeekRetried ? { hlsSeekRetried: true } : {}),
        ...(metrics.hlsStartSegmentWait ? { hlsStartSegmentWait: metrics.hlsStartSegmentWait } : {}),
        ...(metrics.initialHlsReason ? { initialHlsReason: metrics.initialHlsReason } : {}),
        hlsFallbackTriggered: metrics.hlsFallbackTriggered,
        ...(metrics.hlsFallbackReason ? { hlsFallbackReason: metrics.hlsFallbackReason } : {}),
        ...(metrics.hlsHedgeWarmed ? { hlsHedgeWarmed: true } : {}),
        ...(metrics.directPlayFallbackTriggered ? { directPlayFallbackTriggered: true } : {}),
        ...(metrics.hlsPlayInfoMs !== null ? { hlsPlayInfoMs: metrics.hlsPlayInfoMs } : {}),
        ...(failure
          ? { failureStage: failure.stage, failureReason: failure.reason }
          : {}),
      }),
    );
  }

  private releaseAudibleIntent(state: "playing" | "paused") {
    const intent = playbackStore.getState().playbackControlIntent;
    if (!playbackStore.getState().isPreparingPlayback && intent?.requestedAudibleState === state) this.clearPlaybackControlIntent(intent.id);
  }

  private reconcilePlaybackDeadline() {
    const attempt = this.playbackAttempt;
    if (attempt && Date.now() >= attempt.deadline) abortPlaybackAttempt(attempt.controller, new StreamedPlaybackStartFailureError());
    const intent = playbackStore.getState().playbackControlIntent;
    if (intent && !isPlaybackControlIntentBlocking(intent, Date.now())) this.clearPlaybackControlIntent(intent.id);
  }

  private streamRecoveryInFlight = false;
  /**
   * True while the engine does not hold the store's current file (a load is in progress, or
   * was cancelled or discarded). A seek must then reload the file: there is nothing to seek.
   */
  private transportStale = false;
  private wantedPlayback = false;
  private requestedPlaybackState: "playing" | "paused" = "paused";
  private playbackRequestRevision = 0;
  private transportAbort = new AbortController();
  private preparation: {
    libraryItemId: string; episodeId: string | null; promise: Promise<void>; keepLoadedOnFailure: boolean;
  } | null = null;
  private activePreparationTarget: {
    libraryItemId: string; episodeId: string | null; explicitlyRequested: boolean;
  } | null = null;

  private playbackTargetId(libraryItemId: string | null, episodeId: string | null = null) {
    return libraryItemId ? episodeId ? `${libraryItemId}:${episodeId}` : libraryItemId : undefined;
  }

  /** Only explicit requests change desire. Native transport evidence never does. */
  private publishPlaybackRequest(state: "playing" | "paused", target?: { libraryItemId: string; episodeId: string | null }, fromNative = false) {
    this.transportAbort.abort();
    this.transportAbort = new AbortController();
    this.playbackRequestRevision += 1;
    this.requestedPlaybackState = state;
    this.wantedPlayback = state === "playing";
    const store = playbackStore.getState();
    store.actions.setRequestedPlaybackState(state);
    const intent = store.playbackControlIntent;
    if (store.isPreparingPlayback && intent) store.actions.setPlaybackControlIntent({ ...intent, requestedAudibleState: state });
    const requestedTarget = target ?? this.preparation ?? this.activePreparationTarget ?? { libraryItemId: store.libraryItemId, episodeId: store.episodeId };
    if (!fromNative) this.engine.setRequestedPlaybackState?.(state,
      this.playbackTargetId(requestedTarget.libraryItemId, requestedTarget.episodeId));
  }

  private markPlaybackFailure(error: Error) {
    const failure = error as Error & { suppressPlaybackPopup?: boolean };
    // Capture the user's choice before failure cleanup changes the transport to
    // paused. Outer load handlers must not reinterpret that cleanup as user Pause.
    failure.suppressPlaybackPopup ??= this.requestedPlaybackState === "paused";
    return error;
  }

  private nativeStartObserver: NativeStartObserver | null = null;

  /** The observer hears about each start begun by Play outside the app: car, lock screen, headphones. */
  observeNativeStarts(observer: NativeStartObserver) {
    this.nativeStartObserver = observer;
  }

  private async handleNativePlaybackRequest(requestedState: "playing" | "paused") {
    if (this.activePreparationTarget) this.activePreparationTarget.explicitlyRequested = true;
    this.publishPlaybackRequest(requestedState, undefined, true);
    const state = playbackStore.getState();
    if (state.isPreparingPlayback) return;
    if (requestedState === "playing" && state.libraryItemId && !state.queue.length) {
      // A failed stream has no reusable transport. Native Play still needs a
      // fresh source, without echoing a new request that could defeat headset Pause.
      const start = this.requestTarget(state.libraryItemId, state.episodeId, undefined, true);
      this.nativeStartObserver?.({ libraryItemId: state.libraryItemId, episodeId: state.episodeId }, start);
      await start;
      return;
    }
    const accepted = this.beginPlaybackControlIntent({ kind: requestedState === "playing" ? "play" : "pause",
      libraryItemId: state.libraryItemId, episodeId: state.episodeId, requestedAudibleState: requestedState });
    if (accepted.status !== "accepted") return;
    if (state.playbackState === requestedState) this.finishPlaybackControlIntent(accepted.intentId);
    if (requestedState !== "playing") return;
    // A stream that failed while paused stays on Now Playing with no native player behind it.
    const epoch = this.playbackActionEpoch;
    const snapshot = await withPlaybackStartTimeout(this.engine.getPlaybackSnapshot?.() ?? Promise.resolve(null), 2_000).catch(() => null);
    if (epoch !== this.playbackActionEpoch || !snapshot || !isRecoverableTransportFailure(snapshot)) return;
    const recovery = this.recoverStream();
    if (state.libraryItemId) {
      this.nativeStartObserver?.({ libraryItemId: state.libraryItemId, episodeId: state.episodeId },
        recovery.then((outcome) => {
          if (outcome === "failed") throw new Error("Stream recovery failed");
        }));
    }
    await recovery;
    this.finishPlaybackControlIntent(accepted.intentId);
  }

  private async awaitTransportStep<T>(
    task: Promise<T>,
    epoch: number,
    signal: AbortSignal,
    stageTimeoutMs?: number,
  ) {
    return this.awaitPlaybackStep(
      withPlaybackStartTimeout(task, stageTimeoutMs ?? STREAMED_PLAYBACK_START_MAX_TIMEOUT_MS, signal),
      epoch,
      stageTimeoutMs,
    );
  }
  private sessionServerUrl: string | null = null;
  private activeStreamSession: ActiveStreamSessionRecord | null = null;
  private recoveryAbort: AbortController | null = null;
  private recoveryFailedEpoch = -1;
  private recoveryMonotonicDeadline: number | null = null;
  private engine = createAudioEngine();
  private lastTrackedPositionMs = 0;
  /** Real listening time not yet reported to ABS (sent as a delta on sync/close). */
  private readonly listeningTime = new ListeningTimeTracker();
  private lastSyncAttemptAt = 0;
  private lastSyncAt = 0;
  private lastPauseSyncSignature: string | null = null;
  private lastPauseSyncAt = 0;
  private initialized = false;
  private localStreamFallbackInFlight = false;
  private playbackStartAttemptId = 0;
  private playbackControlIntentClearTimeout: ReliableTimer | null = null;
  private pendingSkipBurst: SkipBurst | null = null;
  private skipBurstSettleTimeout: ReliableTimer | null = null;
  private skipBurstMaxTimeout: ReliableTimer | null = null;
  private skipSeekInFlight: Promise<void> | null = null;
  /** Counts started seeks, so a finished one can tell whether a newer one replaced it. */
  private seekSerial = 0;
  private nativeSeekPauseGuardUntilMs = 0;
  private temporaryPlaybackSession: TemporaryPlaybackSession | null = null;
  private temporaryPlaybackOperationId = 0;
  /** The temporary session whose start seek has finished (see `startConfirmed`). */
  private temporaryPositionSettledId: number | null = null;
  private unsubscribeSettings: (() => void) | null = null;
  private unsubscribeBookDownloads: (() => void) | null = null;
  private unsubscribeEpisodeDownloads: (() => void) | null = null;
  private playbackSourceTransitionInFlight = false;
  private pendingPlaybackSourceTransition: PlaybackSourceTransition | null = null;
  private postPreviewStatusGuard: {
    untilMs: number;
    restoredPositionMs: number;
  } | null = null;
  private trackEndTransitionInFlight = false;

  private getReusableStreamSession(payload: {
    libraryItemId: string;
    episodeId: string | null;
    ownerId: string | null;
    serverUrl: string | null;
    forceFreshSession?: boolean;
  }): AudiobookSession | null {
    if (payload.forceFreshSession) return null;
    const record = this.activeStreamSession;
    if (!record) return null;
    const storeSessionId = playbackStore.getState().sessionId;
    if (!storeSessionId || storeSessionId !== record.sessionId) {
      return null;
    }
    if (
      record.libraryItemId !== payload.libraryItemId ||
      record.episodeId !== payload.episodeId ||
      record.ownerId !== payload.ownerId ||
      record.serverUrl !== payload.serverUrl
    ) {
      return null;
    }
    if (Date.now() - record.createdAtMs >= ACTIVE_STREAM_SESSION_MAX_AGE_MS) {
      this.activeStreamSession = null;
      return null;
    }
    if (!record.session.audioTracks?.length) {
      return null;
    }
    return record.session;
  }

  private rememberActiveStreamSession(
    session: AudiobookSession,
    payload: {
      libraryItemId: string;
      episodeId: string | null;
      ownerId: string | null;
      serverUrl: string | null;
    },
  ) {
    if (!session.id || session.id === LOCAL_SESSION_ID) return;
    this.activeStreamSession = {
      sessionId: session.id,
      libraryItemId: payload.libraryItemId,
      episodeId: payload.episodeId,
      ownerId: payload.ownerId,
      serverUrl: payload.serverUrl,
      session,
      createdAtMs: Date.now(),
    };
  }

  /**
   * Wait until the server has the segment an HLS load will start from. Null, without waiting, when
   * the transcode already covers it. Never rejects: the load itself reports a broken stream.
   */
  private prepareHlsStartSegment(
    track: PlaybackQueueItem,
    trackPositionMs: number,
    sessionId: string | null,
    signal?: AbortSignal,
  ) {
    const record = this.activeStreamSession;
    if (!isHlsMimeType(track.source.mimeType) || !record || record.sessionId !== sessionId) return null;
    const serverStartSeconds = record.session.startTime ?? record.session.currentTime;
    const segment = resolveMissingStartSegment(trackPositionMs, serverStartSeconds);
    const url = segment === null ? null : buildHlsSegmentUrl(track.source.uri, segment);
    const log = (outcome: string, details?: object) =>
      console.log(
        "[player-service][hls-start-segment]",
        JSON.stringify({
          outcome,
          libraryItemId: track.libraryItemId,
          appPositionMs: Math.round(trackPositionMs),
          serverStartMs:
            typeof serverStartSeconds === "number" ? Math.round(secondsToMs(serverStartSeconds)) : null,
          missingSegment: segment,
          ...details,
        }),
      );
    if (!url) {
      log(segment === null ? "covered" : "unknown-playlist");
      return null;
    }
    return waitForHlsStartSegment({ url, signal }).then((result) => {
      log(result.outcome, { waitedMs: result.waitedMs, requests: result.requests });
      return result;
    });
  }

  private clearActiveStreamSession(sessionId?: string | null) {
    if (!sessionId || this.activeStreamSession?.sessionId === sessionId) {
      this.activeStreamSession = null;
    }
  }

  private cancelStreamRecovery() {
    // Aborting a preparation abandons its engine load.
    if (this.playbackAttempt && playbackStore.getState().isPreparingPlayback) this.transportStale = true;
    if (this.playbackAttempt) abortPlaybackAttempt(this.playbackAttempt.controller, new PlaybackCancelledError());
    this.finishPlaybackAttempt();
    this.activePreparationTarget = null;
    this.recoveryAbort?.abort();
    this.playbackActionEpoch += 1;
    this.playbackStartAttemptId += 1;
  }

  private listeningContext(
    track: PlaybackQueueItem,
    options?: { ownerId?: string | null; episodeId?: string | null; durationMs?: number; captureEnabled?: boolean },
  ): ListeningContext | undefined {
    if (nativeListeningPosition.capability() === "unavailable") {
      throw new Error("Listening Position protection requires a new native build. Rebuild the app before playing.");
    }
    const state = playbackStore.getState();
    const ownerId = options?.ownerId ?? state.ownerId ?? resolveListeningOwnerKey(track.libraryItemId);
    if (!ownerId) {
      if (nativeListeningPosition.capability() === "native") {
        throw new Error("Unable to protect Listening Position without its listener identity.");
      }
      return undefined;
    }
    return {
      ownerId, libraryItemId: track.libraryItemId,
      episodeId: options && "episodeId" in options ? options.episodeId ?? null : state.episodeId,
      trackStartOffsetMs: track.startOffsetMs,
      durationMs: options?.durationMs ?? state.durationMs,
      captureEnabled: options?.captureEnabled ?? true,
    };
  }

  private async readNativeResume(libraryItemId: string, episodeId: string | null, ownerId: string | null) {
    if (!ownerId || nativeListeningPosition.capability() !== "native") return null;
    return nativeListeningPosition.get({ ownerId, libraryItemId, episodeId });
  }

  private applyNativeIdentity(record: {
    playbackGeneration?: number; positionRevision?: number; positionSequence?: number;
  }, ownerId: string | null) {
    playbackStore.getState().actions.setListeningIdentity({
      ownerId,
      playbackGeneration: record.playbackGeneration ?? null,
      positionRevision: record.positionRevision ?? null,
      positionSequence: record.positionSequence ?? null,
    });
  }

  private async projectNativePosition(record: ListeningPositionRecord, queueForSync: boolean) {
    const state = playbackStore.getState();
    if (state.libraryItemId !== record.libraryItemId || state.episodeId !== record.episodeId ||
        (state.ownerId && state.ownerId !== record.ownerId)) return;
    const track = findTrackForPosition(state.queue, record.positionMs);
    if (!track) return;
    if (record.playbackGeneration < (state.playbackGeneration ?? 0) ||
        record.positionRevision < (state.positionRevision ?? 0) ||
        record.sequence < (state.positionSequence ?? 0)) return;
    state.actions.setCurrentTrack(state.queue.indexOf(track), track.durationMs);
    state.actions.setPosition({ positionMs: record.positionMs, trackPositionMs: record.positionMs - track.startOffsetMs });
    this.applyNativeIdentity({ ...record, positionSequence: record.sequence }, record.ownerId);
    displayedListeningPositionStore.getState().actions.confirmUserPositionChange({
      libraryItemId: record.libraryItemId, positionMs: record.positionMs,
      durationMs: record.durationMs, isFinished: record.isFinished,
    });
    if (!record.episodeId && record.ownerId === resolveListeningOwnerKey(record.libraryItemId)) {
      recordCarPlayResumeSnapshot({ libraryItemId: record.libraryItemId,
        currentTimeSeconds: msToSeconds(record.positionMs), durationSeconds: msToSeconds(record.durationMs),
        isFinished: record.isFinished, updatedAt: record.committedAt });
    }
    if (queueForSync && hasUnsyncedListening(record)) {
      const progress = {
        libraryItemId: record.libraryItemId, currentTimeSeconds: msToSeconds(record.positionMs),
        durationSeconds: msToSeconds(record.durationMs), isFinished: record.isFinished,
        userKey: record.ownerId, serverUrl: this.sessionServerUrl, trigger: "native_checkpoint_restore", title: state.bookTitle,
      };
      if (record.episodeId) recordEpisodeProgressSyncIntent({ ...progress, episodeId: record.episodeId });
      else recordProgressSyncIntent(progress);
    }
    // The MMKV writes above are synchronous. Projection acknowledgement retains
    // the ledger row; it never consumes the recovery position.
    await nativeListeningPosition.acknowledge(record, record.sequence, "projected");
  }

  /**
   * A load that started from an already synced position is not new listening. Without this, only
   * moving to newer server progress would make the device look ahead of the server next time.
   * Skipped when the position moved meanwhile: that is a seek or real listening.
   */
  private acknowledgeSyncedLoadPosition(
    scope: { ownerId: string | null; libraryItemId: string; episodeId: string | null },
    loaded: { positionMs: number; sequence?: number | null } | null,
    startPositionMs: number,
  ) {
    const { ownerId, libraryItemId, episodeId } = scope;
    const sequence = loaded?.sequence;
    if (!ownerId || !sequence || nativeListeningPosition.capability() !== "native" ||
        Math.abs(loaded.positionMs - startPositionMs) > LISTENING_EVIDENCE_TOLERANCE_MS) return;
    this.runPlaybackFollowUp("synced-load-acknowledge", () =>
      nativeListeningPosition.acknowledge({ ownerId, libraryItemId, episodeId }, sequence, "synced"));
  }

  async reconcileNativePlayback() {
    this.reconcilePlaybackDeadline();
    if (nativeListeningPosition.capability() !== "native" || this.temporaryPlaybackSession) return;
    const epoch = this.playbackActionEpoch;
    const state = playbackStore.getState();
    if (!state.libraryItemId || !state.queue.length) return;
    const ownerId = state.ownerId ?? resolveListeningOwnerKey(state.libraryItemId);
    if (!ownerId || ownerId !== resolveListeningOwnerKey(state.libraryItemId)) return;
    const record = await withPlaybackStartTimeout(this.readNativeResume(state.libraryItemId, state.episodeId, ownerId), 4_000);
    if (epoch !== this.playbackActionEpoch) return;
    if (record) await withPlaybackStartTimeout(this.projectNativePosition(record, true), 4_000);
    if (epoch !== this.playbackActionEpoch) return;
    const snapshot = await withPlaybackStartTimeout(this.engine.getPlaybackSnapshot?.() ?? nativeListeningPosition.snapshot(), 4_000);
    if (epoch !== this.playbackActionEpoch) return;
    if (snapshot) await this.handleStatus({ ...snapshot, positionMs: snapshot.position,
      durationMs: snapshot.duration, isPlaying: snapshot.state === "PLAYING" ? true :
        snapshot.state === "PAUSED" ? false : null, didJustFinish: false });
  }

  /**
   * `ownSeek`: the caller just finished this seek. Its own landing raises the position
   * revision, and that status can arrive during the checkpoint. A receipt at the target proves
   * the change was ours and not a newer seek. Once a newer seek is wanted, that one saves.
   */
  private async captureNativePosition(reason: string, ownSeek?: { targetMs: number; isLatest: () => boolean }) {
    if (nativeListeningPosition.capability() !== "native" || this.temporaryPlaybackSession) return null;
    const epoch = this.playbackActionEpoch;
    const requestRevision = this.playbackRequestRevision;
    const capturedState = playbackStore.getState();
    let receipt: ListeningPositionRecord | null = null;
    const ownsCapture = () => epoch === this.playbackActionEpoch &&
      playbackStore.getState().ownerId === capturedState.ownerId &&
      playbackStore.getState().libraryItemId === capturedState.libraryItemId &&
      playbackStore.getState().episodeId === capturedState.episodeId &&
      playbackStore.getState().playbackGeneration === capturedState.playbackGeneration &&
      (playbackStore.getState().positionRevision === capturedState.positionRevision ||
        Boolean(receipt && ownSeek?.isLatest() &&
          receipt.positionRevision >= (playbackStore.getState().positionRevision ?? 0) &&
          Math.abs(receipt.positionMs - ownSeek.targetMs) <= OWN_SEEK_RECEIPT_TOLERANCE_MS));
    try {
      receipt = await withPlaybackStartTimeout(nativeListeningPosition.checkpoint(reason), 4_000,
        this.playbackAttempt?.controller.signal, new PlaybackStorageFailureError());
      if (!ownsCapture()) throw new PlaybackCancelledError();
      if (receipt) await withPlaybackStartTimeout(this.projectNativePosition(receipt, false), 4_000,
        this.playbackAttempt?.controller.signal, new PlaybackStorageFailureError());
      return receipt;
    } catch (error) {
      if (!ownsCapture() || error instanceof PlaybackCancelledError || isStreamedPlaybackStartFailure(error)) throw error;
      const preparationCheckpoint = ["book_load", "episode_load", "loaded", "source_transition"].includes(reason);
      if (!preparationCheckpoint && requestRevision !== this.playbackRequestRevision) throw new PlaybackCancelledError();
      const failure = this.markPlaybackFailure(new PlaybackStorageFailureError());
      this.publishPlaybackRequest("paused");
      const failureRevision = this.playbackRequestRevision;
      await withPlaybackStartTimeout(this.engine.pause(), 2_000).catch(() => undefined);
      if (!ownsCapture() || failureRevision !== this.playbackRequestRevision) throw new PlaybackCancelledError();
      if (ownsCapture()) {
        const state = playbackStore.getState();
        state.actions.setPlaybackState(state.queue.length ? "paused" : "idle");
        state.actions.setError(failure.message);
        if (state.playbackControlIntent) this.clearPlaybackControlIntent(state.playbackControlIntent.id);
      }
      throw failure;
    }
  }

  /** Resolves once `settled` holds, the timeout passes, or the signal aborts. */
  private waitForPlaybackConditions(settled: () => boolean, timeoutMs: number, signal: AbortSignal) {
    return new Promise<void>((resolve) => {
      if (settled() || signal.aborted) { resolve(); return; }
      const finish = () => {
        clearReliableTimer(timer);
        unsubscribeAuth();
        unsubscribePlayback();
        signal.removeEventListener("abort", finish);
        resolve();
      };
      const check = () => { if (settled()) finish(); };
      const timer = setReliableTimeout(finish, Math.max(0, timeoutMs));
      const unsubscribeAuth = authStore.subscribe(check);
      const unsubscribePlayback = playbackStore.subscribe(check);
      signal.addEventListener("abort", finish, { once: true });
    });
  }

  /**
   * Hold a stalled stream while the device has no network, keeping the player and whatever it
   * buffered. Native resumes by itself when data flows again, so give it a moment before
   * the caller replaces it.
   */
  private async waitForStreamConnection(options: {
    current: () => boolean; deadlineAt: number; canResumeInPlace: boolean; signal: AbortSignal;
  }): Promise<"online" | "playing"> {
    const isOffline = () => authStore.getState().isOnline === false;
    const isPlaying = () => options.canResumeInPlace && playbackStore.getState().playbackState === "playing";
    if (!isOffline()) return "online";
    this.playbackTrace("stream-recovery:waiting-for-network");
    playbackStore.getState().actions.setPlaybackState("loading");
    playbackStore.getState().actions.setError(null);
    await this.waitForPlaybackConditions(
      () => !options.current() || !isOffline() || isPlaying(),
      options.deadlineAt - Date.now(), options.signal,
    );
    if (!options.current()) throw new Error("Stream recovery cancelled");
    if (isPlaying()) return "playing";
    // Also compared by clock: JS may have been suspended for hours before this resumed.
    if (isOffline() || Date.now() >= options.deadlineAt) throw new Error("Network did not return in time");
    if (options.canResumeInPlace) {
      await this.waitForPlaybackConditions(
        () => !options.current() || isPlaying(), STREAM_RECOVERY_RESUME_GRACE_MS, options.signal,
      );
      if (!options.current()) throw new Error("Stream recovery cancelled");
      if (isPlaying()) return "playing";
    }
    return "online";
  }

  /**
   * Drop one failed recovery attempt without touching the listener's Play request or the
   * loaded session. Recovery still owns both, and decides when to give up.
   */
  private async discardFailedRecoveryAttempt(sessionId: string | null) {
    this.transportStale = true;
    this.closeProvisionalSession(sessionId);
    this.clearActiveStreamSession();
    await withPlaybackStartTimeout(this.engine.unload({ keepNowPlaying: true }), 2_000).catch(() => undefined);
  }

  /**
   * Rebuild expired/broken streamed sources. Resumes from the committed position unless
   * `request` names where a failed file load was heading.
   */
  private async recoverStream(request?: {
    startPositionMs: number; positionIntent: "resume" | "relocate"; forceTranscode: boolean;
  }): Promise<"recovered" | "failed" | "superseded"> {
    const state = playbackStore.getState();
    if (this.streamRecoveryInFlight || state.isPreparingPlayback || !this.wantedPlayback ||
        this.recoveryFailedEpoch === this.playbackActionEpoch || this.temporaryPlaybackSession ||
        !state.libraryItemId || !state.queue.length ||
        state.queue[state.currentTrackIndex]?.source.isLocal) return "superseded";
    const epoch = this.playbackActionEpoch;
    const itemId = state.libraryItemId;
    const ownerId = state.ownerId ?? resolveListeningOwnerKey(itemId);
    const controller = new AbortController();
    this.recoveryAbort = controller;
    this.streamRecoveryInFlight = true;
    const current = () => epoch === this.playbackActionEpoch && !controller.signal.aborted &&
      ownerId === resolveListeningOwnerKey(itemId) && this.wantedPlayback;
    let deadlineTimer: ReliableTimer | undefined;
    const aborted = new Promise<never>((_, reject) => {
      controller.signal.addEventListener("abort", () => {
        reject(new Error("Stream recovery cancelled or timed out"));
      }, { once: true });
    });
    // Waiting for the network has its own limit; this bounds only active work. It is also
    // checked by native monotonic heartbeats when JS timers were suspended.
    const disarmBackstop = () => {
      if (deadlineTimer) clearReliableTimer(deadlineTimer);
      deadlineTimer = undefined;
      if (this.recoveryAbort === controller) this.recoveryMonotonicDeadline = null;
    };
    const armBackstop = async () => {
      disarmBackstop();
      deadlineTimer = setReliableTimeout(() => controller.abort(), STREAM_RECOVERY_BACKSTOP_MS);
      const snapshot = await Promise.race([nativeListeningPosition.snapshot(), aborted]);
      this.recoveryMonotonicDeadline = snapshot?.monotonicTimeMs != null
        ? snapshot.monotonicTimeMs + STREAM_RECOVERY_BACKSTOP_MS : null;
    };
    let canResumeInPlace = !request && !this.transportStale && state.playbackState !== "error";
    try {
      await armBackstop();
      await Promise.race([this.captureNativePosition("stream_recovery"), aborted]);
      disarmBackstop();
      const offlineDeadlineAt = Date.now() + STREAM_RECOVERY_OFFLINE_WAIT_MS;
      let failure: unknown;
      let attempt = 0;
      let reportedReplacedSession = false;
      while (attempt < 2) {
        if (!current()) throw new Error("Stream recovery cancelled");
        const connection = await this.waitForStreamConnection({
          current, deadlineAt: offlineDeadlineAt, canResumeInPlace, signal: controller.signal,
        });
        if (connection === "playing") return "recovered";
        canResumeInPlace = false;
        try {
          await armBackstop();
          if (attempt > 0) {
            this.clearActiveStreamSession();
            await Promise.race([authStore.getState().actions.refreshSession({ force: true }), aborted]);
          }
          if (!current()) throw new Error("Stream recovery cancelled");
          // An earlier slow request must not fail this attempt before it reaches the server.
          this.clearStaleServerUnreachable();
          if (request?.forceTranscode && !reportedReplacedSession) {
            // The transcode is a new session. Report the time listened on this one as it closes.
            reportedReplacedSession = true;
            this.runPlaybackFollowUp("close-replaced-session", () => this.syncProgress("close", {
              state, closeStreamSession: true, forceDirectProgressUpdate: true,
            }));
          }
          const options = { autoPlay: true };
          const internal = {
            preferDownloaded: false,
            recoveryEpoch: epoch,
            recoverySignal: controller.signal,
            attemptTimeoutMs: STREAM_RECOVERY_ATTEMPT_TIMEOUT_MS,
            forceFreshSession: attempt > 0,
            ...(request ? { startPositionMs: request.startPositionMs, startPositionIntent: request.positionIntent,
              forceTranscode: request.forceTranscode && attempt === 0 } : {}),
          };
          await Promise.race([state.episodeId
            ? this.loadEpisode(itemId, state.episodeId, options, internal)
            : this.loadBook(itemId, options, internal), aborted]);
          if (!current()) throw new Error("Stream recovery cancelled");
          if (playbackStore.getState().playbackState !== "playing") throw new Error("Stream did not resume");
          return "recovered";
        } catch (error) {
          failure = error;
          this.clearActiveStreamSession();
          if (error instanceof PlaybackStorageFailureError) throw error;
          if (!current()) throw error;
          // Losing the network again says nothing about the source: wait, then repeat this attempt.
          if (authStore.getState().isOnline !== false) attempt += 1;
        } finally {
          disarmBackstop();
        }
      }
      throw failure;
    } catch (error) {
      if (epoch !== this.playbackActionEpoch) return "superseded";
      if (!this.wantedPlayback && !(error instanceof PlaybackStorageFailureError)) {
        await this.settleRecoveryAfterPause(state);
        return "superseded";
      }
      this.cancelStreamRecovery();
      const failureEpoch = this.playbackActionEpoch;
      this.recoveryFailedEpoch = failureEpoch;
      this.wantedPlayback = false;
      // pause cancels pending native load/seek waiters; ledger evidence remains.
      await withPlaybackStartTimeout(this.engine.pause(), 2_000).catch(() => undefined);
      if (failureEpoch !== this.playbackActionEpoch) return "superseded";
      if (error instanceof PlaybackStorageFailureError) {
        this.publishPlaybackRequest("paused");
        playbackStore.getState().actions.setPlaybackState("paused");
        playbackStore.getState().actions.setError(error.message);
      } else {
        await this.resetRecoveredStream(state,
          "Audio could not resume. Tap Play to retry from your saved listening position.");
      }
      this.logDebug(`stream-recovery:failed ${error instanceof Error ? error.message : String(error)}`);
      return "failed";
    } finally {
      disarmBackstop();
      if (this.recoveryAbort === controller) this.recoveryAbort = null;
      this.streamRecoveryInFlight = false;
      // A cancelled rebuild no longer owns preparation, and its own cleanup skips a newer
      // epoch. Release it here unless a newer load has already claimed it.
      if (epoch !== this.playbackActionEpoch && !this.preparation && !this.activePreparationTarget) {
        playbackStore.getState().actions.setIsPreparingPlayback(false);
      }
    }
  }

  private async resetRecoveredStream(state: PlaybackStoreState, errorMessage: string) {
    const latest = playbackStore.getState();
    await this.resetAfterStreamedPlaybackStartFailure({
      libraryItemId: state.libraryItemId as string, episodeId: state.episodeId,
      secondaryTitle: state.secondaryTitle, bookTitle: state.bookTitle,
      sessionId: latest.sessionId ?? state.sessionId ?? "",
      currentTimeMs: latest.libraryItemId === state.libraryItemId ? latest.positionMs : state.positionMs,
      durationMs: state.durationMs, rate: state.rate, errorMessage,
    });
  }

  /** The listener paused during recovery: end silently, leaving Play able to start again. */
  private async settleRecoveryAfterPause(state: PlaybackStoreState) {
    if (playbackStore.getState().playbackState === "ended") return;
    if (!this.transportStale) {
      playbackStore.getState().actions.setPlaybackState("paused");
      return;
    }
    const epoch = this.playbackActionEpoch;
    const requestRevision = this.playbackRequestRevision;
    // Nothing is loaded any more. An unloaded player makes the next Play fetch a fresh source.
    await this.resetRecoveredStream(state, "");
    if (epoch !== this.playbackActionEpoch || this.playbackRequestRevision > requestRevision + 1) return;
    playbackStore.getState().actions.setPlaybackState("idle");
    playbackStore.getState().actions.setError(null);
  }

  private createPlaybackControlIntentId(kind: "start" | "play" | "pause") {
    return `${kind}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  }

  private isCurrentTemporaryPlaybackOperation(operationId: number) {
    return (
      this.temporaryPlaybackOperationId === operationId &&
      this.temporaryPlaybackSession?.id === operationId &&
      !this.temporaryPlaybackSession.stoppedAtEnd
    );
  }

  // Playback breadcrumbs. console.log is the reliable device-log channel:
  // RCTLog forwards it to os_log at Info level, which idevicesyslog relays
  // even in Release builds — verified on hardware 2026-07-03. (NSLog-based
  // mirrors do NOT relay through idevicesyslog on current iOS, so the native
  // carPlayLog mirror is only a Console.app convenience, not the main path.)
  // Fires once per load step — negligible cost.
  private playbackTrace(message: string) {
    console.log("[player-service][trace]", message);
    try {
      NativeModules.AudioPro?.carPlayLog?.(`trace ${message}`);
    } catch {
      // Tracing must never break playback.
    }
  }

  private beginPlaybackControlIntent(payload: {
    kind: "start" | "play" | "pause";
    libraryItemId: string | null;
    episodeId?: string | null;
    requestedAudibleState: "playing" | "paused";
  }): PlaybackControlResult {
    if (this.playbackControlIntentClearTimeout) {
      clearReliableTimer(this.playbackControlIntentClearTimeout);
      this.playbackControlIntentClearTimeout = null;
    }

    const intentId = this.createPlaybackControlIntentId(payload.kind);
    playbackStore.getState().actions.setPlaybackControlIntent({
      id: intentId,
      kind: payload.kind,
      libraryItemId: payload.libraryItemId,
      episodeId: payload.episodeId ?? null,
      requestedAudibleState: payload.requestedAudibleState,
      startedAt: Date.now(),
    });
    this.playbackControlIntentClearTimeout = setReliableTimeout(() => {
      this.playbackControlIntentClearTimeout = null;
      this.reconcilePlaybackDeadline();
    }, PLAYBACK_CONTROL_INTENT_STALE_MS);
    return { status: "accepted", intentId };
  }

  private hasBlockingPlaybackControlIntent() {
    const intent = playbackStore.getState().playbackControlIntent;
    if (!intent) return false;
    if (isPlaybackControlIntentBlocking(intent, Date.now())) return true;

    playbackStore.getState().actions.setPlaybackControlIntent(null);
    return false;
  }

  private finishPlaybackControlIntent(intentId: string) {
    const state = playbackStore.getState();
    if (state.isPreparingPlayback) return;
    this.clearPlaybackControlIntent(intentId);
  }

  private clearPlaybackControlIntent(intentId: string) {
    const activeIntent = playbackStore.getState().playbackControlIntent;
    if (activeIntent?.id === intentId) {
      if (this.playbackControlIntentClearTimeout) clearReliableTimer(this.playbackControlIntentClearTimeout);
      this.playbackControlIntentClearTimeout = null;
      playbackStore.getState().actions.setPlaybackControlIntent(null);
    }
  }

  private runPlaybackFollowUp(label: string, task: () => Promise<unknown> | unknown) {
    try {
      void Promise.resolve(task()).catch((error) => {
        if (__DEV__) {
          console.warn(`[player-service] follow-up failed: ${label}`, {
            error,
          });
        }
      });
    } catch (error) {
      if (__DEV__) {
        console.warn(`[player-service] follow-up failed: ${label}`, { error });
      }
    }
  }

  private clearSkipBurstTimers() {
    if (this.skipBurstSettleTimeout) {
      clearReliableTimer(this.skipBurstSettleTimeout);
      this.skipBurstSettleTimeout = null;
    }
    if (this.skipBurstMaxTimeout) {
      clearReliableTimer(this.skipBurstMaxTimeout);
      this.skipBurstMaxTimeout = null;
    }
  }

  private cancelPendingSkipBurst() {
    this.clearSkipBurstTimers();
    this.pendingSkipBurst = null;
  }

  private getSkipBasePositionMs(state: PlaybackStoreState) {
    if (this.pendingSkipBurst?.libraryItemId === state.libraryItemId) {
      return this.pendingSkipBurst.targetPositionMs;
    }

    const displayedPosition = state.libraryItemId
      ? displayedListeningPositionStore.getState().byLibraryItemId[state.libraryItemId]
      : null;
    return displayedPosition?.positionMs ?? state.positionMs;
  }

  private scheduleSkipBurstFlush() {
    const burst = this.pendingSkipBurst;
    if (!burst) return;

    if (this.skipBurstSettleTimeout) {
      clearReliableTimer(this.skipBurstSettleTimeout);
    }
    this.skipBurstSettleTimeout = setReliableTimeout(() => {
      this.skipBurstSettleTimeout = null;
      void this.flushPendingSkipBurst();
    }, SKIP_BURST_SETTLE_MS);

    if (!this.skipBurstMaxTimeout) {
      const remainingMaxMs = Math.max(0, SKIP_BURST_MAX_MS - (Date.now() - burst.startedAt));
      this.skipBurstMaxTimeout = setReliableTimeout(() => {
        this.skipBurstMaxTimeout = null;
        void this.flushPendingSkipBurst();
      }, remainingMaxMs);
    }
  }

  private async flushPendingSkipBurst() {
    const burst = this.pendingSkipBurst;
    if (!burst || this.skipSeekInFlight) return;

    this.pendingSkipBurst = null;
    this.clearSkipBurstTimers();

    const seekPromise = this.seekToImmediate(burst.targetPositionMs, {
      confirmDisplayedPosition: playbackStore.getState().playbackState !== "playing",
      rollbackOptimisticPositionMs: burst.targetPositionMs,
      syncProgress: true,
      allowDuringPlaybackControlIntent: true,
    }).catch((error) => {
      if (__DEV__) {
        console.warn("[player-service] skip-burst:seek-failed", {
          libraryItemId: burst.libraryItemId,
          targetPositionMs: burst.targetPositionMs,
          error,
        });
      }
    });

    this.skipSeekInFlight = seekPromise;
    try {
      await seekPromise;
    } finally {
      if (this.skipSeekInFlight === seekPromise) {
        this.skipSeekInFlight = null;
      }
    }

    const nextBurst = this.pendingSkipBurst as SkipBurst | null;
    if (!nextBurst) return;

    const quietWindowElapsed = Date.now() - nextBurst.lastUpdatedAt >= SKIP_BURST_SETTLE_MS;
    const maxWindowElapsed = Date.now() - nextBurst.startedAt >= SKIP_BURST_MAX_MS;
    if (quietWindowElapsed || maxWindowElapsed) {
      await this.flushPendingSkipBurst();
    } else {
      this.scheduleSkipBurstFlush();
    }
  }

  private async flushPendingSkipBurstBeforeExit() {
    await this.flushPendingSkipBurst();
    if (this.skipSeekInFlight) {
      await this.skipSeekInFlight.catch(() => undefined);
    }
  }

  private async waitForDownloadedPlaybackProgress() {
    const startedAt = Date.now();
    const initialTrackPositionMs = await this.engine.getPositionMs();
    let lastPositionMs = initialTrackPositionMs;

    while (Date.now() - startedAt < LOCAL_PLAYBACK_PROGRESS_TIMEOUT_MS) {
      await new Promise<void>((resolve) => setReliableTimeout(resolve, LOCAL_PLAYBACK_PROGRESS_POLL_INTERVAL_MS));
      const positionMs = await this.engine.getPositionMs();
      lastPositionMs = positionMs;
      if (positionMs >= initialTrackPositionMs + LOCAL_PLAYBACK_PROGRESS_MIN_DELTA_MS) {
        return;
      }
    }

    const snapshot = this.engine.getDebugSnapshot();
    void snapshot;
    void lastPositionMs;
    throw new Error("Downloaded playback did not advance after play");
  }

  init() {
    if (this.initialized) return;
    this.initialized = true;
    if (this.playbackControlIntentClearTimeout) {
      clearReliableTimer(this.playbackControlIntentClearTimeout);
      this.playbackControlIntentClearTimeout = null;
    }
    playbackStore.getState().actions.setPlaybackControlIntent(null);
    this.engine.setEvents({
      onRequestedPlaybackState: (requestedState) => {
        void this.handleNativePlaybackRequest(requestedState).catch((error) => {
          this.logDebug(`native-playback-request: ${error instanceof Error ? error.message : String(error)}`);
        });
      },
      onEnded: () => {
        const actionEpoch = this.playbackActionEpoch;
        void this.handleTrackEnded().catch((error) => {
          if (actionEpoch !== this.playbackActionEpoch || error instanceof PlaybackCancelledError) return;
          playbackStore.getState().actions.setError(error instanceof Error ? error.message : String(error));
          playbackStore.getState().actions.setPlaybackState("error");
        });
      },
      onError: (error) => {
        if (this.temporaryPlaybackSession) {
          temporaryPlaybackStore.getState().actions.setError(error.message);
        } else {
          playbackStore.getState().actions.setError(error.message);
          playbackStore.getState().actions.setPlaybackState("error");
        }
        this.logDebug(`engine error: ${error.message}`);
      },
      onStatus: (status) => {
        void this.handleStatus(status).catch((error) => {
          playbackStore.getState().actions.setError(error instanceof Error ? error.message : String(error));
          playbackStore.getState().actions.setPlaybackState("error");
        });
      },
      onRemoteNext: () => {
        if (settingsStore.getState().remoteCommandMode !== "next-prev") return;
        if (this.temporaryPlaybackSession) {
          void this.skipBy(settingsStore.getState().seekForwardSeconds);
          return;
        }
        void this.nextChapter();
      },
      onRemotePrevious: () => {
        if (settingsStore.getState().remoteCommandMode !== "next-prev") return;
        if (this.temporaryPlaybackSession) {
          void this.skipBy(settingsStore.getState().seekBackwardSeconds, true);
          return;
        }
        void this.previousChapter();
      },
    });
    this.unsubscribeSettings = settingsStore.subscribe((state, previousState) => {
      if (
        state.playbackRateRangeMin !== previousState.playbackRateRangeMin ||
        state.playbackRateRangeMax !== previousState.playbackRateRangeMax
      ) {
        void this.reconcilePlaybackRateRange();
      }
    });
    this.unsubscribeBookDownloads = deviceBooksStore.subscribe((state, previousState) => {
      const playback = playbackStore.getState();
      const libraryItemId = playback.episodeId ? null : playback.libraryItemId;
      if (!libraryItemId) return;
      this.handlePlaybackDownloadAvailabilityChange({
        target: { kind: "book", libraryItemId },
        wasDownloadReady: selectIsBookFullyDownloaded(previousState, libraryItemId),
        isDownloadReady: selectIsBookFullyDownloaded(state, libraryItemId),
      });
    });
    this.unsubscribeEpisodeDownloads = deviceEpisodeDownloadsStore.subscribe(
      (state, previousState) => {
        const playback = playbackStore.getState();
        if (!playback.libraryItemId || !playback.episodeId) return;
        const target = {
          kind: "episode" as const,
          libraryItemId: playback.libraryItemId,
          episodeId: playback.episodeId,
        };
        this.handlePlaybackDownloadAvailabilityChange({
          target,
          wasDownloadReady: selectIsEpisodePlaybackDownloadReady(previousState, target),
          isDownloadReady: selectIsEpisodePlaybackDownloadReady(state, target),
        });
      },
    );
  }

  destroy() {
    this.initialized = false;
    this.activeStreamSession = null;
    this.unsubscribeSettings?.();
    this.unsubscribeSettings = null;
    this.unsubscribeBookDownloads?.();
    this.unsubscribeBookDownloads = null;
    this.unsubscribeEpisodeDownloads?.();
    this.unsubscribeEpisodeDownloads = null;
    this.pendingPlaybackSourceTransition = null;
    this.trackEndTransitionInFlight = false;
    this.cancelPendingSkipBurst();
  }

  private handlePlaybackDownloadAvailabilityChange(payload: {
    target: PlaybackSourceTransitionTarget;
    wasDownloadReady: boolean;
    isDownloadReady: boolean;
  }) {
    const state = playbackStore.getState();
    const transition = resolvePlaybackSourceTransition({
      playback: {
        libraryItemId: state.libraryItemId,
        episodeId: state.episodeId,
        sessionId: state.sessionId,
        hasLoadedQueue: state.queue.length > 0,
        playbackState: state.playbackState,
      },
      ...payload,
    });
    if (!transition) return;

    this.pendingPlaybackSourceTransition = transition;
    if (this.playbackSourceTransitionInFlight) return;
    this.playbackSourceTransitionInFlight = true;
    void this.drainPlaybackSourceTransitions();
  }

  private async drainPlaybackSourceTransitions() {
    try {
      while (this.pendingPlaybackSourceTransition) {
        const transition = this.pendingPlaybackSourceTransition;
        this.pendingPlaybackSourceTransition = null;
        await this.applyPlaybackSourceTransition(transition);
      }
    } finally {
      this.playbackSourceTransitionInFlight = false;
      if (this.pendingPlaybackSourceTransition) {
        this.playbackSourceTransitionInFlight = true;
        void this.drainPlaybackSourceTransitions();
      }
    }
  }

  private async applyPlaybackSourceTransition(transition: PlaybackSourceTransition) {
    const state = playbackStore.getState();
    const targetMatches =
      state.libraryItemId === transition.target.libraryItemId &&
      (transition.target.kind === "episode"
        ? state.episodeId === transition.target.episodeId
        : state.episodeId === null);
    if (!targetMatches || !state.queue.length) return;

    const isDownloadReady =
      transition.target.kind === "episode"
        ? selectIsEpisodePlaybackDownloadReady(
            deviceEpisodeDownloadsStore.getState(),
            transition.target,
          )
        : selectIsBookFullyDownloaded(deviceBooksStore.getState(), transition.target.libraryItemId);
    const currentIsLocal = state.sessionId === LOCAL_SESSION_ID;
    if (currentIsLocal === isDownloadReady) return;

    const positionMs = state.positionMs;
    const shouldResumePlaying = state.playbackState === "playing";
    const episodeTitle = state.bookTitle;
    const podcastTitle = state.secondaryTitle;

    try {
      await this.closeActiveBookForTransition();
      if (transition.target.kind === "episode") {
        await this.loadEpisode(
          transition.target.libraryItemId,
          transition.target.episodeId,
          {
            autoPlay: false,
            episodeTitle,
            podcastTitle,
          },
          { preferDownloaded: isDownloadReady, preserveRequestedState: true },
        );
      } else {
        await this.loadBook(
          transition.target.libraryItemId,
          { autoPlay: false },
          { preferDownloaded: isDownloadReady, preserveRequestedState: true },
        );
      }
      await this.seekToImmediate(positionMs, {
        syncProgress: false,
        allowDuringPlaybackControlIntent: true,
      });
      if (shouldResumePlaying && this.wantedPlayback) {
        await this.performPlay({ applyAutoRewind: false });
      }
    } catch (error) {
      if (__DEV__) {
        console.warn("[player-service] playback-source-transition:failed", {
          target: transition.target,
          source: isDownloadReady ? "local" : "stream",
          error,
        });
      }
    }
  }

  private logQueue(context: string, queue: PlaybackQueueItem[]) {
    void context;
    void queue;
  }

  private logPlaybackResult(event: "started" | "failed", details?: Record<string, unknown>) {
    void event;
    void details;
  }

  async loadBook(
    libraryItemId: string,
    options?: { autoPlay?: boolean; suppressErrorState?: boolean },
    internalOptions?: {
      preferDownloaded?: boolean;
      recoveryEpoch?: number;
      recoverySignal?: AbortSignal;
      preserveRequestedState?: boolean;
      forceFreshSession?: boolean;
      attemptTimeoutMs?: number;
      startPositionMs?: number;
      startPositionIntent?: "resume" | "relocate";
      forceTranscode?: boolean;
    },
  ) {
    if (internalOptions?.recoveryEpoch === undefined) this.cancelStreamRecovery();
    const actionEpoch = internalOptions?.recoveryEpoch ?? this.playbackActionEpoch;
    const attempt = this.beginPlaybackAttempt(internalOptions?.recoverySignal, internalOptions?.attemptTimeoutMs);
    const ownerId = resolveListeningOwnerKey(libraryItemId);
    const serverUrl = authStore.getState().serverUrl;
    const controlledPreparation = this.preparation?.libraryItemId === libraryItemId && this.preparation.episodeId === null;
    if (!controlledPreparation && internalOptions?.recoveryEpoch === undefined && !internalOptions?.preserveRequestedState) this.publishPlaybackRequest(options?.autoPlay ? "playing" : "paused", { libraryItemId, episodeId: null });
    playbackStore.getState().actions.setIsPreparingPlayback(true);
    const preparationTarget = { libraryItemId, episodeId: null, explicitlyRequested: controlledPreparation ||
      Boolean(internalOptions?.preserveRequestedState && playbackStore.getState().playbackControlIntent) };
    this.activePreparationTarget = preparationTarget;
    invalidateBookmarkRelocationUndo();
    const existingState = playbackStore.getState();
    this.playbackTrace(
      `loadBook:start ${libraryItemId} (from=${existingState.libraryItemId ?? "none"})`,
    );
    const preferDownloaded = internalOptions?.preferDownloaded ?? true;
    let attemptedDownloadedAudio = false;
    // False until current playback has been torn down (or none existed). A
    // failure BEFORE teardown must leave the currently playing book fully
    // intact — resolving the new session first means a non-startable book
    // (e.g. streamed with no server URL on a headless CarPlay launch) fails
    // as a no-op instead of killing audio and leaving a zombie Now Playing.
    let tornDownExistingPlayback = false;
    let createdStreamSessionId: string | null = null;
    let confirmedResumePositionMs = playbackStore.getState().libraryItemId === libraryItemId ? playbackStore.getState().positionMs : 0;
    let streamMetrics: StreamStartMetrics | null = null;
    let streamFailureStage: StreamStartFailureStage = "other";
    let policyChoseHls = false;
    let hlsOpenFailed = false;
    const progressAbort = new AbortController();
    const abortProgressFetch = () => progressAbort.abort();
    if (attempt.controller.signal.aborted) abortProgressFetch();
    else attempt.controller.signal.addEventListener("abort", abortProgressFetch, { once: true });

    if (__DEV__) {
      console.log("[player-service] loadBook:start", { libraryItemId });
    }

    try {
      await this.awaitPlaybackStep(this.captureNativePosition("book_load"), actionEpoch);
      let nativeResume = await this.awaitPlaybackStep(this.readNativeResume(libraryItemId, null, ownerId), actionEpoch);
      const downloadedSession = preferDownloaded
        ? this.resolveDownloadedSession(libraryItemId)
        : null;
      const shouldUseDownloadedAudio = Boolean(downloadedSession);
      attemptedDownloadedAudio = shouldUseDownloadedAudio;
      let resolvedLibraryItemId = libraryItemId;
      let resolvedBookTitle: string | null = null;
      let resolvedSessionId = LOCAL_SESSION_ID;
      let queue: PlaybackQueueItem[] = [];
      let durationMs = 0;
      let chapterIndex: ReturnType<typeof buildChapterIndex> = [];

      // Preflight (current playback untouched): fetch the streamed session
      // BEFORE closing the active book so a failure keeps it playing.
      // Imported Audiobooks never stream: no local audio means nothing can play.
      if (!downloadedSession && isImportedAudiobookId(libraryItemId)) {
        throw new ImportedAudioUnavailableError();
      }
      if (!downloadedSession && !this.canUseServer()) {
        throw new StreamedPlaybackStartFailureError(
          "Audiobookshelf is unreachable. Only downloaded audiobooks can play.",
        );
      }
      // For downloaded books, start the optional server-progress read early unless
      // local evidence already decides the position. For streamed books, avoid
      // competing with POST /api/items/:id/play because POST /play already returns
      // session.currentTime on the critical path.
      const earlySessionKind: ProgressLogSessionKind = downloadedSession ? "downloaded" : "streamed";
      const earlyQueuedIntent = this.getQueuedProgressForCandidateIds([libraryItemId]);
      const earlyPendingExplicitPositionMs = resolvePendingMarkUnreadPositionMs(
        nativeResume,
        earlyQueuedIntent,
      );
      const earlyLocalOverridesServer = nativeResumeOverridesServer(
        nativeResume,
        earlyPendingExplicitPositionMs,
      );
      const earlyFreshServerProgressRequest =
        downloadedSession && !earlyLocalOverridesServer
          ? this.startFreshServerProgressFetch({
              libraryItemId,
              bookTitle: downloadedSession.bookTitle ?? null,
              sessionKind: earlySessionKind,
              signal: progressAbort.signal,
            })
          : null;
      let streamedSession: Awaited<ReturnType<typeof playbackApi.getPlayInfo>> | null = null;
      if (!downloadedSession) {
        const playInfoStartedAt = Date.now();
        streamMetrics = {
          startedAtMs: playInfoStartedAt,
          libraryItemId,
          episodeId: null,
          title: null,
          playInfoMs: null,
          playInfoRetries: 0,
          reusedSession: false,
          playMethod: null,
          mimeType: null,
          startPositionMs: 0,
          nativeReadyMs: null,
          seekMs: null,
          loadMs: null,
          playingMs: null,
          nativeAutoStarted: false,
          hlsFallbackTriggered: false,
          hlsFallbackReason: null,
          hlsPlayInfoMs: null,
          logged: false,
        };
        const initialPlayDecision = internalOptions?.forceTranscode
          ? null
          : streamHlsPolicy.decideInitialPlayStrategy({
              serverUrl,
              libraryItemId,
              episodeId: null,
            });
        policyChoseHls = Boolean(initialPlayDecision?.preferHls);
        const requestForceTranscode = Boolean(
          internalOptions?.forceTranscode || initialPlayDecision?.preferHls,
        );
        if (initialPlayDecision?.preferHls) {
          streamMetrics.initialHlsReason = initialPlayDecision.reason;
        }
        const reusableSession = this.getReusableStreamSession({
          libraryItemId,
          episodeId: null,
          ownerId,
          serverUrl,
          forceFreshSession:
            internalOptions?.forceFreshSession ||
            internalOptions?.forceTranscode ||
            (requestForceTranscode && this.activeStreamSession?.session.playMethod !== PLAY_METHOD_TRANSCODE),
        });
        if (reusableSession) {
          streamedSession = reusableSession;
          streamMetrics.reusedSession = true;
          streamMetrics.playInfoMs = 0;
          streamMetrics.playMethod =
            typeof reusableSession.playMethod === "number" ? reusableSession.playMethod : null;
        } else {
          streamFailureStage = "play_info";
          streamedSession = await this.awaitPlaybackStep(
            this.openStreamSession({
              forceTranscode: requestForceTranscode,
              chosenByPolicy: Boolean(initialPlayDecision?.preferHls),
              canContinue: () =>
                actionEpoch === this.playbackActionEpoch && !attempt.controller.signal.aborted,
              onHlsFailure: () => {
                hlsOpenFailed = true;
                streamHlsPolicy.recordHlsFailure(serverUrl, libraryItemId, null);
                if (streamMetrics) streamMetrics.directPlayFallbackTriggered = true;
              },
              open: (forceTranscode) =>
                playbackApi.getPlayInfo(libraryItemId, {
                  signal: attempt.controller.signal,
                  ...(forceTranscode ? { forceTranscode: true } : {}),
                  onRetry: () => {
                    if (streamMetrics) streamMetrics.playInfoRetries += 1;
                  },
                }),
            }).then((session) => {
              createdStreamSessionId = session.id;
              if (actionEpoch !== this.playbackActionEpoch || attempt.controller.signal.aborted) {
                this.closeProvisionalSession(createdStreamSessionId);
                createdStreamSessionId = null;
              }
              return session;
            }),
            actionEpoch,
            PLAY_INFO_STAGE_TIMEOUT_MS,
          );
          streamMetrics.playInfoMs = Math.max(0, Date.now() - playInfoStartedAt);
          streamMetrics.playMethod =
            typeof streamedSession?.playMethod === "number" ? streamedSession.playMethod : null;
          streamFailureStage = "other";
        }
        if (streamedSession?.playMethod === PLAY_METHOD_TRANSCODE) {
          streamHlsPolicy.reconcileCurrentFiles(serverUrl, libraryItemId, null,
            resolveSourceFileKeys(streamedSession, null));
        }
      }
      if (actionEpoch !== this.playbackActionEpoch || ownerId !== resolveListeningOwnerKey(libraryItemId)) return;

      // Commit point — the new book is startable; NOW tear down the old one.
      const stateBeforeTransition = playbackStore.getState();
      if (
        stateBeforeTransition.libraryItemId &&
        stateBeforeTransition.libraryItemId !== libraryItemId &&
        stateBeforeTransition.queue.length > 0
      ) {
        await this.awaitPlaybackStep(this.closeActiveBookForTransition(), actionEpoch);
        this.playbackTrace(`loadBook:transition-closed ${stateBeforeTransition.libraryItemId}`);
      }
      if (actionEpoch !== this.playbackActionEpoch) return;
      tornDownExistingPlayback = true;
      this.sessionServerUrl = serverUrl;

      this.seedDisplayedResumePositionForLoad({
        candidateIds: this.buildCandidateIds(libraryItemId),
        cachedUserServerState: this.getCachedUserServerStateSnapshot().state,
        libraryItemId,
        durationMs: 0,
      });

      playbackStore.getState().actions.setPlaybackState("loading");
      playbackStore.getState().actions.setError(null);

      if (downloadedSession) {
        resolvedLibraryItemId = downloadedSession.libraryItemId;
        resolvedBookTitle = downloadedSession.bookTitle;
        resolvedSessionId = downloadedSession.sessionId;
        queue = downloadedSession.queue;
        durationMs = downloadedSession.durationMs;
        chapterIndex = downloadedSession.chapterIndex;
        this.logQueue("downloaded", queue);
      } else if (streamedSession) {
        resolvedLibraryItemId = streamedSession.libraryItem.id;
        resolvedBookTitle = streamedSession.libraryItem.media.metadata.title || "Unknown";
        resolvedSessionId = streamedSession.id;
        const builtQueue = buildPlaybackQueue(streamedSession);
        queue = builtQueue.queue;
        durationMs = builtQueue.durationMs;
        chapterIndex = buildChapterIndex(streamedSession.chapters, streamedSession.audioTracks);
        this.rememberActiveStreamSession(streamedSession, {
          libraryItemId: resolvedLibraryItemId,
          episodeId: null,
          ownerId,
          serverUrl,
        });
        this.logQueue("streaming", queue);
      }

      if (resolvedLibraryItemId !== libraryItemId) nativeResume = await this.awaitPlaybackStep(this.readNativeResume(resolvedLibraryItemId, null, ownerId), actionEpoch);
      const sessionKind = shouldUseDownloadedAudio ? "downloaded" : "streamed";
      this.playbackTrace(
        `loadBook:session-resolved ${resolvedLibraryItemId} kind=${sessionKind} tracks=${queue.length}`,
      );
      const rateCandidateIds = this.buildCandidateIds(resolvedLibraryItemId, libraryItemId);
      const cachedUserServerState = await this.awaitPlaybackStep(this.getCachedUserServerState({
        fetchIfMissing: false,
      }), actionEpoch);
      this.seedDisplayedResumePositionForLoad({
        candidateIds: rateCandidateIds,
        cachedUserServerState: cachedUserServerState.state,
        libraryItemId: resolvedLibraryItemId,
        durationMs,
      });
      const storedBookRate = this.resolveStoredBookRate(rateCandidateIds);
      const queuedIntent = this.getQueuedProgressForCandidateIds(rateCandidateIds);
      const pendingExplicitPositionMs = resolvePendingMarkUnreadPositionMs(nativeResume, queuedIntent);
      const localOverridesServer = nativeResumeOverridesServer(nativeResume, pendingExplicitPositionMs);
      if (localOverridesServer) {
        progressAbort.abort();
      }
      const cachedBookProgress = this.getCachedProgressForCandidateIds(
        rateCandidateIds,
        cachedUserServerState.state,
      );
      const streamedSessionCurrentTimeSeconds =
        !shouldUseDownloadedAudio &&
        typeof streamedSession?.currentTime === "number" &&
        Number.isFinite(streamedSession.currentTime)
          ? Math.max(0, Math.floor(streamedSession.currentTime))
          : null;
      const streamedZeroConflictsWithUnfinishedCache =
        streamedSessionCurrentTimeSeconds === 0 &&
        Boolean(cachedBookProgress) &&
        !cachedBookProgress?.isFinished &&
        Math.floor(cachedBookProgress?.currentTime ?? 0) > STALE_ZERO_PROGRESS_GUARD_SECONDS;
      // A reused session still carries the position it was opened with, which may since have moved.
      const reusedStreamSession = Boolean(streamMetrics?.reusedSession);
      const canUseStreamedSessionProgress =
        !shouldUseDownloadedAudio &&
        !reusedStreamSession &&
        streamedSessionCurrentTimeSeconds !== null &&
        !streamedZeroConflictsWithUnfinishedCache;

      let freshServerProgress: Awaited<ReturnType<typeof meApi.getProgress>> | null = null;
      if (
        localOverridesServer ||
        // Recovery resumes from the position it just saved; it must not wait for the server.
        (reusedStreamSession &&
          (internalOptions?.startPositionMs !== undefined || internalOptions?.recoveryEpoch !== undefined))
      ) {
        freshServerProgress = null;
      } else if (canUseStreamedSessionProgress && streamedSession) {
        const sessionDurationSeconds = Math.max(
          0,
          Math.floor(streamedSession.duration ?? msToSeconds(durationMs)),
        );
        const sessionIsFinished =
          Boolean(cachedBookProgress?.isFinished && streamedSessionCurrentTimeSeconds === 0) ||
          (sessionDurationSeconds > 0 &&
            streamedSessionCurrentTimeSeconds >= sessionDurationSeconds - 3);
        const sessionProgressSnapshot = {
          id: `${resolvedLibraryItemId}:session`,
          libraryItemId: resolvedLibraryItemId,
          mediaItemId: resolvedLibraryItemId,
          duration: sessionDurationSeconds,
          progress:
            sessionDurationSeconds > 0
              ? Math.max(0, Math.min(1, streamedSessionCurrentTimeSeconds / sessionDurationSeconds))
              : 0,
          currentTime: streamedSessionCurrentTimeSeconds,
          isFinished: sessionIsFinished,
          hideFromContinueListening: cachedBookProgress?.hideFromContinueListening ?? false,
          lastUpdate:
            typeof streamedSession.updatedAt === "number" && streamedSession.updatedAt > 0
              ? streamedSession.updatedAt
              : Date.now(),
          startedAt: streamedSession.startedAt ?? Date.now(),
          finishedAt: sessionIsFinished ? (cachedBookProgress?.finishedAt ?? Date.now()) : null,
        };
        const appliedSnapshot = this.applyServerProgressSnapshotToCache(
          resolvedLibraryItemId,
          sessionProgressSnapshot as Awaited<ReturnType<typeof meApi.getProgress>>,
        );
        freshServerProgress =
          appliedSnapshot.status === "applied" ? appliedSnapshot.progress : null;
      } else {
        const freshServerProgressRequest =
          resolvedLibraryItemId === libraryItemId && earlyFreshServerProgressRequest
            ? earlyFreshServerProgressRequest
            : this.startFreshServerProgressFetch({
                libraryItemId: resolvedLibraryItemId,
                bookTitle: resolvedBookTitle,
                sessionKind,
                signal: progressAbort.signal,
              });
        freshServerProgress = await this.awaitPlaybackStep(
          this.awaitFreshServerProgressForLoad({
            request: freshServerProgressRequest,
            libraryItemId: resolvedLibraryItemId,
            bookTitle: resolvedBookTitle,
            sessionKind,
            abort: abortProgressFetch,
          }),
          actionEpoch,
        );
      }
      const fallbackResumePositionMs = this.resolveResumePositionMs({
        candidateIds: rateCandidateIds,
        cachedUserServerState: cachedUserServerState.state,
        freshServerProgress,
        libraryItemId: resolvedLibraryItemId,
        bookTitle: resolvedBookTitle,
        sessionKind,
        serverStateSource: cachedUserServerState.source,
      });
      if (actionEpoch !== this.playbackActionEpoch || ownerId !== resolveListeningOwnerKey(libraryItemId)) return;
      const resumePositionMs = internalOptions?.startPositionMs ?? (nativeResume ? resolveNativeResumePosition({
        fallbackPositionMs: fallbackResumePositionMs, nativeResume, pendingExplicitPositionMs,
      }) : fallbackResumePositionMs);
      confirmedResumePositionMs = resumePositionMs;
      const resumePositionIntent = internalOptions?.startPositionIntent ? internalOptions.startPositionIntent : nativeResume && resumePositionMs !== nativeResume.positionMs ? "relocate" as const : "resume" as const;
      const provisionalAutoRewindDecision =
        !shouldUseDownloadedAudio && options?.autoPlay && internalOptions?.recoveryEpoch === undefined
          ? this.consumeAutoRewindDecision({
              libraryItemId: resolvedLibraryItemId,
              positionMs: resumePositionMs,
              durationMs,
              chapterIndex,
              isFinished: durationMs > 0 && resumePositionMs >= durationMs - secondsToMs(3),
            })
          : null;
      const playbackStartPositionMs =
        provisionalAutoRewindDecision?.status === "applied"
          ? provisionalAutoRewindDecision.toPositionMs
          : resumePositionMs;
      const startsAtSyncedPosition = internalOptions?.startPositionMs === undefined &&
        !localOverridesServer && provisionalAutoRewindDecision?.status !== "applied";
      displayedListeningPositionStore.getState().actions.setResumeResolution({
        libraryItemId: resolvedLibraryItemId,
        positionMs: playbackStartPositionMs,
        durationMs,
        hasLocalEvidence: localOverridesServer,
      });

      this.listeningTime.reset();
      this.lastSyncAttemptAt = 0;
      this.lastSyncAt = 0;
      this.lastTrackedPositionMs = 0;

      const fetchStreamStartSession = async (
        request?: { forceTranscode?: boolean; parallelSession?: boolean },
      ): Promise<StreamStartSession> => {
        const session = await playbackApi.getPlayInfo(resolvedLibraryItemId, {
          signal: attempt.controller.signal,
          ...request,
          onRetry: () => {
            if (streamMetrics) streamMetrics.playInfoRetries += 1;
          },
        });
        const built = buildPlaybackQueue(session);
        return {
          session,
          sessionId: session.id,
          queue: built.queue,
          durationMs: built.durationMs,
          chapterIndex: buildChapterIndex(session.chapters, session.audioTracks),
          playMethod: typeof session.playMethod === "number" ? session.playMethod : null,
        };
      };
      const directPlayDecision = streamHlsPolicy.decideInitialPlayStrategy({
        serverUrl,
        libraryItemId: resolvedLibraryItemId,
        episodeId: null,
      });
      const streamsDirectly =
        !shouldUseDownloadedAudio && isDirectPlayEligibleForHlsFallback(streamedSession, queue);
      // HLS that just failed to open is no fallback: give DirectPlay the whole budget.
      const hlsFallback =
        streamsDirectly && !hlsOpenFailed
          ? {
              initialTimeoutMs: directPlayDecision.preferHls
                ? DIRECT_PLAY_HLS_FALLBACK_TIMEOUT_MS
                : directPlayDecision.directPlayTimeoutMs,
              fetchTranscodedSession: (request?: { parallelSession?: boolean }) =>
                fetchStreamStartSession({ forceTranscode: true, ...request }),
            }
          : undefined;
      const fetchDirectPlaySession =
        policyChoseHls && !hlsOpenFailed && !shouldUseDownloadedAudio && !streamsDirectly
          ? () => fetchStreamStartSession()
          : undefined;

      if (!shouldUseDownloadedAudio && options?.autoPlay) {
        createdStreamSessionId = null;
        if (streamMetrics) {
          streamMetrics.libraryItemId = resolvedLibraryItemId;
          streamMetrics.title = resolvedBookTitle;
          streamMetrics.startPositionMs = playbackStartPositionMs;
        }
        await this.startProvisionalStreamedPlayback({
          libraryItemId: resolvedLibraryItemId,
          bookTitle: resolvedBookTitle,
          sessionId: resolvedSessionId,
          queue,
          durationMs,
          chapterIndex,
          resumePositionMs: playbackStartPositionMs,
          rate: storedBookRate,
          autoRewindDecision: provisionalAutoRewindDecision,
          positionIntent: resumePositionIntent,
          startsAtSyncedPosition,
          ownerId,
          actionEpoch,
          isRecovery: internalOptions?.recoveryEpoch !== undefined,
          streamMetrics: streamMetrics ?? undefined,
          hlsFallback,
          fetchDirectPlaySession,
        });
        return;
      }

      playbackStore.getState().actions.setSession({
        libraryItemId: resolvedLibraryItemId,
        bookTitle: resolvedBookTitle,
        sessionId: resolvedSessionId,
        queue,
        durationMs,
        chapterIndex,
      });
      if (__DEV__) {
        console.log("[player-service] session:set", {
          libraryItemId: resolvedLibraryItemId,
          sessionId: resolvedSessionId,
          durationMs,
          chapterCount: chapterIndex.length,
          trackCount: queue.length,
        });
      }
      playbackStore.getState().actions.setRate(storedBookRate);
      this.sessionServerUrl = serverUrl;
      this.applyNativeIdentity({}, ownerId);

      const targetTrack = findTrackForPosition(queue, playbackStartPositionMs) ?? queue[0];
      const targetIndex = queue.indexOf(targetTrack);
      const trackPositionMs = Math.max(0, playbackStartPositionMs - targetTrack.startOffsetMs);

      const pausedPrepareStartedAt = Date.now();
      // Replace the session this load started with. False when a newer request took over.
      const loadReplacementSession = async (
        fetchSession: () => Promise<StreamStartSession>,
      ): Promise<boolean> => {
        await withPlaybackStartTimeout(this.engine.unload(), 2_000).catch(() => undefined);
        this.clearActiveStreamSession(resolvedSessionId);
        this.closeProvisionalSession(resolvedSessionId);
        createdStreamSessionId = null;
        const playInfoStartedAt = Date.now();
        const replacement = await this.awaitPlaybackStep(
          fetchSession(),
          actionEpoch,
          PLAY_INFO_STAGE_TIMEOUT_MS,
        );
        if (actionEpoch !== this.playbackActionEpoch || attempt.controller.signal.aborted) {
          this.closeProvisionalSession(replacement.sessionId);
          return false;
        }
        createdStreamSessionId = replacement.sessionId;
        resolvedSessionId = replacement.sessionId;
        queue = replacement.queue;
        durationMs = replacement.durationMs;
        chapterIndex = replacement.chapterIndex;
        if (streamMetrics) {
          if (streamMetrics.hlsFallbackTriggered) {
            streamMetrics.hlsPlayInfoMs = Math.max(0, Date.now() - playInfoStartedAt);
          }
          streamMetrics.playMethod = replacement.playMethod;
        }
        this.rememberActiveStreamSession(replacement.session, {
          libraryItemId: resolvedLibraryItemId,
          episodeId: null,
          ownerId,
          serverUrl,
        });
        playbackStore.getState().actions.setSession({
          libraryItemId: resolvedLibraryItemId,
          bookTitle: resolvedBookTitle,
          sessionId: resolvedSessionId,
          queue,
          durationMs,
          chapterIndex,
        });
        const nextTrack = findTrackForPosition(queue, playbackStartPositionMs) ?? queue[0];
        const remainingPrepareMs = Math.max(
          15_000,
          NATIVE_PREPARE_MAX_TIMEOUT_MS - (Date.now() - pausedPrepareStartedAt),
        );
        await this.awaitPlaybackStep(
          this.loadTrack(queue.indexOf(nextTrack), {
            initialPositionMs: Math.max(0, playbackStartPositionMs - nextTrack.startOffsetMs),
            positionIntent: resumePositionIntent,
            readyTimeoutMs: remainingPrepareMs,
          }),
          actionEpoch,
          remainingPrepareMs,
        );
        return true;
      };
      if (hlsFallback) {
        const outcome = await this.runDirectPlayWithHlsSupervision({
          track: targetTrack,
          serverUrl,
          libraryItemId: resolvedLibraryItemId,
          episodeId: null,
          initialTimeoutMs: hlsFallback.initialTimeoutMs,
          parentSignal: attempt.controller.signal,
          actionEpoch,
          fetchTranscodedSession: hlsFallback.fetchTranscodedSession,
          runLoad: (signal) =>
            this.awaitPlaybackStep(
              this.loadTrack(targetIndex, {
                initialPositionMs: trackPositionMs,
                positionIntent: resumePositionIntent,
                readyTimeoutMs: NATIVE_PREPARE_MAX_TIMEOUT_MS,
                signal,
              }),
              actionEpoch,
              NATIVE_PREPARE_MAX_TIMEOUT_MS,
            ).then(() => undefined),
        });
        if (outcome.mode === "fallback") {
          this.playbackTrace(
            `loadBook:hls-fallback ${resolvedLibraryItemId} reason=${outcome.reason}`,
          );
          if (streamMetrics) {
            streamMetrics.hlsFallbackTriggered = true;
            streamMetrics.hlsFallbackReason = outcome.reason;
            streamMetrics.hlsHedgeWarmed = outcome.hedgeWarmed;
            streamMetrics.directPlayAbandonedMs = outcome.elapsedMs;
          }
          if (!(await loadReplacementSession(outcome.consumeTranscodedSession))) return;
        }
      } else {
        const readyTimeoutMs = fetchDirectPlaySession ? POLICY_HLS_READY_TIMEOUT_MS : undefined;
        try {
          await this.awaitPlaybackStep(
            this.loadTrack(targetIndex, {
              initialPositionMs: trackPositionMs,
              positionIntent: resumePositionIntent,
              ...(readyTimeoutMs !== undefined ? { readyTimeoutMs } : {}),
            }),
            actionEpoch,
            readyTimeoutMs,
          );
        } catch (hlsError) {
          if (
            !fetchDirectPlaySession ||
            !canTryDirectPlayAfterHlsFailure(hlsError) ||
            actionEpoch !== this.playbackActionEpoch ||
            attempt.controller.signal.aborted ||
            !this.canUseServer()
          ) {
            throw hlsError;
          }
          this.playbackTrace(`loadBook:direct-fallback ${resolvedLibraryItemId}`);
          streamHlsPolicy.recordHlsFailure(serverUrl, resolvedLibraryItemId, null);
          if (streamMetrics) streamMetrics.directPlayFallbackTriggered = true;
          if (!(await loadReplacementSession(fetchDirectPlaySession))) return;
          streamHlsPolicy.recordDirectPlaySuccess({ serverUrl, libraryItemId: resolvedLibraryItemId, episodeId: null });
        }
      }
      if (actionEpoch !== this.playbackActionEpoch) return;
      const loadedPosition = await this.awaitPlaybackStep(this.captureNativePosition("loaded"), actionEpoch);
      if (startsAtSyncedPosition) {
        this.acknowledgeSyncedLoadPosition({ ownerId, libraryItemId: resolvedLibraryItemId, episodeId: null }, loadedPosition, playbackStartPositionMs);
      }
      this.logSnapshot("after loadBook");
      this.playbackTrace(
        `loadBook:track-loaded ${resolvedLibraryItemId} track=${targetIndex} rate=${storedBookRate}`,
      );

      if (this.wantedPlayback) {
        await this.awaitPlaybackStep(this.performPlay(), actionEpoch);
        this.playbackTrace(
          `loadBook:play-result ${resolvedLibraryItemId} state=${playbackStore.getState().playbackState}`,
        );
        if (shouldUseDownloadedAudio && !isImportedAudiobookId(libraryItemId)) {
          const postPlayState = playbackStore.getState();
          if (postPlayState.playbackState !== "playing" && postPlayState.playbackState !== "ended") {
            this.playbackTrace(
              `loadBook:downloaded-play-stalled ${resolvedLibraryItemId} → retry streamed`,
            );
            await this.loadBook(libraryItemId, options, {
              preferDownloaded: false,
              preserveRequestedState: true,
            });
            return;
          }
        }
      } else {
        playbackStore.getState().actions.setPlaybackState(options?.autoPlay ? "paused" : "ready");
      }
    } catch (error) {
      const suppressErrorState = Boolean(options?.suppressErrorState && !preparationTarget.explicitlyRequested);
      if (actionEpoch !== this.playbackActionEpoch || error instanceof PlaybackCancelledError) {
        this.closeProvisionalSession(createdStreamSessionId);
        return;
      }
      if (error instanceof PlaybackStorageFailureError) { this.closeProvisionalSession(createdStreamSessionId); throw error; }
      // A stale transport no longer holds the store's book, so there would be nothing to go back to.
      if (controlledPreparation && this.preparation?.keepLoadedOnFailure && !tornDownExistingPlayback && !this.transportStale) {
        const loaded = playbackStore.getState();
        if (loaded.libraryItemId && loaded.libraryItemId !== libraryItemId && loaded.queue.length) {
          if (streamMetrics) {
            this.logStreamStartMetrics("failed", streamMetrics, {
              stage: streamFailureStage,
              reason: error instanceof Error ? error.message : String(error),
            });
          }
          this.closeProvisionalSession(createdStreamSessionId);
          if (loaded.playbackState === "playing" || loaded.playbackState === "loading") loaded.actions.setPlaybackState("paused");
          this.publishPlaybackRequest("paused", { libraryItemId: loaded.libraryItemId, episodeId: loaded.episodeId });
          throw error;
        }
      }
      if (!tornDownExistingPlayback && existingState.queue.length && !controlledPreparation) {
        this.closeProvisionalSession(createdStreamSessionId);
        if (suppressErrorState) return;
        throw error;
      }
      if (internalOptions?.recoveryEpoch !== undefined) {
        if (streamMetrics) {
          this.logStreamStartMetrics("failed", streamMetrics, {
            stage: streamFailureStage,
            reason: error instanceof Error ? error.message : String(error),
          });
        }
        await this.discardFailedRecoveryAttempt(createdStreamSessionId);
        throw error;
      }
      if (preferDownloaded && attemptedDownloadedAudio && !isImportedAudiobookId(libraryItemId) && this.canUseServer() && isStreamedPlaybackStartFailure(this.classifyPlaybackFailure(error))) {
        await this.loadBook(libraryItemId, options, { preferDownloaded: false, preserveRequestedState: true });
        return;
      }
      const state = playbackStore.getState();
      if (controlledPreparation && !tornDownExistingPlayback && state.queue.length) {
        this.runPlaybackFollowUp("close-replaced-target", () => this.syncProgress("close", {
          state, closeStreamSession: state.sessionId !== LOCAL_SESSION_ID, forceDirectProgressUpdate: true,
        }));
      }
      if (state.libraryItemId === libraryItemId && !state.queue.length && state.playbackState === "error" && !createdStreamSessionId) {
        // Native ignores Play while it still wants this start, so a failed retry has to give that up too.
        this.markPlaybackFailure(error as Error);
        this.publishPlaybackRequest("paused", { libraryItemId, episodeId: null });
        if (suppressErrorState) { state.actions.setPlaybackState("idle"); state.actions.setError(null); return; }
        throw error;
      }
      const failure = this.markPlaybackFailure(this.classifyPlaybackFailure(error));
      if (streamMetrics) {
        this.logStreamStartMetrics("failed", streamMetrics, {
          stage: streamFailureStage,
          reason: error instanceof Error ? error.message : String(error),
        });
      }
      if (this.playbackAttempt) abortPlaybackAttempt(this.playbackAttempt.controller, failure instanceof Error ? failure : new StreamedPlaybackStartFailureError());
      await this.resetAfterStreamedPlaybackStartFailure({
        libraryItemId, bookTitle: state.libraryItemId === libraryItemId ? state.bookTitle : null,
        sessionId: createdStreamSessionId ?? "", currentTimeMs: confirmedResumePositionMs,
        durationMs: state.durationMs, rate: state.rate, errorMessage: failure.message,
      });
      if (suppressErrorState && !(failure instanceof PlaybackStorageFailureError)) {
        playbackStore.getState().actions.setPlaybackState("idle");
        playbackStore.getState().actions.setError(null);
        return;
      }
      throw failure;
    } finally {
      attempt.controller.signal.removeEventListener("abort", abortProgressFetch);
      this.finishPlaybackAttempt(attempt);
      if (actionEpoch === this.playbackActionEpoch) {
        this.activePreparationTarget = null;
        playbackStore.getState().actions.setIsPreparingPlayback(false);
        this.releaseAudibleIntent(this.wantedPlayback ? "playing" : "paused");
      }
    }
  }

  /** Open a session, retrying as DirectPlay if the server cannot transcode a file we sent to HLS. */
  private async openStreamSession(payload: {
    forceTranscode: boolean;
    chosenByPolicy: boolean;
    canContinue: () => boolean;
    onHlsFailure: () => void;
    open: (forceTranscode: boolean) => Promise<AudiobookSession>;
  }): Promise<AudiobookSession> {
    try {
      return await payload.open(payload.forceTranscode);
    } catch (error) {
      // Only a server response blames HLS. An unreachable server would fail DirectPlay too.
      if (
        !payload.chosenByPolicy ||
        !(error instanceof Error && error.name === "AbsApiError") ||
        !canTryDirectPlayAfterHlsFailure(error) ||
        !payload.canContinue()
      ) {
        throw error;
      }
      this.playbackTrace("stream-session:hls-open-failed → direct play");
      payload.onHlsFailure();
      return payload.open(false);
    }
  }

  private async runDirectPlayWithHlsSupervision(payload: {
    track: PlaybackQueueItem;
    serverUrl: string | null;
    libraryItemId: string;
    episodeId: string | null;
    initialTimeoutMs: number;
    parentSignal?: AbortSignal;
    actionEpoch: number;
    isCurrent?: () => boolean;
    fetchTranscodedSession: FetchTranscodedSession;
    runLoad: (signal: AbortSignal) => Promise<AudioEngineLoadResult | void>;
  }): Promise<
    | { mode: "direct"; result: AudioEngineLoadResult | void }
    | {
        mode: "fallback";
        reason: HlsFallbackReason;
        hedgeWarmed: boolean;
        elapsedMs: number;
        consumeTranscodedSession: () => Promise<StreamStartSession>;
      }
  > {
    const startedAt = Date.now();
    const isStillCurrent = () =>
      payload.actionEpoch === this.playbackActionEpoch &&
      !payload.parentSignal?.aborted &&
      (payload.isCurrent ? payload.isCurrent() : true);

    streamHlsPolicy.reconcileObservedFile(
      payload.serverUrl,
      payload.libraryItemId,
      payload.episodeId,
      payload.track.source.timingKey,
    );

    const directPlayAbort = new AbortController();
    const onParentAbort = () =>
      abortPlaybackAttempt(directPlayAbort, playbackAbortReason(payload.parentSignal));
    if (payload.parentSignal?.aborted) onParentAbort();
    else payload.parentSignal?.addEventListener("abort", onParentAbort, { once: true });

    let settled = false;
    let grantedProgressGrace = false;
    let currentTimeoutMs = payload.initialTimeoutMs;
    let deadlineTimer: ReliableTimer | undefined;
    let hedgeTimer: ReliableTimer | undefined;
    const hedgeState: {
      warmed: Promise<{ ok: true; value: StreamStartSession } | { ok: false; error: unknown }> | null;
    } = { warmed: null };

    const cleanupTimers = () => {
      if (deadlineTimer) clearReliableTimer(deadlineTimer);
      if (hedgeTimer) clearReliableTimer(hedgeTimer);
      deadlineTimer = undefined;
      hedgeTimer = undefined;
      payload.parentSignal?.removeEventListener("abort", onParentAbort);
    };

    const closeUnusedWarmedHls = () => {
      if (!hedgeState.warmed) return;
      void hedgeState.warmed.then((res) => {
        if (res.ok) this.closeProvisionalSession(res.value.sessionId);
      });
    };

    const scheduleDeadline = (timeoutMs: number) => {
      if (deadlineTimer) clearReliableTimer(deadlineTimer);
      if (settled || directPlayAbort.signal.aborted) return;
      const remaining = Math.max(0, startedAt + timeoutMs - Date.now());
      deadlineTimer = setReliableTimeout(() => {
        if (settled || directPlayAbort.signal.aborted) return;
        if (!grantedProgressGrace && this.engine.hasPreparationProgress?.()) {
          grantedProgressGrace = true;
          scheduleDeadline(timeoutMs + DIRECT_PLAY_PROGRESS_GRACE_MS);
          return;
        }
        abortPlaybackAttempt(
          directPlayAbort,
          new StreamedPlaybackStartFailureError("DirectPlay did not become ready in time"),
        );
      }, remaining);
    };

    scheduleDeadline(currentTimeoutMs);

    // Option B staggered hedge: pre-warm the server HLS session once DirectPlay looks slow,
    // without starting a second AVPlayer download over the same connection. It runs beside the
    // DirectPlay session, which must stay open to report listening time if DirectPlay wins.
    const warmHls = () => {
      if (settled || directPlayAbort.signal.aborted || !isStillCurrent() || !this.canUseServer()) {
        return;
      }
      hedgeState.warmed = payload
        .fetchTranscodedSession({ parallelSession: true })
        .then((value) => ({ ok: true as const, value }))
        .catch((error) => ({ ok: false as const, error }));
    };
    const scheduleHedge = (delayMs: number, onDue: () => void) => {
      const latestMs = Math.max(0, currentTimeoutMs - 500);
      hedgeTimer = setReliableTimeout(onDue, Math.max(0, startedAt + Math.min(delayMs, latestMs) - Date.now()));
    };
    scheduleHedge(HLS_HEDGE_WARMUP_DELAY_MS, () => {
      const moovSizeBytes = streamHlsPolicy.getStoredRecord(
        payload.serverUrl,
        payload.libraryItemId,
        payload.episodeId,
      )?.moovSizeBytes;
      const predictedMs = streamHlsPolicy.predictDirectPlayMs(payload.serverUrl, moovSizeBytes);
      // Each warm-up starts FFmpeg on the server, so wait longer when DirectPlay should win.
      // A small `moov` alone is not enough: still loading by now usually means a slow connection,
      // so also require a recent speed measurement that says it should have arrived already.
      const directPlayLikely =
        this.engine.hasPreparationProgress?.() ||
        (moovSizeBytes != null &&
          moovSizeBytes < LARGE_MOOV_BYTES &&
          predictedMs !== null &&
          predictedMs <= HLS_HEDGE_WARMUP_DELAY_MS);
      if (directPlayLikely) scheduleHedge(HLS_HEDGE_LIKELY_FAST_DELAY_MS, warmHls);
      else warmHls();
    });

    // Option A concurrent MP4 moov probe: inspects ~4 KB in parallel with DirectPlay.
    void streamHlsPolicy
      .probeAndRecordMoovLayout({
        serverUrl: payload.serverUrl,
        libraryItemId: payload.libraryItemId,
        episodeId: payload.episodeId,
        source: payload.track.source,
        signal: directPlayAbort.signal,
      })
      .then((layout) => {
        if (!layout || settled || directPlayAbort.signal.aborted || !isStillCurrent()) return;
        const verdict = streamHlsPolicy.shouldSwitchToHlsForProbedLayout(
          payload.serverUrl,
          layout,
        );
        if (verdict.switchNow && !this.engine.hasPreparationProgress?.()) {
          abortPlaybackAttempt(
            directPlayAbort,
            new StreamedPlaybackStartFailureError(
              "Predicted slow DirectPlay from MP4 moov size",
            ),
          );
          return;
        }
        if (verdict.tightenedTimeoutMs < currentTimeoutMs) {
          currentTimeoutMs = verdict.tightenedTimeoutMs;
          scheduleDeadline(currentTimeoutMs);
        }
      })
      .catch(() => undefined);

    try {
      const result = await withPlaybackStartTimeout(
        payload.runLoad(directPlayAbort.signal),
        NATIVE_PREPARE_MAX_TIMEOUT_MS,
        directPlayAbort.signal,
      );
      settled = true;
      cleanupTimers();
      closeUnusedWarmedHls();
      streamHlsPolicy.recordDirectPlaySuccess({
        serverUrl: payload.serverUrl,
        libraryItemId: payload.libraryItemId,
        episodeId: payload.episodeId,
        fileKey: payload.track.source.timingKey,
        nativeReadyMs: result?.timings?.nativeReadyMs,
        bytesTransferred: result?.bytesTransferred,
        loadElapsedMs: Math.max(1, Date.now() - startedAt),
      });
      return { mode: "direct", result };
    } catch (loadError) {
      settled = true;
      cleanupTimers();
      const fallbackReason = resolveHlsFallbackReason(loadError);
      if (!fallbackReason || !isStillCurrent() || !this.canUseServer()) {
        closeUnusedWarmedHls();
        throw loadError;
      }
      streamHlsPolicy.recordDirectPlayFallback({
        serverUrl: payload.serverUrl,
        libraryItemId: payload.libraryItemId,
        episodeId: payload.episodeId,
        fileKey: payload.track.source.timingKey,
        reason: fallbackReason,
        elapsedMs: Math.max(1, Date.now() - startedAt),
      });
      const pendingWarm = hedgeState.warmed;
      return {
        mode: "fallback",
        reason: fallbackReason,
        hedgeWarmed: Boolean(pendingWarm),
        elapsedMs: Math.max(0, Date.now() - startedAt),
        consumeTranscodedSession: async () => {
          if (pendingWarm) {
            const res = await pendingWarm;
            if (res.ok) return res.value;
          }
          return payload.fetchTranscodedSession();
        },
      };
    }
  }

  private async startProvisionalStreamedPlayback(payload: {
    libraryItemId: string;
    bookTitle: string | null;
    secondaryTitle?: string | null;
    episodeId?: string | null;
    sessionId: string;
    queue: PlaybackQueueItem[];
    durationMs: number;
    chapterIndex: ReturnType<typeof buildChapterIndex>;
    resumePositionMs: number;
    rate: number;
    autoRewindDecision?: (AutoRewindDecision & { commandId?: string }) | null;
    ownerId?: string | null;
    actionEpoch?: number;
    positionIntent?: "resume" | "relocate";
    /** Resume Resolution found no unsynced listening on this device. */
    startsAtSyncedPosition?: boolean;
    isRecovery?: boolean;
    streamMetrics?: StreamStartMetrics;
    hlsFallback?: {
      initialTimeoutMs?: number;
      fetchTranscodedSession: FetchTranscodedSession;
    };
    /** Set when the policy chose HLS itself, so DirectPlay is still untried. */
    fetchDirectPlaySession?: () => Promise<StreamStartSession>;
  }) {
    let activeSessionId = payload.sessionId;
    let activeQueue = payload.queue;
    let activeDurationMs = payload.durationMs;
    let activeChapterIndex = payload.chapterIndex;
    let targetTrack =
      findTrackForPosition(activeQueue, payload.resumePositionMs) ?? activeQueue[0];
    if (!targetTrack) {
      throw new Error("Track not found");
    }

    const attemptId = ++this.playbackStartAttemptId;
    let targetIndex = activeQueue.indexOf(targetTrack);
    let trackPositionMs = Math.max(0, payload.resumePositionMs - targetTrack.startOffsetMs);
    let appliedLoad: AudioEngineLoadResult | void = undefined;
    const actionEpoch = payload.actionEpoch ?? this.playbackActionEpoch;
    const metrics: StreamStartMetrics = payload.streamMetrics ?? {
      startedAtMs: Date.now(),
      libraryItemId: payload.libraryItemId,
      episodeId: payload.episodeId ?? null,
      title: payload.bookTitle,
      playInfoMs: null,
      playInfoRetries: 0,
      reusedSession: false,
      playMethod: null,
      mimeType: targetTrack.source.mimeType ?? null,
      startPositionMs: payload.resumePositionMs,
      nativeReadyMs: null,
      seekMs: null,
      loadMs: null,
      playingMs: null,
      nativeAutoStarted: false,
      hlsFallbackTriggered: false,
      hlsFallbackReason: null,
      hlsPlayInfoMs: null,
      logged: false,
    };
    metrics.mimeType = targetTrack.source.mimeType ?? metrics.mimeType;
    metrics.startPositionMs = payload.resumePositionMs;
    metrics.title = payload.bookTitle ?? metrics.title;
    let currentStage: StreamStartFailureStage = "native_prepare";
    const assertCurrent = () => {
      if (actionEpoch !== this.playbackActionEpoch || attemptId !== this.playbackStartAttemptId) {
        throw new StreamedPlaybackStartFailureError("Streamed playback start attempt was superseded");
      }
    };

    try {
      assertCurrent();
      const atListeningEnd =
        activeDurationMs > 0 && payload.resumePositionMs >= activeDurationMs - secondsToMs(3);
      // Let native start playback directly after initial seek + ledger commit
      // unless the user already paused or we're resuming at the end of the book.
      const shouldAutoStart = this.wantedPlayback && !atListeningEnd;
      const loadStartedAt = Date.now();
      const initialReadyTimeoutMs =
        payload.hlsFallback?.initialTimeoutMs ??
        (payload.hlsFallback
          ? DIRECT_PLAY_HLS_FALLBACK_TIMEOUT_MS
          : payload.fetchDirectPlaySession
            ? POLICY_HLS_READY_TIMEOUT_MS
            : NATIVE_PREPARE_MAX_TIMEOUT_MS);
      this.transportStale = true;
      const runEngineLoad = (
        track: PlaybackQueueItem,
        positionMs: number,
        durationMs: number,
        readyTimeoutMs: number,
        autoPlay: boolean,
        signalOverride?: AbortSignal,
      ) =>
        this.awaitPlaybackStep(
          this.engine.load(track, {
            signal: signalOverride ?? this.playbackAttempt?.controller.signal,
            initialPositionMs: positionMs,
            rate: payload.rate,
            pitchCorrectionQuality: settingsStore.getState().pitchCorrectionQuality,
            autoPlay,
            playbackTargetId: this.playbackTargetId(payload.libraryItemId, payload.episodeId ?? null),
            readyTimeoutMs,
            listeningContext: this.listeningContext(track, {
              ownerId: payload.ownerId,
              episodeId: payload.episodeId ?? null,
              durationMs,
            }),
            positionCommandId: payload.autoRewindDecision?.commandId,
            positionIntent:
              payload.autoRewindDecision?.status === "applied"
                ? "relocate"
                : payload.positionIntent ?? "resume",
          }),
          actionEpoch,
          readyTimeoutMs,
        );

      // A fresh transcode can open but fail its first seek. Load it once more before giving up:
      // the server session is still open and has had longer to produce segments.
      const runHlsLoadWithSeekRetry = async (
        ...[track, positionMs, durationMs, readyTimeoutMs, autoPlay]: Parameters<typeof runEngineLoad>
      ) => {
        const segmentWait = this.prepareHlsStartSegment(
          track, positionMs, activeSessionId, this.playbackAttempt?.controller.signal,
        );
        if (segmentWait) {
          const { outcome, waitedMs } = await this.awaitPlaybackStep(segmentWait, actionEpoch);
          assertCurrent();
          metrics.hlsStartSegmentWait = { outcome, waitedMs };
          readyTimeoutMs = Math.max(15_000, readyTimeoutMs - waitedMs);
          autoPlay = autoPlay && this.wantedPlayback;
        }
        try {
          return await runEngineLoad(track, positionMs, durationMs, readyTimeoutMs, autoPlay);
        } catch (error) {
          if (!isIncompleteSeekFailure(error) || !this.canUseServer()) throw error;
          assertCurrent();
          this.playbackTrace(`startProvisional:hls-seek-retry ${payload.libraryItemId}`);
          metrics.hlsSeekRetried = true;
          await withPlaybackStartTimeout(this.engine.unload(), 2_000).catch(() => undefined);
          assertCurrent();
          return runEngineLoad(
            track, positionMs, durationMs, readyTimeoutMs, autoPlay && this.wantedPlayback,
          );
        }
      };

      // Swap the session this attempt started with for another one and load that instead.
      const loadReplacementSession = async (fetchSession: () => Promise<StreamStartSession>) => {
        // Tear down the stalled AVPlayerItem first so its transfer (a large moov, for example)
        // stops saturating a slow connection.
        await withPlaybackStartTimeout(this.engine.unload(), 2_000).catch(() => undefined);
        this.clearActiveStreamSession(activeSessionId);
        this.closeProvisionalSession(activeSessionId);

        const playInfoStartedAt = Date.now();
        const replacement = await this.awaitPlaybackStep(
          fetchSession(),
          actionEpoch,
          PLAY_INFO_STAGE_TIMEOUT_MS,
        );
        if (actionEpoch !== this.playbackActionEpoch || attemptId !== this.playbackStartAttemptId) {
          this.closeProvisionalSession(replacement.sessionId);
          throw new StreamedPlaybackStartFailureError("Streamed playback start attempt was superseded");
        }
        if (metrics.hlsFallbackTriggered) {
          metrics.hlsPlayInfoMs = Math.max(0, Date.now() - playInfoStartedAt);
        }
        metrics.playMethod = replacement.playMethod;
        activeSessionId = replacement.sessionId;
        activeQueue = replacement.queue;
        activeDurationMs = replacement.durationMs;
        activeChapterIndex = replacement.chapterIndex;
        this.rememberActiveStreamSession(replacement.session, {
          libraryItemId: payload.libraryItemId,
          episodeId: payload.episodeId ?? null,
          ownerId: payload.ownerId ?? resolveListeningOwnerKey(payload.libraryItemId),
          serverUrl: this.sessionServerUrl,
        });
        targetTrack = findTrackForPosition(activeQueue, payload.resumePositionMs) ?? activeQueue[0];
        if (!targetTrack) {
          throw new Error("Track not found");
        }
        targetIndex = activeQueue.indexOf(targetTrack);
        trackPositionMs = Math.max(0, payload.resumePositionMs - targetTrack.startOffsetMs);
        metrics.mimeType = targetTrack.source.mimeType ?? metrics.mimeType;

        const loadReplacement = isHlsMimeType(targetTrack.source.mimeType)
          ? runHlsLoadWithSeekRetry
          : runEngineLoad;
        return loadReplacement(
          targetTrack,
          trackPositionMs,
          activeDurationMs,
          Math.max(15_000, NATIVE_PREPARE_MAX_TIMEOUT_MS - (Date.now() - loadStartedAt)),
          this.wantedPlayback &&
            !(activeDurationMs > 0 && payload.resumePositionMs >= activeDurationMs - secondsToMs(3)),
        );
      };

      if (payload.hlsFallback) {
        const outcome = await this.runDirectPlayWithHlsSupervision({
          track: targetTrack,
          serverUrl: this.sessionServerUrl,
          libraryItemId: payload.libraryItemId,
          episodeId: payload.episodeId ?? null,
          initialTimeoutMs: initialReadyTimeoutMs,
          parentSignal: this.playbackAttempt?.controller.signal,
          actionEpoch,
          isCurrent: () =>
            actionEpoch === this.playbackActionEpoch && attemptId === this.playbackStartAttemptId,
          fetchTranscodedSession: payload.hlsFallback.fetchTranscodedSession,
          runLoad: (signal) =>
            runEngineLoad(
              targetTrack,
              trackPositionMs,
              activeDurationMs,
              NATIVE_PREPARE_MAX_TIMEOUT_MS,
              shouldAutoStart,
              signal,
            ),
        });
        if (outcome.mode === "direct") {
          appliedLoad = outcome.result;
        } else {
          this.playbackTrace(
            `startProvisional:hls-fallback ${payload.libraryItemId} reason=${outcome.reason}`,
          );
          metrics.hlsFallbackTriggered = true;
          metrics.hlsFallbackReason = outcome.reason;
          metrics.hlsHedgeWarmed = outcome.hedgeWarmed;
          metrics.directPlayAbandonedMs = outcome.elapsedMs;
          appliedLoad = await loadReplacementSession(outcome.consumeTranscodedSession);
        }
      } else {
        try {
          const loadInitial = isHlsMimeType(targetTrack.source.mimeType)
            ? runHlsLoadWithSeekRetry
            : runEngineLoad;
          appliedLoad = await loadInitial(
            targetTrack,
            trackPositionMs,
            activeDurationMs,
            initialReadyTimeoutMs,
            shouldAutoStart,
          );
        } catch (hlsError) {
          if (
            !payload.fetchDirectPlaySession ||
            !canTryDirectPlayAfterHlsFailure(hlsError) ||
            actionEpoch !== this.playbackActionEpoch ||
            attemptId !== this.playbackStartAttemptId ||
            this.playbackAttempt?.controller.signal.aborted ||
            !this.canUseServer()
          ) {
            throw hlsError;
          }
          this.playbackTrace(`startProvisional:direct-fallback ${payload.libraryItemId}`);
          const playable = {
            serverUrl: this.sessionServerUrl,
            libraryItemId: payload.libraryItemId,
            episodeId: payload.episodeId ?? null,
          };
          streamHlsPolicy.recordHlsFailure(
            playable.serverUrl, playable.libraryItemId, playable.episodeId,
          );
          metrics.directPlayFallbackTriggered = true;
          appliedLoad = await loadReplacementSession(payload.fetchDirectPlaySession);
          streamHlsPolicy.recordDirectPlaySuccess(playable);
        }
      }
      assertCurrent();
      metrics.loadMs = Math.max(0, Date.now() - loadStartedAt);
      if (appliedLoad?.timings?.nativeReadyMs !== undefined) {
        metrics.nativeReadyMs = appliedLoad.timings.nativeReadyMs;
      }
      if (appliedLoad?.timings?.seekMs !== undefined) {
        metrics.seekMs = appliedLoad.timings.seekMs;
      }
      const nativeAutoStarted = appliedLoad?.nativeState === "PLAYING";
      metrics.nativeAutoStarted = nativeAutoStarted;
      trackPositionMs = resolveConfirmedLoadPosition(appliedLoad, trackPositionMs);

      if (attemptId !== this.playbackStartAttemptId) {
        throw new StreamedPlaybackStartFailureError(
          "Streamed playback start attempt was superseded",
        );
      }

      warmNextTrackTiming(activeQueue, targetTrack);
      const bookPositionMs = targetTrack.startOffsetMs + trackPositionMs;
      const chapterAtPosition = findChapterForPosition(activeChapterIndex, bookPositionMs);

      // Native may already be playing. Show that now; the attempt stays provisional
      // (`isPreparingPlayback`) until the movement check below confirms it.
      playbackStore.getState().actions.commitStartedSession({
        playbackState: nativeAutoStarted && this.wantedPlayback ? "playing" : "paused",
        libraryItemId: payload.libraryItemId,
        bookTitle: payload.bookTitle,
        secondaryTitle: payload.secondaryTitle ?? null,
        episodeId: payload.episodeId ?? null,
        sessionId: activeSessionId,
        queue: activeQueue,
        durationMs: activeDurationMs,
        chapterIndex: activeChapterIndex,
        currentTrackIndex: targetIndex,
        positionMs: bookPositionMs,
        trackPositionMs,
        rate: payload.rate,
        currentChapterId: chapterAtPosition?.id ?? null,
        trackDurationMs: targetTrack.durationMs,
      });
      this.transportStale = false;
      const listenerId = payload.ownerId ?? resolveListeningOwnerKey(payload.libraryItemId);
      this.applyNativeIdentity(appliedLoad ?? {}, listenerId);
      if (payload.startsAtSyncedPosition) {
        this.acknowledgeSyncedLoadPosition(
          { ownerId: listenerId, libraryItemId: payload.libraryItemId, episodeId: payload.episodeId ?? null },
          { positionMs: bookPositionMs, sequence: appliedLoad?.positionSequence }, payload.resumePositionMs,
        );
      }
      displayedListeningPositionStore.getState().actions.markPlaybackProgress({
        libraryItemId: payload.libraryItemId,
        positionMs: bookPositionMs,
        durationMs: activeDurationMs,
        isFinished: activeDurationMs > 0 && bookPositionMs >= activeDurationMs - secondsToMs(3),
      });

      // An opposite tap can replace a transport wait while preparation remains
      // owned. Apply only the latest desire, never replay historical requests.
      currentStage = "playing_confirm";
      let skipNativeStart = nativeAutoStarted;
      let movementConfirmed = false;
      while (this.wantedPlayback && !movementConfirmed) {
        movementConfirmed = await this.performPlay({
          applyAutoRewind: false,
          touchProgressCache: false,
          skipNativeStart,
          deferStreamFailure: payload.isRecovery,
        });
        skipNativeStart = false;
        assertCurrent();
      }
      assertCurrent();
      const settledState = playbackStore.getState().playbackState;
      if (!this.wantedPlayback && (settledState === "playing" || settledState === "loading")) {
        // Pause arrived before confirmation, and Pause leaves the state to preparation.
        playbackStore.getState().actions.setPlaybackState("paused");
      }
      metrics.playingMs = Math.max(0, Date.now() - metrics.startedAtMs);
      playbackStore.getState().actions.setIsPreparingPlayback(false);
      this.releaseAudibleIntent(this.wantedPlayback ? "playing" : "paused");
      this.finishPlaybackAttempt();
      this.runPlaybackFollowUp("stream-start-checkpoint", () => this.captureNativePosition("stream_started"));
      this.lastTrackedPositionMs = playbackStore.getState().positionMs;
      this.lastSyncAttemptAt = Date.now();
      if (payload.autoRewindDecision?.status === "applied") {
        this.runPlaybackFollowUp("auto-rewind-progress-sync", () =>
          this.syncProgress("auto_rewind", {
            state: playbackStore.getState(),
          }),
        );
      }
      if (!payload.episodeId) {
        this.runPlaybackFollowUp("touch-stream-start-cache", () => this.touchUserServerStateCacheForPlayStart());
      }
      this.logStreamStartMetrics(this.wantedPlayback ? "started" : "paused", metrics);
      this.logPlaybackResult("started");
    } catch (error) {
      if (actionEpoch !== this.playbackActionEpoch || attemptId !== this.playbackStartAttemptId) {
        this.closeProvisionalSession(activeSessionId);
        throw error;
      }
      if (error instanceof PlaybackStorageFailureError) throw error;
      this.logStreamStartMetrics("failed", metrics, {
        stage: currentStage,
        reason: error instanceof Error ? error.message : String(error),
      });
      if (this.playbackAttempt) abortPlaybackAttempt(this.playbackAttempt.controller, error instanceof Error ? error : new StreamedPlaybackStartFailureError());
      this.playbackStartAttemptId += 1;
      if (payload.isRecovery) {
        // Nothing stays loaded between attempts, so stop showing an unconfirmed start as playing.
        if (playbackStore.getState().playbackState === "playing") {
          playbackStore.getState().actions.setPlaybackState("paused");
        }
        await this.discardFailedRecoveryAttempt(activeSessionId);
        throw error;
      }
      await this.resetAfterStreamedPlaybackStartFailure({
        libraryItemId: payload.libraryItemId,
        bookTitle: payload.bookTitle,
        episodeId: payload.episodeId,
        secondaryTitle: payload.secondaryTitle,
        sessionId: activeSessionId,
        currentTimeMs: payload.resumePositionMs,
        durationMs: activeDurationMs,
        rate: payload.rate,
        errorMessage: this.markPlaybackFailure(this.classifyPlaybackFailure(error)).message,
      });
      this.logPlaybackResult("failed", {
        reason: error instanceof Error ? error.message : "Unable to start streamed playback",
        mode: "streaming",
        snapshot: this.engine.getDebugSnapshot(),
      });
      if (isStreamedPlaybackStartFailure(error)) {
        throw error;
      }
      throw this.markPlaybackFailure(this.classifyPlaybackFailure(error));
    }
  }

  private closeProvisionalSession(sessionId: string | null) {
    if (!sessionId || sessionId === LOCAL_SESSION_ID) return;
    try {
      void sessionsApi.closeSession(sessionId).catch((error) => this.logDebug(`close-provisional-session: ${String(error)}`));
    } catch (error) {
      this.logDebug(`close-provisional-session: ${String(error)}`);
    }
  }

  private async resetAfterStreamedPlaybackStartFailure(payload: {
    libraryItemId: string;
    bookTitle: string | null;
    sessionId: string;
    episodeId?: string | null;
    secondaryTitle?: string | null;
    currentTimeMs: number;
    durationMs: number;
    rate: number;
    errorMessage: string;
  }) {
    const epoch = this.playbackActionEpoch;
    const ownerId = resolveListeningOwnerKey(payload.libraryItemId);
    const record = await withPlaybackStartTimeout(
      this.readNativeResume(payload.libraryItemId, payload.episodeId ?? null, ownerId), 2_000,
    ).catch(() => null);
    if (epoch !== this.playbackActionEpoch || ownerId !== resolveListeningOwnerKey(payload.libraryItemId)) return;
    // Permanent native evidence includes intentional backward revisions. Never
    // choose a larger cache position over a committed native receipt.
    const preservedPositionMs = record?.positionMs ?? payload.currentTimeMs;
    await withPlaybackStartTimeout(this.engine.unload({ keepNowPlaying: true }), 2_000).catch(() => undefined);
    if (epoch !== this.playbackActionEpoch) return;
    playbackStore.getState().actions.resetAfterFailedStart({
      libraryItemId: payload.libraryItemId,
      ownerId,
      episodeId: payload.episodeId ?? null,
      secondaryTitle: payload.secondaryTitle ?? null,
      bookTitle: payload.bookTitle,
      positionMs: preservedPositionMs,
      rate: payload.rate,
      error: payload.errorMessage,
    });
    this.listeningTime.reset();
    this.lastSyncAttemptAt = 0;
    this.lastSyncAt = 0;
    this.lastTrackedPositionMs = preservedPositionMs;

    this.publishPlaybackRequest("paused", { libraryItemId: payload.libraryItemId, episodeId: payload.episodeId ?? null });
    this.clearActiveStreamSession();
    this.closeProvisionalSession(payload.sessionId);
  }

  async loadLocalFile(payload: {
    libraryItemId: string;
    title: string;
    author: string;
    uri?: string;
    sourceModule?: number;
    durationMs?: number;
    autoPlay?: boolean;
  }) {
    this.cancelStreamRecovery();
    this.publishPlaybackRequest(payload.autoPlay ? "playing" : "paused", { libraryItemId: payload.libraryItemId, episodeId: null });
    this.logDebug(
      `loadLocalFile: ${payload.libraryItemId} sourceModule=${typeof payload.sourceModule} uri=${payload.uri ?? "none"}`,
    );
    if (!payload.uri && typeof payload.sourceModule !== "number") {
      throw new Error("loadLocalFile requires a uri or sourceModule");
    }
    const existingState = playbackStore.getState();
    if (
      existingState.libraryItemId &&
      existingState.libraryItemId !== payload.libraryItemId &&
      existingState.queue.length > 0
    ) {
      await this.closeActiveBookForTransition();
    }
    const durationMs = payload.durationMs ?? 0;
    // Local-only queue with a single track (used for development/testing).
    const queue: PlaybackQueueItem[] = [
      {
        id: `${payload.libraryItemId}-local`,
        libraryItemId: payload.libraryItemId,
        sessionId: LOCAL_SESSION_ID,
        trackIndex: 0,
        title: payload.title,
        author: payload.author,
        durationMs,
        startOffsetMs: 0,
        source: {
          uri: payload.uri,
          sourceModule: payload.sourceModule,
          isLocal: true,
        },
      },
    ];

    playbackStore.getState().actions.setSession({
      libraryItemId: payload.libraryItemId,
      bookTitle: payload.title,
      sessionId: LOCAL_SESSION_ID,
      queue,
      durationMs,
      chapterIndex: [],
    });
    const storedBookRate =
      selectBookPlaybackRate(deviceBooksStore.getState(), payload.libraryItemId) ??
      DEFAULT_BOOK_PLAYBACK_RATE;
    playbackStore.getState().actions.setRate(storedBookRate);

    this.listeningTime.reset();
    this.lastSyncAttemptAt = 0;
    this.lastSyncAt = 0;
    this.lastTrackedPositionMs = 0;

    await this.loadTrack(0, { initialPositionMs: 0 });
    this.logSnapshot("after loadLocalFile");

    if (payload.autoPlay) {
      await this.performPlay();
    } else {
      playbackStore.getState().actions.setPlaybackState("ready");
    }
  }

  private buildCandidateIds(...ids: (string | null | undefined)[]) {
    return ids
      .filter((value): value is string => typeof value === "string" && value.length > 0)
      .filter((value, index, source) => source.indexOf(value) === index);
  }

  private shouldPersistProgressOnClose(state: PlaybackStoreState) {
    const isStreamingSession = Boolean(state.sessionId && state.sessionId !== LOCAL_SESSION_ID);
    return (
      state.playbackState === "playing" || (state.playbackState === "paused" && isStreamingSession)
    );
  }

  private async unloadAndResetPlayback(options?: {
    preservePlaybackControlIntent?: boolean;
    /** No book follows, so the car must stop showing this one. */
    closed?: boolean;
  }) {
    const actionEpoch = this.playbackActionEpoch;
    this.clearActiveStreamSession();
    this.cancelPendingSkipBurst();
    const stateBeforeUnload = playbackStore.getState();
    const preservedPlaybackControlIntent = options?.preservePlaybackControlIntent
      ? stateBeforeUnload.playbackControlIntent : null;
    const preservedRequest = options?.preservePlaybackControlIntent ? stateBeforeUnload.requestedPlaybackState : null;
    const preservedPreparation = options?.preservePlaybackControlIntent && stateBeforeUnload.isPreparingPlayback;
    try {
      await this.awaitPlaybackStep(
        this.engine.unload(options?.closed ? { closed: true } : undefined),
        actionEpoch,
      );
    } catch (error) {
      if (__DEV__) {
        console.warn("[player-service] unload:failed-during-close", { error });
      }
    }

    if (actionEpoch !== this.playbackActionEpoch || this.playbackAttempt?.controller.signal.aborted) return;
    playbackStore.getState().actions.reset();
    displayedListeningPositionStore.getState().actions.clearAll();
    if (preservedPlaybackControlIntent) {
      playbackStore.getState().actions.setPlaybackControlIntent(preservedPlaybackControlIntent);
    }
    if (options?.preservePlaybackControlIntent) {
      playbackStore.getState().actions.setRequestedPlaybackState(preservedRequest);
      playbackStore.getState().actions.setIsPreparingPlayback(Boolean(preservedPreparation));
    }
    this.listeningTime.reset();
    this.lastSyncAttemptAt = 0;
    this.lastSyncAt = 0;
    this.lastTrackedPositionMs = 0;
  }

  private async closeActiveBookForTransition(options?: { closed?: boolean }) {
    const actionEpoch = this.playbackActionEpoch;
    await this.awaitPlaybackStep(this.flushPendingSkipBurstBeforeExit(), actionEpoch);
    if (actionEpoch !== this.playbackActionEpoch || this.playbackAttempt?.controller.signal.aborted) return;
    await this.awaitPlaybackStep(this.captureNativePosition("source_transition"), actionEpoch);
    if (actionEpoch !== this.playbackActionEpoch || this.playbackAttempt?.controller.signal.aborted) return;
    const state = playbackStore.getState();
    if (!state.queue.length) {
      await this.unloadAndResetPlayback(options);
      return;
    }

    const shouldPersistProgress = this.shouldPersistProgressOnClose(state);
    const shouldCloseStreamSession =
      state.sessionId !== null &&
      state.sessionId !== LOCAL_SESSION_ID &&
      (state.playbackState === "playing" || state.playbackState === "paused");

    if (state.playbackState === "playing") {
      this.recordListeningInterruptionForState(state);
      try {
        await this.awaitPlaybackStep(this.engine.pause(), actionEpoch);
      } catch (error) {
        if (__DEV__) {
          console.warn("[player-service] close:pause-before-transition-failed", {
            libraryItemId: state.libraryItemId,
            error,
          });
        }
      }
      if (actionEpoch !== this.playbackActionEpoch || this.playbackAttempt?.controller.signal.aborted) return;
      playbackStore.getState().actions.setPlaybackState("paused");
    }

    if (shouldPersistProgress) {
      const closingState = playbackStore.getState();
      this.runPlaybackFollowUp("close-progress-sync", () =>
        this.syncProgress("close", {
          state: closingState,
          closeStreamSession: shouldCloseStreamSession,
          forceDirectProgressUpdate: true,
        }),
      );
    }

    await this.unloadAndResetPlayback({ ...options, preservePlaybackControlIntent: true });
  }

  async endActivePlaybackForLogout() {
    this.cancelStreamRecovery();
    this.wantedPlayback = false;
    await this.captureNativePosition("logout");
    await this.flushPendingSkipBurstBeforeExit();
    const state = playbackStore.getState();
    if (!state.queue.length) {
      await this.unloadAndResetPlayback({ closed: true });
      return;
    }

    const userKey = resolveListeningOwnerKey(state.libraryItemId);
    if (!userKey || !state.libraryItemId) {
      await this.unloadAndResetPlayback({ closed: true });
      return;
    }

    const shouldCloseStreamSession =
      state.sessionId !== null &&
      state.sessionId !== LOCAL_SESSION_ID &&
      (state.playbackState === "playing" || state.playbackState === "paused");
    const currentTimeSeconds = msToSeconds(state.positionMs);
    const cachedProgress = this.getCachedProgressForLibraryItem(state.libraryItemId);
    const queuedProgress =
      deviceBooksStore.getState().pendingProgressByUser[userKey]?.[state.libraryItemId];
    const isFinished =
      state.durationMs > 0 && state.positionMs >= state.durationMs - secondsToMs(3);
    const hasMeaningfulProgress =
      currentTimeSeconds > 0 ||
      isFinished ||
      Math.max(0, Math.floor(cachedProgress?.currentTime ?? 0)) > 0 ||
      Math.max(0, Math.floor(queuedProgress?.currentTime ?? 0)) > 0;

    if (state.playbackState === "playing") {
      try {
        await this.engine.pause();
      } catch (error) {
        if (__DEV__) {
          console.warn("[player-service] logout:pause-before-reset-failed", {
            libraryItemId: state.libraryItemId,
            error,
          });
        }
      }
      playbackStore.getState().actions.setPlaybackState("paused");
    }

    if (hasMeaningfulProgress) {
      await this.syncProgress("logout", {
        state: playbackStore.getState(),
        closeStreamSession: shouldCloseStreamSession,
        forceDirectProgressUpdate: true,
      });
    } else if (shouldCloseStreamSession && state.sessionId) {
      await sessionsApi
        .closeSession(state.sessionId, {
          timeListened: this.listeningTime.snapshot().seconds,
          currentTime: currentTimeSeconds,
          duration: msToSeconds(state.durationMs) || undefined,
        })
        .catch(() => undefined);
    }

    await this.unloadAndResetPlayback({ closed: true });
  }

  async endActivePlaybackForLibrarySwitch() {
    this.cancelStreamRecovery();
    this.wantedPlayback = false;
    await this.closeActiveBookForTransition({ closed: true });
  }

  private resolveStoredBookRate(rateCandidateIds: string[]) {
    return this.resolveStoredBookRateIfAvailable(rateCandidateIds) ?? DEFAULT_BOOK_PLAYBACK_RATE;
  }

  private resolveStoredBookRateIfAvailable(rateCandidateIds: string[]) {
    if (!rateCandidateIds.length) {
      return null;
    }
    const deviceBooksState = deviceBooksStore.getState();
    const userKey = this.resolveUserKeyForLibraryItem(rateCandidateIds[0]);
    const storedRateCandidate = rateCandidateIds
      .map((candidateId) => ({
        candidateId,
        rate: selectBookPlaybackRateIfStored(deviceBooksState, candidateId, userKey),
      }))
      .find(
        (candidate): candidate is { candidateId: string; rate: number } => candidate.rate !== null,
      );
    if (storedRateCandidate) {
      const normalizedRate = clampPlaybackRate(storedRateCandidate.rate);
      if (Math.abs(normalizedRate - storedRateCandidate.rate) > 0.0001) {
        deviceBooksStore
          .getState()
          .actions.setBookPlaybackRate(storedRateCandidate.candidateId, normalizedRate, {
            userKey,
          });
      }
      return normalizedRate;
    }
    const fallbackRate = selectBookPlaybackRate(deviceBooksState, rateCandidateIds[0], userKey);
    return typeof fallbackRate === "number" ? clampPlaybackRate(fallbackRate) : null;
  }

  private resolveUserKeyForLibraryItem(libraryItemId: string | null | undefined) {
    return resolveListeningOwnerKey(libraryItemId);
  }

  private recordListeningInterruptionForState(state: PlaybackStoreState, startedAtMs = Date.now()) {
    if (!settingsStore.getState().autoRewindEnabled) return;
    if (!state.libraryItemId) return;
    deviceBooksStore
      .getState()
      .actions.recordListeningInterruption(state.libraryItemId, startedAtMs, {
        userKey: this.resolveUserKeyForLibraryItem(state.libraryItemId),
      });
  }

  private consumeAutoRewindDecision(payload: {
    libraryItemId: string;
    positionMs: number;
    durationMs: number;
    chapterIndex: PlaybackStoreState["chapterIndex"];
    isFinished: boolean;
  }): AutoRewindDecision & { commandId?: string } {
    const settings = settingsStore.getState();
    if (!settings.autoRewindEnabled) {
      return { status: "disabled" };
    }

    const interruption = deviceBooksStore
      .getState()
      .actions.consumeListeningInterruption(payload.libraryItemId, {
        userKey: this.resolveUserKeyForLibraryItem(payload.libraryItemId),
      });

    const decision = resolveAutoRewindDecision({
      enabled: settings.autoRewindEnabled,
      rules: settings.autoRewindRules,
      interruptionStartedAtMs: interruption?.startedAtMs ?? null,
      nowMs: Date.now(),
      positionMs: payload.positionMs,
      durationMs: payload.durationMs,
      chapters: payload.chapterIndex,
      limitToChapter: settings.autoRewindLimitToChapter,
      isFinished: payload.isFinished,
    });
    return decision.status === "applied" ? { ...decision,
      commandId: JSON.stringify(["auto_rewind", this.resolveUserKeyForLibraryItem(payload.libraryItemId),
        payload.libraryItemId, interruption?.startedAtMs]),
    } : decision;
  }

  private async applyAutoRewindBeforePlay(state: PlaybackStoreState) {
    if (!state.libraryItemId || !state.queue.length) return null;
    const isFinished =
      state.durationMs > 0 && state.positionMs >= state.durationMs - secondsToMs(3);
    const decision = this.consumeAutoRewindDecision({
      libraryItemId: state.libraryItemId,
      positionMs: state.positionMs,
      durationMs: state.durationMs,
      chapterIndex: state.chapterIndex,
      isFinished,
    });

    if (decision.status !== "applied") {
      return decision;
    }

    if (decision.toPositionMs !== decision.fromPositionMs) {
      await this.seekToImmediate(decision.toPositionMs, {
        confirmDisplayedPosition: true,
        rollbackOptimisticPositionMs: decision.toPositionMs,
        allowDuringPlaybackControlIntent: true,
        progressSyncReason: "auto_rewind",
        commandId: decision.commandId,
      });
    } else {
      this.runPlaybackFollowUp("auto_rewind-progress-sync", () => this.syncProgress("auto_rewind"));
    }

    return decision;
  }

  private resolvePreferredRateForState(state: PlaybackStoreState) {
    const rateCandidateIds = this.buildCandidateIds(state.libraryItemId);
    return (
      this.resolveStoredBookRateIfAvailable(rateCandidateIds) ??
      clampPlaybackRate(state.rate ?? DEFAULT_BOOK_PLAYBACK_RATE)
    );
  }

  private resolveSessionKind(sessionId: string | null): ProgressLogSessionKind {
    if (!sessionId) return "unknown";
    return sessionId === LOCAL_SESSION_ID ? "downloaded" : "streamed";
  }

  private resolveBookTitle(state: Pick<PlaybackStoreState, "bookTitle" | "queue">) {
    return state.bookTitle ?? state.queue[0]?.title ?? null;
  }

  private shouldFetchFreshServerProgressForLoad() {
    return this.canUseServer();
  }

  private canUseServer() {
    const authState = authStore.getState();
    return (
      authState.status === "authenticated" &&
      canUseAudiobookshelfServer({
        isOnline: authState.isOnline,
        serverConnectionStatus: authState.serverConnectionStatus,
      })
    );
  }

  /**
   * An explicit user Play tap, or recovery of a stream they still want, should always be
   * allowed to retry the server while online instead of failing locally because an earlier slow request latched "unreachable".
   */
  private clearStaleServerUnreachable() {
    const authState = authStore.getState();
    if (authState.isOnline !== false && authState.serverConnectionStatus === "unreachable") {
      authState.actions.setServerConnectionStatus("unknown");
    }
  }

  private logFreshServerProgressFetch(payload: {
    libraryItemId: string;
    bookTitle: string | null;
    sessionKind: ProgressLogSessionKind;
    trigger: string;
    result: ServerProgressFetchResult;
    fetchedCurrentTimeSeconds: number | null;
    cachedCurrentTimeSeconds: number | null;
    fetchedLastUpdate: number | null;
    cachedLastUpdate: number | null;
    errorMessage?: string;
    note?: string;
  }) {
    progressLogStore.getState().actions.appendEntry({
      eventType: "server_progress_fetch",
      trigger: payload.trigger,
      libraryItemId: payload.libraryItemId,
      title: payload.bookTitle,
      sessionKind: payload.sessionKind,
      result: payload.result,
      fetchedCurrentTimeSeconds: payload.fetchedCurrentTimeSeconds,
      cachedCurrentTimeSeconds: payload.cachedCurrentTimeSeconds,
      fetchedLastUpdate: payload.fetchedLastUpdate,
      cachedLastUpdate: payload.cachedLastUpdate,
      errorMessage: payload.errorMessage,
      note: payload.note,
    });
  }

  private applyServerProgressSnapshotToCache(
    libraryItemId: string,
    serverProgress: Awaited<ReturnType<typeof meApi.getProgress>>,
  ) {
    if (typeof serverProgress.currentTime !== "number") {
      return {
        status: "applied" as const,
        progress: serverProgress,
        cachedCurrentTimeSeconds: 0,
        cachedLastUpdate: 0,
      };
    }

    const resolvedLibraryItemId = serverProgress.libraryItemId || libraryItemId;
    const cachedProgress = this.getCachedProgressForLibraryItem(resolvedLibraryItemId);
    const cachedCurrentTimeSeconds = Math.max(0, Math.floor(cachedProgress?.currentTime ?? 0));
    const serverCurrentTimeSeconds = Math.max(0, Math.floor(serverProgress.currentTime));
    const serverLastUpdate = Math.max(0, Math.floor(serverProgress.lastUpdate ?? 0));
    const cachedLastUpdate = Math.max(0, Math.floor(cachedProgress?.lastUpdate ?? 0));
    const serverSnapshotIsOlder =
      cachedLastUpdate > 0 && serverLastUpdate > 0 && serverLastUpdate < cachedLastUpdate;
    const serverWouldRegressProgress =
      cachedCurrentTimeSeconds >
      serverCurrentTimeSeconds + PLAY_START_PROGRESS_FLOOR_TOLERANCE_SECONDS;
    const serverFreshnessUnknown = serverLastUpdate <= 0;
    const shouldIgnoreStaleServerSnapshot =
      !serverProgress.isFinished &&
      serverWouldRegressProgress &&
      (serverSnapshotIsOlder || serverFreshnessUnknown);

    if (shouldIgnoreStaleServerSnapshot) {
      return {
        status: "ignored_as_stale" as const,
        progress: serverProgress,
        cachedCurrentTimeSeconds,
        cachedLastUpdate,
      };
    }

    this.updateUserServerStateCache({
      libraryItemId: resolvedLibraryItemId,
      currentTimeSeconds: serverCurrentTimeSeconds,
      durationSeconds: Math.max(
        Math.max(0, Math.floor(serverProgress.duration ?? 0)),
        Math.max(0, Math.floor(cachedProgress?.duration ?? 0)),
      ),
      isFinished: Boolean(serverProgress.isFinished),
    });

    return {
      status: "applied" as const,
      progress: serverProgress,
      cachedCurrentTimeSeconds,
      cachedLastUpdate,
    };
  }

  private startFreshServerProgressFetch(payload: {
    libraryItemId: string;
    bookTitle: string | null;
    sessionKind: ProgressLogSessionKind;
    signal?: AbortSignal;
  }) {
    if (isImportedAudiobookId(payload.libraryItemId) || !this.shouldFetchFreshServerProgressForLoad()) {
      return null;
    }

    return meApi
      .getProgress(payload.libraryItemId, payload.signal ? { signal: payload.signal } : undefined)
      .then((serverProgress) => {
        const result = this.applyServerProgressSnapshotToCache(
          payload.libraryItemId,
          serverProgress,
        );
        if (result.status === "applied" && typeof serverProgress.currentTime === "number") {
          displayedListeningPositionStore.getState().actions.acceptFreshServerProgress({
            libraryItemId: serverProgress.libraryItemId || payload.libraryItemId,
            positionMs: secondsToMs(Math.max(0, Math.floor(serverProgress.currentTime))),
            durationMs:
              typeof serverProgress.duration === "number"
                ? secondsToMs(Math.max(0, Math.floor(serverProgress.duration)))
                : undefined,
            isFinished: Boolean(serverProgress.isFinished),
          });
        }
        this.logFreshServerProgressFetch({
          libraryItemId: payload.libraryItemId,
          bookTitle: payload.bookTitle,
          sessionKind: payload.sessionKind,
          trigger: "load_book",
          result: result.status,
          fetchedCurrentTimeSeconds:
            typeof serverProgress.currentTime === "number"
              ? Math.max(0, Math.floor(serverProgress.currentTime))
              : null,
          cachedCurrentTimeSeconds: result.cachedCurrentTimeSeconds,
          fetchedLastUpdate:
            typeof serverProgress.lastUpdate === "number"
              ? Math.max(0, Math.floor(serverProgress.lastUpdate))
              : null,
          cachedLastUpdate: result.cachedLastUpdate,
          note:
            result.status === "applied"
              ? "Fresh server progress merged into the persisted query cache"
              : "Fresh server progress was ignored because cached progress looked newer",
        });
        return result;
      })
      .catch((error) => {
        const errorMessage =
          error instanceof Error ? error.message : "Fresh server progress request failed";
        this.logFreshServerProgressFetch({
          libraryItemId: payload.libraryItemId,
          bookTitle: payload.bookTitle,
          sessionKind: payload.sessionKind,
          trigger: "load_book",
          result: "failed",
          fetchedCurrentTimeSeconds: null,
          cachedCurrentTimeSeconds: null,
          fetchedLastUpdate: null,
          cachedLastUpdate: null,
          errorMessage,
        });
        return {
          status: "failed",
          errorMessage,
        } as FreshServerProgressFetchResultPayload;
      });
  }

  private async awaitFreshServerProgressForLoad(payload: {
    request: Promise<FreshServerProgressFetchResultPayload> | null;
    libraryItemId: string;
    bookTitle: string | null;
    sessionKind: ProgressLogSessionKind;
    abort?: () => void;
  }) {
    if (!payload.request) {
      return null;
    }

    const result = await raceWithTimeout(payload.request, LOAD_PROGRESS_FETCH_TIMEOUT_MS);

    if (!result) {
      // Abort the timed-out optional progress fetch so it stops competing on a slow link
      // and cannot later hit the 15s request timeout and mark the server unreachable.
      payload.abort?.();
      this.logFreshServerProgressFetch({
        libraryItemId: payload.libraryItemId,
        bookTitle: payload.bookTitle,
        sessionKind: payload.sessionKind,
        trigger: "load_book",
        result: "timed_out",
        fetchedCurrentTimeSeconds: null,
        cachedCurrentTimeSeconds: null,
        fetchedLastUpdate: null,
        cachedLastUpdate: null,
        note: `Fresh server progress did not return within ${LOAD_PROGRESS_FETCH_TIMEOUT_MS}ms`,
      });
      return null;
    }

    return result.status === "applied" ? result.progress : null;
  }

  private async reconcilePlaybackRate(reason: "play" | "status-transition") {
    const state = playbackStore.getState();
    if (!state.queue.length) return;

    const preferredRate = this.resolvePreferredRateForState(state);
    if (Math.abs(state.rate - preferredRate) > 0.0001) {
      playbackStore.getState().actions.setRate(preferredRate);
      if (state.libraryItemId) {
        deviceBooksStore
          .getState()
          .actions.setBookPlaybackRate(state.libraryItemId, preferredRate, {
            userKey: this.resolveUserKeyForLibraryItem(state.libraryItemId),
          });
      }
    }

    try {
      await this.engine.setRate(preferredRate, settingsStore.getState().pitchCorrectionQuality);
    } catch (error) {
      if (__DEV__) {
        console.warn("[player-service] rate:reconcile-failed", {
          reason,
          libraryItemId: state.libraryItemId,
          preferredRate,
          error,
        });
      }
    }
  }

  private async getCachedUserServerState(options?: { fetchIfMissing?: boolean }): Promise<{
    state: UserServerState | undefined;
    source: CachedUserServerStateSource;
  }> {
    const { fetchIfMissing = false } = options ?? {};
    const cachedSnapshot = this.getCachedUserServerStateSnapshot();
    if (cachedSnapshot.state || !fetchIfMissing || cachedSnapshot.source === "unavailable") {
      return {
        state: cachedSnapshot.state,
        source: cachedSnapshot.source,
      };
    }

    try {
      const cachedUserServerState = await queryClient.fetchQuery({
        queryKey: cachedSnapshot.queryKey,
        queryFn: () =>
          fetchReconciledUserServerState(queryClient, cachedSnapshot.activeLibraryUserKey),
        meta: { persist: true },
      });
      return { state: cachedUserServerState, source: "fetch_success" };
    } catch {
      return {
        state: undefined,
        source: "fetch_failed" as CachedUserServerStateSource,
      };
    }
  }

  private getCachedUserServerStateSnapshot() {
    const activeLibraryUserKey = authStore.getState().activeLibraryUserKey;
    const queryKey = queryKeys.userServerState(activeLibraryUserKey ?? "");
    if (!activeLibraryUserKey) {
      return {
        state: undefined,
        source: "unavailable" as CachedUserServerStateSource,
        activeLibraryUserKey: "",
        queryKey,
      };
    }

    const cachedUserServerState = queryClient.getQueryData<UserServerState>(queryKey);
    return {
      state: cachedUserServerState,
      source: cachedUserServerState
        ? ("cache_hit" as CachedUserServerStateSource)
        : ("skipped_fetch" as CachedUserServerStateSource),
      activeLibraryUserKey,
      queryKey,
    };
  }

  private getQueuedProgressForCandidateIds(candidateIds: string[]) {
    const { activeLibraryUserKey, storedUserId } = authStore.getState();
    const resolvedUserKey =
      activeLibraryUserKey ??
      storedUserId ??
      candidateIds
        .map(
          (candidateId) =>
            deviceBooksStore.getState().downloadedOwnerUserIdsById[candidateId]?.[0] ?? null,
        )
        .find((ownerUserId): ownerUserId is string => Boolean(ownerUserId));
    if (!resolvedUserKey) {
      return null;
    }

    const queueByItemId = deviceBooksStore.getState().pendingProgressByUser[resolvedUserKey] ?? {};
    const directQueuedProgress = candidateIds
      .map((candidateId) => queueByItemId[candidateId])
      .find((progress): progress is PendingProgressSync => Boolean(progress));
    if (directQueuedProgress) {
      return directQueuedProgress;
    }

    return pickNewestQueuedProgress(
      Object.values(queueByItemId).filter((progress) =>
        candidateIds.includes(progress.libraryItemId),
      ),
    );
  }

  private getCachedProgressForCandidateIds(
    candidateIds: string[],
    cachedUserServerState?: UserServerState,
  ) {
    const progressByLibraryItemId =
      cachedUserServerState?.progressByLibraryItemId ??
      // Compatibility for older persisted query shape.
      (
        cachedUserServerState as UserServerState & {
          progressByBookId?: UserServerState["progressByLibraryItemId"];
        }
      )?.progressByBookId ??
      {};

    const directCachedUserProgress = candidateIds
      .map((candidateId) => progressByLibraryItemId[candidateId])
      .find((progress) => typeof progress?.currentTime === "number");
    const fallbackCachedUserProgress = pickNewestProgress(
      Object.values(progressByLibraryItemId).filter((progress) => {
        if (!progress || typeof progress.currentTime !== "number") return false;
        const libraryItemId = progress.libraryItemId;
        const mediaItemId = progress.mediaItemId;
        return (
          (typeof libraryItemId === "string" && candidateIds.includes(libraryItemId)) ||
          (typeof mediaItemId === "string" && candidateIds.includes(mediaItemId))
        );
      }),
    );

    return directCachedUserProgress ?? fallbackCachedUserProgress;
  }

  private seedDisplayedResumePositionForLoad(payload: {
    candidateIds: string[];
    cachedUserServerState?: UserServerState;
    libraryItemId: string;
    durationMs: number;
  }) {
    const cachedUserProgress = this.getCachedProgressForCandidateIds(
      payload.candidateIds,
      payload.cachedUserServerState,
    );
    const carPlayResumeSnapshot = getCarPlayResumeSnapshotForCandidateIds(payload.candidateIds);
    const queuedProgress = this.getQueuedProgressForCandidateIds(payload.candidateIds);
    const persisted = playbackStore.getState();
    const persistedPositionMs = payload.candidateIds.some(
      (candidateId) => persisted.libraryItemId === candidateId,
    )
      ? persisted.positionMs
      : 0;
    const cachedCurrentTimeSeconds =
      typeof cachedUserProgress?.currentTime === "number"
        ? Math.max(0, Math.floor(cachedUserProgress.currentTime))
        : null;
    const queuedCurrentTimeSeconds =
      typeof queuedProgress?.currentTime === "number"
        ? Math.max(0, Math.floor(queuedProgress.currentTime))
        : null;
    const carPlayCurrentTimeSeconds =
      typeof carPlayResumeSnapshot?.currentTimeSeconds === "number"
        ? Math.max(0, Math.floor(carPlayResumeSnapshot.currentTimeSeconds))
        : null;
    const persistedCurrentTimeSeconds =
      persistedPositionMs > 0 ? msToSeconds(persistedPositionMs) : null;
    const bestServerCurrentTimeSeconds = cachedCurrentTimeSeconds ?? 0;
    const serverWouldBeatQueuedZero =
      !queuedProgress?.isFinished &&
      (queuedCurrentTimeSeconds ?? 0) <= 0 &&
      bestServerCurrentTimeSeconds > STALE_ZERO_PROGRESS_GUARD_SECONDS;
    const candidates: ProgressResolutionCandidate[] = [
      {
        source: "persisted_query_cache",
        available: cachedCurrentTimeSeconds !== null,
        currentTimeSeconds: cachedCurrentTimeSeconds,
        durationSeconds:
          typeof cachedUserProgress?.duration === "number"
            ? Math.max(0, Math.floor(cachedUserProgress.duration))
            : null,
        isFinished:
          typeof cachedUserProgress?.isFinished === "boolean"
            ? cachedUserProgress.isFinished
            : null,
        lastUpdate:
          typeof cachedUserProgress?.lastUpdate === "number"
            ? Math.max(0, Math.floor(cachedUserProgress.lastUpdate))
            : null,
        note: "Seeded from cached user server state before fresh server progress returned",
      },
      {
        source: "carplay_resume_snapshot",
        available: carPlayCurrentTimeSeconds !== null,
        currentTimeSeconds: carPlayCurrentTimeSeconds,
        durationSeconds:
          typeof carPlayResumeSnapshot?.durationSeconds === "number"
            ? Math.max(0, Math.floor(carPlayResumeSnapshot.durationSeconds))
            : null,
        isFinished:
          typeof carPlayResumeSnapshot?.isFinished === "boolean"
            ? carPlayResumeSnapshot.isFinished
            : null,
        lastUpdate:
          typeof carPlayResumeSnapshot?.updatedAt === "number"
            ? Math.max(0, Math.floor(carPlayResumeSnapshot.updatedAt))
            : null,
        note: "Seeded from CarPlay's local per-book resume snapshot",
      },
      {
        source: "queue",
        available: queuedCurrentTimeSeconds !== null,
        currentTimeSeconds: queuedCurrentTimeSeconds,
        durationSeconds: null,
        isFinished:
          typeof queuedProgress?.isFinished === "boolean" ? queuedProgress.isFinished : null,
        lastUpdate:
          typeof queuedProgress?.updatedAt === "number"
            ? Math.max(0, Math.floor(queuedProgress.updatedAt))
            : null,
        note: serverWouldBeatQueuedZero
          ? "Ignored as a stale queued zero-progress entry"
          : "Seeded from pending local queued progress",
      },
      {
        source: "persisted_playback",
        available: persistedCurrentTimeSeconds !== null,
        currentTimeSeconds: persistedCurrentTimeSeconds,
        durationSeconds: persistedCurrentTimeSeconds,
        isFinished: null,
        lastUpdate: null,
        note: "Seeded from persisted playback-store position",
      },
    ];
    const chosenCandidate = chooseResumeResolutionCandidate(candidates, {
      ignoreQueue: serverWouldBeatQueuedZero,
    });
    const chosenCurrentTimeSeconds = Math.max(0, chosenCandidate?.currentTimeSeconds ?? 0);

    displayedListeningPositionStore.getState().actions.setResumeResolution({
      libraryItemId: payload.libraryItemId,
      positionMs: secondsToMs(chosenCurrentTimeSeconds),
      durationMs: Math.max(
        payload.durationMs,
        secondsToMs(Math.max(0, chosenCandidate?.durationSeconds ?? 0)),
      ),
      isFinished: Boolean(chosenCandidate?.isFinished),
    });
  }

  private resolveProgressFloorMsForFailedStart(libraryItemId: string, requestedPositionMs: number) {
    const candidateIds = this.buildCandidateIds(libraryItemId);
    const cachedProgress = this.getCachedProgressForLibraryItem(libraryItemId);
    const queuedProgress = this.getQueuedProgressForCandidateIds(candidateIds);
    const carPlayResumeSnapshot = getCarPlayResumeSnapshotForCandidateIds(candidateIds);
    const persisted = playbackStore.getState();
    const persistedPositionMs =
      persisted.libraryItemId === libraryItemId ? Math.max(0, persisted.positionMs) : 0;
    const cachedPositionMs = secondsToMs(Math.max(0, Math.floor(cachedProgress?.currentTime ?? 0)));
    const queuedPositionMs = secondsToMs(Math.max(0, Math.floor(queuedProgress?.currentTime ?? 0)));
    const carPlayPositionMs = secondsToMs(
      Math.max(0, Math.floor(carPlayResumeSnapshot?.currentTimeSeconds ?? 0)),
    );

    return Math.max(
      0,
      requestedPositionMs,
      persistedPositionMs,
      cachedPositionMs,
      carPlayPositionMs,
      queuedPositionMs,
    );
  }

  private resolveResumePositionMs(payload: {
    candidateIds: string[];
    cachedUserServerState?: UserServerState;
    freshServerProgress?: Awaited<ReturnType<typeof meApi.getProgress>> | null;
    libraryItemId: string;
    bookTitle: string | null;
    sessionKind: ProgressLogSessionKind;
    serverStateSource: CachedUserServerStateSource;
  }) {
    const {
      candidateIds,
      cachedUserServerState,
      freshServerProgress,
      libraryItemId,
      bookTitle,
      sessionKind,
      serverStateSource,
    } = payload;
    const cachedUserProgress = this.getCachedProgressForCandidateIds(
      candidateIds,
      cachedUserServerState,
    );
    const carPlayResumeSnapshot = getCarPlayResumeSnapshotForCandidateIds(candidateIds);
    const queuedProgress = this.getQueuedProgressForCandidateIds(candidateIds);

    const persisted = playbackStore.getState();
    const persistedPositionMs = candidateIds.some(
      (candidateId) => persisted.libraryItemId === candidateId,
    )
      ? persisted.positionMs
      : 0;
    const freshServerCurrentTimeSeconds =
      typeof freshServerProgress?.currentTime === "number"
        ? Math.max(0, Math.floor(freshServerProgress.currentTime))
        : null;
    const cachedServerCurrentTimeSeconds =
      typeof cachedUserProgress?.currentTime === "number"
        ? Math.max(0, Math.floor(cachedUserProgress.currentTime))
        : null;
    const bestServerCurrentTimeSeconds = Math.max(
      freshServerCurrentTimeSeconds ?? 0,
      cachedServerCurrentTimeSeconds ?? 0,
    );
    const queuedCurrentTimeSeconds =
      typeof queuedProgress?.currentTime === "number"
        ? Math.max(0, Math.floor(queuedProgress.currentTime))
        : null;
    const carPlayCurrentTimeSeconds =
      typeof carPlayResumeSnapshot?.currentTimeSeconds === "number"
        ? Math.max(0, Math.floor(carPlayResumeSnapshot.currentTimeSeconds))
        : null;
    const persistedCurrentTimeSeconds =
      persistedPositionMs > 0 ? msToSeconds(persistedPositionMs) : null;
    const serverWouldBeatQueuedZero =
      !queuedProgress?.isFinished &&
      (queuedCurrentTimeSeconds ?? 0) <= 0 &&
      bestServerCurrentTimeSeconds > STALE_ZERO_PROGRESS_GUARD_SECONDS;

    const candidates: ProgressResolutionCandidate[] = [
      {
        source: "fresh_server_fetch",
        available: freshServerCurrentTimeSeconds !== null,
        currentTimeSeconds: freshServerCurrentTimeSeconds,
        durationSeconds:
          typeof freshServerProgress?.duration === "number"
            ? Math.max(0, Math.floor(freshServerProgress.duration))
            : null,
        isFinished:
          typeof freshServerProgress?.isFinished === "boolean"
            ? freshServerProgress.isFinished
            : null,
        lastUpdate:
          typeof freshServerProgress?.lastUpdate === "number"
            ? Math.max(0, Math.floor(freshServerProgress.lastUpdate))
            : null,
        note:
          freshServerCurrentTimeSeconds !== null
            ? "Fetched from server during load before resume selection"
            : "Fresh server progress was unavailable within the load timeout",
      },
      {
        source: "persisted_query_cache",
        available: cachedServerCurrentTimeSeconds !== null,
        currentTimeSeconds: cachedServerCurrentTimeSeconds,
        durationSeconds:
          typeof cachedUserProgress?.duration === "number"
            ? Math.max(0, Math.floor(cachedUserProgress.duration))
            : null,
        isFinished:
          typeof cachedUserProgress?.isFinished === "boolean"
            ? cachedUserProgress.isFinished
            : null,
        lastUpdate:
          typeof cachedUserProgress?.lastUpdate === "number"
            ? Math.max(0, Math.floor(cachedUserProgress.lastUpdate))
            : null,
        note:
          serverStateSource === "cache_hit"
            ? "Loaded from cached user server state"
            : "No persisted React Query progress candidate was available",
      },
      {
        source: "carplay_resume_snapshot",
        available: carPlayCurrentTimeSeconds !== null,
        currentTimeSeconds: carPlayCurrentTimeSeconds,
        durationSeconds:
          typeof carPlayResumeSnapshot?.durationSeconds === "number"
            ? Math.max(0, Math.floor(carPlayResumeSnapshot.durationSeconds))
            : null,
        isFinished:
          typeof carPlayResumeSnapshot?.isFinished === "boolean"
            ? carPlayResumeSnapshot.isFinished
            : null,
        lastUpdate:
          typeof carPlayResumeSnapshot?.updatedAt === "number"
            ? Math.max(0, Math.floor(carPlayResumeSnapshot.updatedAt))
            : null,
        note: carPlayResumeSnapshot
          ? "CarPlay local per-book resume snapshot"
          : "No CarPlay resume snapshot was available",
      },
      {
        source: "queue",
        available: queuedCurrentTimeSeconds !== null,
        currentTimeSeconds: queuedCurrentTimeSeconds,
        durationSeconds: null,
        isFinished:
          typeof queuedProgress?.isFinished === "boolean" ? queuedProgress.isFinished : null,
        lastUpdate:
          typeof queuedProgress?.updatedAt === "number"
            ? Math.max(0, Math.floor(queuedProgress.updatedAt))
            : null,
        note: serverWouldBeatQueuedZero
          ? "Ignored as a stale queued zero-progress entry"
          : queuedProgress
            ? "Pending local queued progress"
            : "No queued progress candidate was available",
      },
      {
        source: "persisted_playback",
        available: persistedCurrentTimeSeconds !== null,
        currentTimeSeconds: persistedCurrentTimeSeconds,
        durationSeconds: persistedCurrentTimeSeconds,
        isFinished: null,
        lastUpdate: null,
        note:
          persistedCurrentTimeSeconds !== null
            ? "Persisted playback-store resume position"
            : "No persisted playback-store position was available",
      },
    ];

    const chosenCandidate = chooseResumeResolutionCandidate(candidates, {
      ignoreQueue: serverWouldBeatQueuedZero,
    });

    const chosenSource: ProgressResolutionSource = chosenCandidate?.source ?? "none";
    const chosenCurrentTimeSeconds = Math.max(0, chosenCandidate?.currentTimeSeconds ?? 0);
    const reason =
      chosenSource === "queue"
        ? bestServerCurrentTimeSeconds > 0 || persistedCurrentTimeSeconds !== null
          ? "Queued local progress was the furthest non-stale resume point"
          : "Queued local progress was the only available resume point"
        : chosenSource === "persisted_playback"
          ? "Persisted playback-store position was ahead of the other resume candidates"
          : chosenSource === "carplay_resume_snapshot"
            ? "CarPlay local resume snapshot was the best available resume point"
            : chosenSource === "fresh_server_fetch"
              ? "Fresh server progress was the best available resume point"
              : chosenSource === "persisted_query_cache"
                ? "Persisted React Query progress cache was the best available resume point"
                : "No saved progress was available";

    progressLogStore.getState().actions.appendEntry({
      eventType: "progress_resolution",
      trigger: "load_book",
      libraryItemId,
      title: bookTitle,
      sessionKind,
      serverStateSource,
      chosenSource,
      chosenCurrentTimeSeconds,
      reason,
      candidates,
    });

    return secondsToMs(chosenCurrentTimeSeconds);
  }

  private resolveDownloadedSession(libraryItemId: string): {
    libraryItemId: string;
    bookTitle: string;
    sessionId: string;
    queue: PlaybackQueueItem[];
    durationMs: number;
    chapterIndex: ReturnType<typeof buildChapterIndex>;
  } | null {
    if (isImportedAudiobookId(libraryItemId)) return this.resolveImportedSession(libraryItemId);
    const state = deviceBooksStore.getState();
    const details = state.downloadedDetailsById[libraryItemId];
    const downloadInfo = state.downloadedBookData[libraryItemId];
    if (!details || !downloadInfo?.audioTracks?.length) {
      return null;
    }

    const downloadTrackByIno = new Map(
      downloadInfo.audioTracks.map((downloadTrack) => [downloadTrack.ino, downloadTrack] as const),
    );
    const orderedTracksFromDetails = details.media.audioFiles
      .map((audioFile) => downloadTrackByIno.get(audioFile.ino))
      .filter((track): track is DownloadTrack => Boolean(track));
    const remainingTracks = downloadInfo.audioTracks.filter(
      (track) => !details.media.audioFiles.some((audioFile) => audioFile.ino === track.ino),
    );
    const orderedTracks = [...orderedTracksFromDetails, ...remainingTracks];
    const detailsTrackByIno = new Map(
      details.media.audioFiles.map((audioFile) => [audioFile.ino, audioFile] as const),
    );
    const normalizedTracks: (DownloadTrack & {
      normalizedStartOffset: number;
      normalizedDuration: number;
    })[] = [];
    let rollingStartOffset = 0;
    orderedTracks.forEach((track) => {
      const detailsTrack = detailsTrackByIno.get(track.ino);
      const normalizedDuration =
        Number.isFinite(track.duration) && track.duration > 0
          ? track.duration
          : Number.isFinite(detailsTrack?.duration) && (detailsTrack?.duration ?? 0) > 0
            ? (detailsTrack?.duration ?? 0)
            : 0;
      const preferredStartOffset =
        Number.isFinite(track.startOffset) && track.startOffset >= 0
          ? track.startOffset
          : rollingStartOffset;
      const normalizedStartOffset = Math.max(rollingStartOffset, preferredStartOffset);
      normalizedTracks.push({
        ...track,
        normalizedStartOffset,
        normalizedDuration,
      });
      rollingStartOffset = normalizedStartOffset + normalizedDuration;
    });

    const author =
      details.media.metadata.authors?.map((value) => value.name).join(", ") ||
      details.media.metadata.authorName ||
      "Unknown";
    const fallbackTitle = details.media.metadata.title || "Unknown";
    const fallbackArtworkUri = (() => {
      try {
        return buildNowPlayingArtworkUrl(libraryItemId, {
          token: authStore.getState().accessToken,
          version: details.updatedAt,
        });
      } catch {
        return undefined;
      }
    })();
    const artworkUri = resolveStoredDownloadCoverUri(downloadInfo) ?? fallbackArtworkUri;
    const queue: PlaybackQueueItem[] = normalizedTracks
      .filter((track) => Boolean(resolveStoredDownloadTrackUri(track)))
      .map((track, trackIndex) =>
        this.toDownloadedQueueItem({
          libraryItemId,
          author,
          fallbackTitle,
          artworkUri,
          track,
          trackIndex,
          detailsTrack: detailsTrackByIno.get(track.ino),
        }),
      );
    if (!queue.length) {
      return null;
    }

    const audioTracks: AudioTrack[] = normalizedTracks.map((track, trackIndex) => {
      const detailsTrack = detailsTrackByIno.get(track.ino);
      return {
        index: trackIndex,
        startOffset: track.normalizedStartOffset,
        duration: track.normalizedDuration,
        title: detailsTrack?.title || track.filename || fallbackTitle,
        contentUrl: "",
        mimeType: detailsTrack?.mimeType || "audio/mpeg",
        codec: detailsTrack?.codec ?? null,
        metadata: null,
      };
    });

    const chapterIndex = buildChapterIndex(details.media.chapters, audioTracks);
    const fallbackDurationMs = queue.reduce((total, track) => total + track.durationMs, 0);
    const durationMs = secondsToMs(details.media.duration) || fallbackDurationMs;

    return {
      libraryItemId,
      bookTitle: fallbackTitle,
      sessionId: LOCAL_SESSION_ID,
      queue,
      durationMs,
      chapterIndex,
    };
  }

  private resolveImportedSession(libraryItemId: string) {
    const record = importedBooksStore.getState().importedBooksById[libraryItemId];
    if (!record || record.removedAt) return null;
    return buildImportedAudiobookSession(record, {
      sessionId: LOCAL_SESSION_ID,
      resolveTrackUri: (track) => resolveDocumentRelativePath(track.relativePath),
      artworkUri: resolveDocumentRelativePath(record.coverRelativePath) ?? undefined,
    });
  }

  private toDownloadedQueueItem(payload: {
    libraryItemId: string;
    author: string;
    fallbackTitle: string;
    artworkUri?: string;
    track: DownloadTrack & {
      normalizedStartOffset?: number;
      normalizedDuration?: number;
    };
    trackIndex: number;
    detailsTrack?: {
      title?: string;
      mimeType?: string;
    };
  }): PlaybackQueueItem {
    const trackUri = resolveStoredDownloadTrackUri(payload.track);
    if (!trackUri) {
      throw new Error("Downloaded track path is unavailable in this build.");
    }

    return {
      id: `${payload.libraryItemId}-download-${payload.trackIndex}`,
      libraryItemId: payload.libraryItemId,
      sessionId: LOCAL_SESSION_ID,
      trackIndex: payload.trackIndex,
      // Book title, not the per-file track title: this string becomes the
      // Now Playing title on the lock screen and CarPlay, where a raw
      // filename like "01.mp3" is meaningless.
      title: payload.fallbackTitle,
      author: payload.author,
      artworkUri: payload.artworkUri,
      durationMs: secondsToMs(payload.track.normalizedDuration ?? payload.track.duration),
      startOffsetMs: secondsToMs(payload.track.normalizedStartOffset ?? payload.track.startOffset),
      source: {
        uri: trackUri,
        mimeType: payload.detailsTrack?.mimeType,
        isLocal: true,
      },
    };
  }

  private classifyPlaybackFailure(error: unknown): Error {
    if (error instanceof PlaybackStorageFailureError || error instanceof ImportedAudioUnavailableError) return error;
    if (error instanceof Error && /\b(?:storage|sqlite|checkpoint)\b/i.test(error.name + " " + error.message)) {
      return new PlaybackStorageFailureError();
    }
    if (error instanceof Error && isNonFallbackAuthOrStorageError(error)) return error;
    return isStreamedPlaybackStartFailure(error) ? error : new StreamedPlaybackStartFailureError();
  }

  /** Resolves true once this call confirmed playback, false when it ended without playing. */
  private async performPlay(options?: {
    touchProgressCache?: boolean;
    updatePlaybackStore?: boolean;
    disableLocalStreamFallback?: boolean;
    disableStreamResumeRebuild?: boolean;
    applyAutoRewind?: boolean;
    skipNativeStart?: boolean;
    /** The caller recovers a failed stream itself: throw without resetting or pausing. */
    deferStreamFailure?: boolean;
    startTimeoutMs?: number;
  }): Promise<boolean> {
    const actionEpoch = this.playbackActionEpoch;
    const requestRevision = this.playbackRequestRevision;
    const signal = this.transportAbort.signal;
    const state = playbackStore.getState();
    const initialTrack = state.queue[state.currentTrackIndex];
    const isStandaloneStreamResume =
      !state.isPreparingPlayback &&
      options?.updatePlaybackStore !== false &&
      !options?.deferStreamFailure &&
      !options?.disableStreamResumeRebuild &&
      Boolean(state.libraryItemId) &&
      state.sessionId !== LOCAL_SESSION_ID &&
      Boolean(initialTrack && !initialTrack.source.isLocal);
    const attemptTimeoutMs =
      options?.startTimeoutMs ??
      (isStandaloneStreamResume
        ? STREAM_RESUME_IN_PLACE_TIMEOUT_MS
        : STREAMED_PLAYBACK_START_TIMEOUT_MS);
    const attempt =
      state.isPreparingPlayback && this.playbackAttempt
        ? this.playbackAttempt
        : this.beginPlaybackAttempt(undefined, attemptTimeoutMs);
    const assertCurrent = () => {
      if (actionEpoch !== this.playbackActionEpoch || requestRevision !== this.playbackRequestRevision || !this.wantedPlayback) throw new PlaybackCancelledError();
    };
    this.logDebug("play");
    if (!state.queue.length) { this.finishPlaybackAttempt(attempt); return false; }
    try {
    if (options?.updatePlaybackStore !== false && options?.applyAutoRewind !== false) {
      await this.awaitPlaybackStep(this.applyAutoRewindBeforePlay(state), actionEpoch);
    }
    assertCurrent();
    const playbackStateAfterAutoRewind = playbackStore.getState();
    if (options?.updatePlaybackStore !== false && isAtListeningEnd(playbackStateAfterAutoRewind)) {
      // Nothing is left to play: the engine would never move, and the movement wait below would
      // stall for its full timeout (twice, with the retry). End at once instead. Clearing the
      // request also stops the provisional streamed start from looping back into performPlay.
      this.playbackTrace("performPlay:at-listening-end");
      this.publishPlaybackRequest("paused");
      playbackStore.getState().actions.setPlaybackState("ended");
      return false;
    }
    const currentTrack =
      playbackStateAfterAutoRewind.queue[playbackStateAfterAutoRewind.currentTrackIndex];
    if (currentTrack && !currentTrack.source.isLocal && !this.canUseServer()) {
      throw new StreamedPlaybackStartFailureError(
        "Audiobookshelf is unreachable. Only downloaded audiobooks can play.",
      );
    }
    const shouldVerifyDownloadedPlayback =
      options?.updatePlaybackStore !== false && Boolean(currentTrack?.source.isLocal);
    const isStreamedTrack = Boolean(currentTrack && !currentTrack.source.isLocal);
    const movementIdleTimeoutMs = isStandaloneStreamResume
      ? STREAM_RESUME_IN_PLACE_TIMEOUT_MS
      : isStreamedTrack
        ? PLAYBACK_MOVEMENT_IDLE_TIMEOUT_MS
        : 15_000;
    const movementMaxTimeoutMs = isStandaloneStreamResume
      ? STREAM_RESUME_IN_PLACE_TIMEOUT_MS
      : isStreamedTrack
        ? PLAYBACK_MOVEMENT_MAX_TIMEOUT_MS
        : 15_000;

      assertCurrent();
      if (!options?.skipNativeStart) {
        await this.awaitTransportStep(this.engine.play(), actionEpoch, signal, movementMaxTimeoutMs);
        assertCurrent();
      }
      this.playbackTrace("performPlay:waiting-for-playing");

      try {
        await this.awaitTransportStep(
          this.engine.waitForPlaying({
            timeoutMs: movementIdleTimeoutMs,
            maxTimeoutMs: movementMaxTimeoutMs,
          }),
          actionEpoch,
          signal,
          movementMaxTimeoutMs,
        );
      } catch (waitError) {
        assertCurrent();
        const remainingForRetry = Math.max(0, attempt.deadline - Date.now());
        if (isStandaloneStreamResume && remainingForRetry <= 1_000) {
          throw waitError;
        }
        this.playbackTrace(
          `performPlay:playing-wait-retry ${waitError instanceof Error ? waitError.message : String(waitError)}`,
        );
        // Some devices can settle in PAUSED/STOPPED briefly after load.
        // Retry play once, then wait again before surfacing an error.
        const retryBudgetMs = isStandaloneStreamResume
          ? Math.min(15_000, remainingForRetry)
          : 15_000;
        await this.awaitTransportStep(this.engine.play(), actionEpoch, signal, retryBudgetMs);
        await this.awaitTransportStep(
          this.engine.waitForPlaying({ timeoutMs: retryBudgetMs }),
          actionEpoch,
          signal,
          retryBudgetMs,
        );
      }
      assertCurrent();
      this.playbackTrace("performPlay:playing-confirmed");

      this.logSnapshot("after play");
      if (options?.updatePlaybackStore !== false) {
        playbackStore.getState().actions.setPlaybackState("playing");
        playbackStore.getState().actions.setError(null);
      }
      // Arm interval sync from play start so we do not flush transient 0s immediately.
      this.lastSyncAttemptAt = Date.now();
      if (options?.updatePlaybackStore !== false && options?.touchProgressCache !== false) {
        this.runPlaybackFollowUp("touch-play-start-cache", () =>
          this.touchUserServerStateCacheForPlayStart(),
        );
      }
      if (shouldVerifyDownloadedPlayback) {
        this.runPlaybackFollowUp("downloaded-playback-progress-watchdog", () =>
          this.waitForDownloadedPlaybackProgress(),
        );
      }
      if (options?.updatePlaybackStore !== false) {
        this.runPlaybackFollowUp("playback-rate-reconcile", () =>
          this.reconcilePlaybackRate("play"),
        );
      }
      this.releaseAudibleIntent("playing");
      this.finishPlaybackAttempt(attempt);
      this.logPlaybackResult("started");
      return true;
    } catch (error) {
      if (actionEpoch !== this.playbackActionEpoch) return false;
      if (error instanceof PlaybackStorageFailureError) throw error;
      if (requestRevision !== this.playbackRequestRevision || error instanceof PlaybackCancelledError) return false;
      if (!this.wantedPlayback) return false;
      const message = error instanceof Error ? error.message : "Unable to start playback";
      const currentState = playbackStore.getState();
      const fallbackTarget = resolveLocalPlaybackFallbackTarget({
        libraryItemId: currentState.libraryItemId,
        episodeId: currentState.episodeId,
        sessionId: currentState.sessionId,
      });
      const shouldFallbackToStreaming =
        Boolean(fallbackTarget) &&
        isStreamedPlaybackStartFailure(this.classifyPlaybackFailure(error)) &&
        !this.localStreamFallbackInFlight &&
        options?.disableLocalStreamFallback !== true &&
        this.canUseServer();

      if (shouldFallbackToStreaming && fallbackTarget) {
        this.localStreamFallbackInFlight = true;
        try {
          await runLocalPlaybackFallback(fallbackTarget, {
            loadEpisode: (target) =>
              this.loadEpisode(
                target.libraryItemId,
                target.episodeId,
                {
                  autoPlay: true,
                  episodeTitle: currentState.bookTitle,
                  podcastTitle: currentState.secondaryTitle,
                },
                { preferDownloaded: false },
              ),
            loadBook: (target) =>
              this.loadBook(
                target.libraryItemId,
                { autoPlay: true },
                {
                  preferDownloaded: false,
                },
              ),
          });
          return true;
        } catch (fallbackError) {
          throw fallbackError;
        } finally {
          this.localStreamFallbackInFlight = false;
        }
      }

      const shouldRebuildStaleStream =
        isStandaloneStreamResume &&
        !currentState.isPreparingPlayback &&
        Boolean(currentState.libraryItemId) &&
        currentState.sessionId !== LOCAL_SESSION_ID &&
        !currentState.queue[currentState.currentTrackIndex]?.source.isLocal &&
        isStreamedPlaybackStartFailure(this.classifyPlaybackFailure(error)) &&
        this.canUseServer();

      let closedStaleSessionForRebuild = false;
      if (shouldRebuildStaleStream && currentState.libraryItemId) {
        const targetLibraryItemId = currentState.libraryItemId;
        const targetEpisodeId = currentState.episodeId;
        this.finishPlaybackAttempt(attempt);
        await withPlaybackStartTimeout(
          this.captureNativePosition("stream_recovery"),
          2_000,
        ).catch(() => undefined);
        if (
          !this.wantedPlayback ||
          actionEpoch !== this.playbackActionEpoch ||
          requestRevision !== this.playbackRequestRevision
        ) {
          return false;
        }
        this.playbackTrace(
          `performPlay:stale-stream-rebuild ${targetLibraryItemId}${targetEpisodeId ? `:${targetEpisodeId}` : ""}`,
        );
        this.clearActiveStreamSession(currentState.sessionId);
        this.closeProvisionalSession(currentState.sessionId);
        closedStaleSessionForRebuild = true;
        try {
          if (targetEpisodeId) {
            await this.loadEpisode(
              targetLibraryItemId,
              targetEpisodeId,
              {
                autoPlay: true,
                episodeTitle: currentState.bookTitle,
                podcastTitle: currentState.secondaryTitle,
              },
              {
                preferDownloaded: false,
                forceFreshSession: true,
                preserveRequestedState: true,
              },
            );
          } else {
            await this.loadBook(
              targetLibraryItemId,
              { autoPlay: true },
              {
                preferDownloaded: false,
                forceFreshSession: true,
                preserveRequestedState: true,
              },
            );
          }
          return true;
        } catch (rebuildError) {
          if (rebuildError instanceof PlaybackStorageFailureError) throw rebuildError;
          if (!this.wantedPlayback || rebuildError instanceof PlaybackCancelledError) return false;
          const postRebuildState = playbackStore.getState();
          if (
            postRebuildState.libraryItemId !== targetLibraryItemId ||
            postRebuildState.episodeId !== targetEpisodeId
          ) {
            return false;
          }
          if (!postRebuildState.queue.length && postRebuildState.playbackState === "error") {
            throw this.markPlaybackFailure(this.classifyPlaybackFailure(rebuildError));
          }
        }
      }

      const failure = this.markPlaybackFailure(currentState.sessionId === LOCAL_SESSION_ID && error instanceof Error ? error : this.classifyPlaybackFailure(error));
      if (options?.deferStreamFailure) throw failure;
      if (options?.updatePlaybackStore !== false && currentState.libraryItemId && currentState.sessionId !== LOCAL_SESSION_ID) {
        if (this.playbackAttempt) abortPlaybackAttempt(this.playbackAttempt.controller, failure instanceof Error ? failure : new StreamedPlaybackStartFailureError());
        await this.resetAfterStreamedPlaybackStartFailure({
          libraryItemId: currentState.libraryItemId, episodeId: currentState.episodeId,
          secondaryTitle: currentState.secondaryTitle, bookTitle: currentState.bookTitle,
          sessionId: closedStaleSessionForRebuild ? "" : currentState.sessionId ?? "",
          currentTimeMs: currentState.positionMs,
          durationMs: currentState.durationMs, rate: currentState.rate,
          errorMessage: failure instanceof Error ? failure.message : message,
        });
      } else if (options?.updatePlaybackStore !== false) {
        this.publishPlaybackRequest("paused");
        playbackStore.getState().actions.setPlaybackState("ready");
        playbackStore.getState().actions.setError(message);
      }
      throw failure;
    } finally {
      this.finishPlaybackAttempt(attempt);
    }
  }

  private getPauseSyncSignature(state: PlaybackStoreState) {
    if (!state.libraryItemId || !state.sessionId) return null;
    const currentTimeSeconds = msToSeconds(state.positionMs);
    const isFinished =
      state.durationMs > 0 && state.positionMs >= state.durationMs - secondsToMs(3);
    return `${state.libraryItemId}:${currentTimeSeconds}:${isFinished ? "finished" : "active"}`;
  }

  private async syncPauseLikeProgress(
    reason: Extract<ProgressSyncReason, "pause" | "external_pause">,
    options?: {
      state?: PlaybackStoreState;
    },
  ) {
    await this.flushPendingSkipBurstBeforeExit();
    const state = options?.state ?? playbackStore.getState();
    const signature = this.getPauseSyncSignature(state);
    const now = Date.now();
    if (!signature) {
      return { syncAttempted: false, dedupeSkipped: false };
    }

    const dedupeSkipped = Boolean(
      signature === this.lastPauseSyncSignature &&
      now - this.lastPauseSyncAt <= PAUSE_SYNC_DEDUPE_WINDOW_MS,
    );

    if (dedupeSkipped) {
      return { syncAttempted: false, dedupeSkipped };
    }

    this.lastPauseSyncSignature = signature;
    this.lastPauseSyncAt = now;
    await this.syncProgress(reason, { state });
    return { syncAttempted: true, dedupeSkipped: false };
  }

  private async performPause(options?: { syncProgress?: boolean; updatePlaybackStore?: boolean }) {
    const actionEpoch = this.playbackActionEpoch;
    const requestRevision = this.playbackRequestRevision;
    this.logDebug("pause");
    const stateBeforePause = playbackStore.getState();
    await withPlaybackStartTimeout(this.engine.pause(), 4_000);
    if (actionEpoch !== this.playbackActionEpoch || requestRevision !== this.playbackRequestRevision) return;
    if (playbackStore.getState().isPreparingPlayback) {
      // Preparation owns its deadline and source; Pause changes only its outcome.
      return;
    }
    if (options?.updatePlaybackStore !== false) {
      playbackStore.getState().actions.setPlaybackState(playbackStore.getState().queue.length ? "paused" : "idle");
      this.releaseAudibleIntent("paused");
    }
    await withPlaybackStartTimeout(this.flushPendingSkipBurstBeforeExit(), 4_000);
    if (actionEpoch !== this.playbackActionEpoch || requestRevision !== this.playbackRequestRevision) return;
    try { await this.captureNativePosition("pause"); }
    catch (error) {
      if (error instanceof PlaybackCancelledError ||
          (requestRevision !== this.playbackRequestRevision && !(error instanceof PlaybackStorageFailureError))) return;
      throw error;
    }
    if (actionEpoch !== this.playbackActionEpoch || requestRevision !== this.playbackRequestRevision) return;
    this.logSnapshot("after pause");
    if (options?.updatePlaybackStore !== false) {
      playbackStore.getState().actions.setPlaybackState(playbackStore.getState().queue.length ? "paused" : "idle");
    }
    if (options?.updatePlaybackStore !== false && stateBeforePause.playbackState === "playing") {
      this.recordListeningInterruptionForState(stateBeforePause);
    }
    if (options?.updatePlaybackStore !== false && options?.syncProgress !== false) {
      this.runPlaybackFollowUp("pause-progress-sync", () =>
        this.syncPauseLikeProgress("pause", {
          state: playbackStore.getState(),
        }),
      );
    }
  }

  private preparationMatches(libraryItemId: string | null, episodeId: string | null) {
    const target = this.preparation ?? this.activePreparationTarget;
    return target?.libraryItemId === libraryItemId && target.episodeId === episodeId;
  }

  private async requestTarget(libraryItemId: string, episodeId: string | null,
    options?: { episodeTitle?: string | null; podcastTitle?: string | null }, fromNative = false,
    keepLoadedOnFailure = false): Promise<PlaybackControlResult> {
    invalidateBookmarkRelocationUndo();
    this.clearStaleServerUnreachable();
    const state = playbackStore.getState();
    if (this.preparationMatches(libraryItemId, episodeId)) {
      if (this.activePreparationTarget) this.activePreparationTarget.explicitlyRequested = true;
      if (state.requestedPlaybackState !== "playing") this.publishPlaybackRequest("playing", { libraryItemId, episodeId }, fromNative);
      const intent = playbackStore.getState().playbackControlIntent;
      return intent ? { status: "accepted", intentId: intent.id } : this.beginPlaybackControlIntent({
        kind: "start", libraryItemId, episodeId, requestedAudibleState: "playing",
      });
    }
    if (!this.preparation && !this.activePreparationTarget &&
        state.libraryItemId === libraryItemId && state.episodeId === episodeId && state.queue.length) {
      return this.requestPlay();
    }

    // Replacing a playable cancels its preparation; opposite requests for the
    // same playable only update desire and keep this one bounded operation.
    this.cancelStreamRecovery();
    if (!fromNative) this.publishPlaybackRequest("playing", { libraryItemId, episodeId });
    const accepted = this.beginPlaybackControlIntent({ kind: "start", libraryItemId, episodeId, requestedAudibleState: "playing" });
    if (accepted.status !== "accepted") return accepted;
    state.actions.setIsPreparingPlayback(true);
    const preparation = { libraryItemId, episodeId, promise: Promise.resolve(), keepLoadedOnFailure };
    this.preparation = preparation;
    preparation.promise = Promise.resolve().then(async () => {
      if (this.preparation !== preparation) return;
      if (episodeId) await this.loadEpisode(libraryItemId, episodeId, { autoPlay: true, ...options });
      else {
        this.seedDisplayedResumePositionForLoad({ candidateIds: this.buildCandidateIds(libraryItemId),
          cachedUserServerState: this.getCachedUserServerStateSnapshot().state, libraryItemId, durationMs: 0 });
        await this.loadBook(libraryItemId, { autoPlay: true });
      }
    });
    try {
      await preparation.promise;
      return accepted;
    } finally {
      if (this.preparation === preparation) {
        this.preparation = null;
        playbackStore.getState().actions.setIsPreparingPlayback(false);
        this.finishPlaybackControlIntent(accepted.intentId);
      }
    }
  }

  /**
   * By default a failed start leaves the new book selected, so Play retries it. With
   * `keepLoadedOnFailure`, a start that fails before replacing the loaded book leaves that one, paused.
   */
  async requestStart(libraryItemId: string, options?: { keepLoadedOnFailure?: boolean }): Promise<PlaybackControlResult> {
    return this.requestTarget(libraryItemId, null, undefined, false, options?.keepLoadedOnFailure);
  }

  async requestStartEpisode(libraryItemId: string, episodeId: string,
    options?: { episodeTitle?: string | null; podcastTitle?: string | null }): Promise<PlaybackControlResult> {
    return this.requestTarget(libraryItemId, episodeId, options);
  }

  async loadEpisode(
    libraryItemId: string,
    episodeId: string,
    options?: {
      autoPlay?: boolean;
      suppressErrorState?: boolean;
      episodeTitle?: string | null;
      podcastTitle?: string | null;
    },
    internalOptions?: {
      preferDownloaded?: boolean;
      recoveryEpoch?: number;
      recoverySignal?: AbortSignal;
      preserveRequestedState?: boolean;
      forceFreshSession?: boolean;
      attemptTimeoutMs?: number;
      startPositionMs?: number;
      startPositionIntent?: "resume" | "relocate";
      forceTranscode?: boolean;
    },
  ) {
    if (internalOptions?.recoveryEpoch === undefined) this.cancelStreamRecovery();
    const actionEpoch = internalOptions?.recoveryEpoch ?? this.playbackActionEpoch;
    const attempt = this.beginPlaybackAttempt(internalOptions?.recoverySignal, internalOptions?.attemptTimeoutMs);
    const ownerId = resolveListeningOwnerKey(libraryItemId);
    const serverUrl = authStore.getState().serverUrl;
    const controlledPreparation = this.preparation?.libraryItemId === libraryItemId && this.preparation.episodeId === episodeId;
    if (!controlledPreparation && internalOptions?.recoveryEpoch === undefined && !internalOptions?.preserveRequestedState) this.publishPlaybackRequest(options?.autoPlay ? "playing" : "paused", { libraryItemId, episodeId });
    playbackStore.getState().actions.setIsPreparingPlayback(true);
    const preparationTarget = { libraryItemId, episodeId, explicitlyRequested: controlledPreparation ||
      Boolean(internalOptions?.preserveRequestedState && playbackStore.getState().playbackControlIntent) };
    this.activePreparationTarget = preparationTarget;
    invalidateBookmarkRelocationUndo();
    const preferDownloaded = internalOptions?.preferDownloaded ?? true;
    let tornDownExistingPlayback = false;
    let createdStreamSessionId: string | null = null;
    let confirmedResumePositionMs = playbackStore.getState().libraryItemId === libraryItemId ? playbackStore.getState().positionMs : 0;
    let streamMetrics: StreamStartMetrics | null = null;
    let streamFailureStage: StreamStartFailureStage = "other";
    let policyChoseHls = false;
    let hlsOpenFailed = false;
    const progressAbort = new AbortController();
    const abortProgressFetch = () => progressAbort.abort();
    if (attempt.controller.signal.aborted) abortProgressFetch();
    else attempt.controller.signal.addEventListener("abort", abortProgressFetch, { once: true });
    let attemptedDownloadedAudio = false;

    try {
      await this.awaitPlaybackStep(this.captureNativePosition("episode_load"), actionEpoch);
      const nativeResume = await this.awaitPlaybackStep(this.readNativeResume(libraryItemId, episodeId, ownerId), actionEpoch);
      const downloadedEpisode = preferDownloaded
        ? resolveDownloadedEpisodePlayback({ libraryItemId, episodeId })
        : null;
      const playbackSource = resolveEpisodePlaybackSource({
        hasPlayableLocalDownload: Boolean(downloadedEpisode),
        canStream: this.canUseServer(),
      });
      if (playbackSource === "unavailable") {
        throw new StreamedPlaybackStartFailureError(
          "Audiobookshelf is unreachable. Only downloaded Episodes can play.",
        );
      }

      attemptedDownloadedAudio = playbackSource === "local";
      const localIntent = getEpisodeProgressSyncIntent(libraryItemId, episodeId);
      const episodePendingExplicitPositionMs = resolvePendingMarkUnreadPositionMs(
        nativeResume,
        localIntent,
      );
      const episodeLocalOverridesServer = nativeResumeOverridesServer(
        nativeResume,
        episodePendingExplicitPositionMs,
      );
      // For local episodes, overlap progress fetch; for streamed episodes, wait for
      // POST /play/:episodeId first because it already includes session.currentTime.
      const episodeProgressRequest: Promise<{ currentTime: number; isFinished: boolean } | null> | null =
        playbackSource === "local" && this.canUseServer() && !episodeLocalOverridesServer
          ? meApi.getEpisodeProgress(libraryItemId, episodeId, { signal: progressAbort.signal }).then(
              (progress) => ({ currentTime: progress.currentTime, isFinished: Boolean(progress.isFinished) }),
              () => null, // Offline / missing progress — Resume Resolution falls back to local intent.
            )
          : null;
      let streamedSession: Awaited<ReturnType<typeof playbackApi.getEpisodePlayInfo>> | null = null;
      if (playbackSource === "stream") {
        const playInfoStartedAt = Date.now();
        streamMetrics = {
          startedAtMs: playInfoStartedAt,
          libraryItemId,
          episodeId,
          title: options?.episodeTitle?.trim() || null,
          playInfoMs: null,
          playInfoRetries: 0,
          reusedSession: false,
          playMethod: null,
          mimeType: null,
          startPositionMs: 0,
          nativeReadyMs: null,
          seekMs: null,
          loadMs: null,
          playingMs: null,
          nativeAutoStarted: false,
          hlsFallbackTriggered: false,
          hlsFallbackReason: null,
          hlsPlayInfoMs: null,
          logged: false,
        };
        const initialPlayDecision = internalOptions?.forceTranscode
          ? null
          : streamHlsPolicy.decideInitialPlayStrategy({
              serverUrl,
              libraryItemId,
              episodeId,
            });
        policyChoseHls = Boolean(initialPlayDecision?.preferHls);
        const requestForceTranscode = Boolean(
          internalOptions?.forceTranscode || initialPlayDecision?.preferHls,
        );
        if (initialPlayDecision?.preferHls) {
          streamMetrics.initialHlsReason = initialPlayDecision.reason;
        }
        const reusableSession = this.getReusableStreamSession({
          libraryItemId,
          episodeId,
          ownerId,
          serverUrl,
          forceFreshSession:
            internalOptions?.forceFreshSession ||
            internalOptions?.forceTranscode ||
            (requestForceTranscode && this.activeStreamSession?.session.playMethod !== PLAY_METHOD_TRANSCODE),
        });
        if (reusableSession) {
          streamedSession = reusableSession;
          streamMetrics.reusedSession = true;
          streamMetrics.playInfoMs = 0;
          streamMetrics.playMethod =
            typeof reusableSession.playMethod === "number" ? reusableSession.playMethod : null;
        } else {
          streamFailureStage = "play_info";
          streamedSession = await this.awaitPlaybackStep(
            this.openStreamSession({
              forceTranscode: requestForceTranscode,
              chosenByPolicy: Boolean(initialPlayDecision?.preferHls),
              canContinue: () =>
                actionEpoch === this.playbackActionEpoch && !attempt.controller.signal.aborted,
              onHlsFailure: () => {
                hlsOpenFailed = true;
                streamHlsPolicy.recordHlsFailure(serverUrl, libraryItemId, episodeId);
                if (streamMetrics) streamMetrics.directPlayFallbackTriggered = true;
              },
              open: (forceTranscode) =>
                playbackApi.getEpisodePlayInfo(libraryItemId, episodeId, {
                  signal: attempt.controller.signal,
                  ...(forceTranscode ? { forceTranscode: true } : {}),
                  onRetry: () => {
                    if (streamMetrics) streamMetrics.playInfoRetries += 1;
                  },
                }),
            }).then((session) => {
              createdStreamSessionId = session.id;
              if (actionEpoch !== this.playbackActionEpoch || attempt.controller.signal.aborted) {
                this.closeProvisionalSession(createdStreamSessionId);
                createdStreamSessionId = null;
              }
              return session;
            }),
            actionEpoch,
            PLAY_INFO_STAGE_TIMEOUT_MS,
          );
          streamMetrics.playInfoMs = Math.max(0, Date.now() - playInfoStartedAt);
          streamMetrics.playMethod =
            typeof streamedSession?.playMethod === "number" ? streamedSession.playMethod : null;
          streamFailureStage = "other";
        }
        if (streamedSession?.playMethod === PLAY_METHOD_TRANSCODE) {
          streamHlsPolicy.reconcileCurrentFiles(serverUrl, libraryItemId, episodeId,
            resolveSourceFileKeys(streamedSession, episodeId));
        }
      }
      if (actionEpoch !== this.playbackActionEpoch || ownerId !== resolveListeningOwnerKey(libraryItemId)) return;

      const stateBeforeTransition = playbackStore.getState();
      if (
        stateBeforeTransition.queue.length > 0 &&
        (stateBeforeTransition.libraryItemId !== libraryItemId ||
          stateBeforeTransition.episodeId !== episodeId)
      ) {
        await this.awaitPlaybackStep(this.closeActiveBookForTransition(), actionEpoch);
      }
      if (actionEpoch !== this.playbackActionEpoch) return;
      tornDownExistingPlayback = true;
      this.sessionServerUrl = serverUrl;

      playbackStore.getState().actions.setPlaybackState("loading");
      playbackStore.getState().actions.setError(null);

      // Episodes do not offer chapter list / CarPlay Up Next (ADR 0028).
      const chapterIndex: ReturnType<typeof buildChapterIndex> = [];
      let episodeTitle = options?.episodeTitle?.trim() || "Episode";
      let podcastTitle = options?.podcastTitle?.trim() || "Podcast";
      let queue: ReturnType<typeof buildPlaybackQueue>["queue"] = [];
      let durationMs = 0;
      let resolvedSessionId = LOCAL_SESSION_ID;

      if (downloadedEpisode) {
        episodeTitle =
          options?.episodeTitle?.trim() || downloadedEpisode.episodeTitle || episodeTitle;
        podcastTitle =
          options?.podcastTitle?.trim() || downloadedEpisode.podcastTitle || podcastTitle;
        durationMs = secondsToMs(downloadedEpisode.durationSeconds);
        const trackUri =
          resolveStoredEpisodeDownloadTrackUri(downloadedEpisode.track) ??
          downloadedEpisode.trackUri;
        console.log(
          "[episode-playback][local-source]",
          JSON.stringify({
            libraryItemId,
            episodeId,
            storedFilename: downloadedEpisode.track.filename,
            storedCleanFilename: downloadedEpisode.track.cleanFileName,
            storedRelativePath: downloadedEpisode.track.relativePath,
            mimeType: downloadedEpisode.mimeType ?? null,
            durationSeconds: downloadedEpisode.durationSeconds,
            ...describeLocalAudioSourceUri(trackUri),
          }),
        );
        queue = [
          {
            id: `${libraryItemId}-${episodeId}-download-0`,
            libraryItemId,
            sessionId: LOCAL_SESSION_ID,
            trackIndex: 0,
            title: episodeTitle,
            author: podcastTitle,
            artworkUri: downloadedEpisode.artworkUri ?? undefined,
            durationMs,
            startOffsetMs: 0,
            source: {
              uri: trackUri,
              mimeType: downloadedEpisode.mimeType ?? undefined,
              isLocal: true,
            },
          },
        ];
      } else if (streamedSession) {
        episodeTitle =
          options?.episodeTitle?.trim() || streamedSession.displayTitle || episodeTitle;
        podcastTitle =
          options?.podcastTitle?.trim() ||
          streamedSession.displayAuthor ||
          streamedSession.libraryItem.media.metadata.title ||
          podcastTitle;
        const builtQueue = buildPlaybackQueue(streamedSession);
        queue = builtQueue.queue;
        durationMs = builtQueue.durationMs;
        resolvedSessionId = streamedSession.id;
        this.rememberActiveStreamSession(streamedSession, {
          libraryItemId,
          episodeId,
          ownerId,
          serverUrl,
        });
      }

      const latestLocalIntent = getEpisodeProgressSyncIntent(libraryItemId, episodeId);
      const effectivePendingExplicitPositionMs = resolvePendingMarkUnreadPositionMs(
        nativeResume,
        latestLocalIntent,
      );
      const effectiveLocalOverridesServer = nativeResumeOverridesServer(
        nativeResume,
        effectivePendingExplicitPositionMs,
      );
      let serverCurrentTimeSeconds: number | null = null;
      let serverIsFinished = false;
      // As for books: a reused session's position dates from when it was opened.
      const reusedStreamSession = Boolean(streamMetrics?.reusedSession);
      const streamedEpisodeCurrentTimeSeconds =
        playbackSource === "stream" &&
        !reusedStreamSession &&
        typeof streamedSession?.currentTime === "number" &&
        Number.isFinite(streamedSession.currentTime)
          ? Math.max(0, Math.floor(streamedSession.currentTime))
          : null;
      if (effectiveLocalOverridesServer) {
        progressAbort.abort();
      } else if (streamedEpisodeCurrentTimeSeconds !== null) {
        serverCurrentTimeSeconds = streamedEpisodeCurrentTimeSeconds;
        const durationSeconds = Math.max(
          0,
          Math.floor(streamedSession?.duration ?? msToSeconds(durationMs)),
        );
        serverIsFinished =
          Boolean(latestLocalIntent?.isFinished && streamedEpisodeCurrentTimeSeconds === 0) ||
          (durationSeconds > 0 && streamedEpisodeCurrentTimeSeconds >= durationSeconds - 3);
      } else if (
        !reusedStreamSession ||
        // Recovery needs the server only without a saved position: an episode has no other copy.
        (internalOptions?.startPositionMs === undefined &&
          (internalOptions?.recoveryEpoch === undefined || !nativeResume))
      ) {
        const pendingEpisodeProgressRequest =
          episodeProgressRequest ??
          (this.canUseServer()
            ? meApi
                .getEpisodeProgress(libraryItemId, episodeId, { signal: progressAbort.signal })
                .then(
                  (progress) => ({
                    currentTime: progress.currentTime,
                    isFinished: Boolean(progress.isFinished),
                  }),
                  () => null,
                )
            : null);
        if (pendingEpisodeProgressRequest) {
          // Episodes have no persisted server-progress cache to fall back on, so this
          // cap is longer than a book's; it used to be the full request timeout.
          const serverProgress = await this.awaitPlaybackStep(
            raceWithTimeout(pendingEpisodeProgressRequest, EPISODE_PROGRESS_FETCH_TIMEOUT_MS),
            actionEpoch,
          );
          if (serverProgress) {
            serverCurrentTimeSeconds = serverProgress.currentTime;
            serverIsFinished = serverProgress.isFinished;
          } else {
            progressAbort.abort();
          }
        }
      }

      if (actionEpoch !== this.playbackActionEpoch || ownerId !== resolveListeningOwnerKey(libraryItemId)) return;
      const resumeSeconds = resolveEpisodeResumePositionSeconds({
        localIntent: latestLocalIntent,
        serverCurrentTimeSeconds,
        serverIsFinished,
      });
      const resumePositionMs = internalOptions?.startPositionMs ?? (nativeResume ? resolveNativeResumePosition({
        fallbackPositionMs: secondsToMs(resumeSeconds), nativeResume,
        pendingExplicitPositionMs: effectivePendingExplicitPositionMs,
      }) : secondsToMs(resumeSeconds));
      confirmedResumePositionMs = resumePositionMs;
      const resumePositionIntent = internalOptions?.startPositionIntent ? internalOptions.startPositionIntent : nativeResume && resumePositionMs !== nativeResume.positionMs ? "relocate" as const : "resume" as const;
      const startsAtSyncedPosition =
        internalOptions?.startPositionMs === undefined && !effectiveLocalOverridesServer;
      const storedBookRate = this.resolveStoredBookRate(this.buildCandidateIds(libraryItemId));

      displayedListeningPositionStore.getState().actions.setResumeResolution({
        libraryItemId,
        positionMs: resumePositionMs,
        durationMs,
        hasLocalEvidence: effectiveLocalOverridesServer,
      });

      this.listeningTime.reset();
      this.lastSyncAttemptAt = 0;
      this.lastSyncAt = 0;
      this.lastTrackedPositionMs = 0;

      const fetchStreamStartSession = async (
        request?: { forceTranscode?: boolean; parallelSession?: boolean },
      ): Promise<StreamStartSession> => {
        const session = await playbackApi.getEpisodePlayInfo(libraryItemId, episodeId, {
          signal: attempt.controller.signal,
          ...request,
          onRetry: () => {
            if (streamMetrics) streamMetrics.playInfoRetries += 1;
          },
        });
        const built = buildPlaybackQueue(session);
        return {
          session,
          sessionId: session.id,
          queue: built.queue,
          durationMs: built.durationMs,
          chapterIndex: [],
          playMethod: typeof session.playMethod === "number" ? session.playMethod : null,
        };
      };
      const directPlayDecision = streamHlsPolicy.decideInitialPlayStrategy({
        serverUrl,
        libraryItemId: libraryItemId,
        episodeId: episodeId,
      });
      const streamsDirectly =
        playbackSource === "stream" && isDirectPlayEligibleForHlsFallback(streamedSession, queue);
      // HLS that just failed to open is no fallback: give DirectPlay the whole budget.
      const hlsFallback =
        streamsDirectly && !hlsOpenFailed
          ? {
              initialTimeoutMs: directPlayDecision.preferHls
                ? DIRECT_PLAY_HLS_FALLBACK_TIMEOUT_MS
                : directPlayDecision.directPlayTimeoutMs,
              fetchTranscodedSession: (request?: { parallelSession?: boolean }) =>
                fetchStreamStartSession({ forceTranscode: true, ...request }),
            }
          : undefined;
      const fetchDirectPlaySession =
        policyChoseHls && !hlsOpenFailed && playbackSource === "stream" && !streamsDirectly
          ? () => fetchStreamStartSession()
          : undefined;

      if (playbackSource === "stream" && options?.autoPlay) {
        createdStreamSessionId = null;
        if (streamMetrics) {
          streamMetrics.title = episodeTitle;
          streamMetrics.startPositionMs = resumePositionMs;
        }
        await this.startProvisionalStreamedPlayback({
          libraryItemId,
          bookTitle: episodeTitle,
          secondaryTitle: podcastTitle,
          episodeId,
          positionIntent: resumePositionIntent,
          startsAtSyncedPosition,
          sessionId: resolvedSessionId,
          queue,
          durationMs,
          chapterIndex,
          resumePositionMs,
          rate: storedBookRate,
          ownerId,
          actionEpoch,
          isRecovery: internalOptions?.recoveryEpoch !== undefined,
          streamMetrics: streamMetrics ?? undefined,
          hlsFallback,
          fetchDirectPlaySession,
        });
        return;
      }

      playbackStore.getState().actions.setSession({
        libraryItemId,
        bookTitle: episodeTitle,
        secondaryTitle: podcastTitle,
        episodeId,
        sessionId: resolvedSessionId,
        queue,
        durationMs,
        chapterIndex,
      });
      playbackStore.getState().actions.setRate(storedBookRate);
      this.sessionServerUrl = serverUrl;
      this.applyNativeIdentity({}, ownerId);

      const targetTrack = findTrackForPosition(queue, resumePositionMs) ?? queue[0];
      const targetIndex = queue.indexOf(targetTrack);
      const trackPositionMs = Math.max(0, resumePositionMs - targetTrack.startOffsetMs);
      const pausedPrepareStartedAt = Date.now();
      // Replace the session this load started with. False when a newer request took over.
      const loadReplacementSession = async (
        fetchSession: () => Promise<StreamStartSession>,
      ): Promise<boolean> => {
        await withPlaybackStartTimeout(this.engine.unload(), 2_000).catch(() => undefined);
        this.clearActiveStreamSession(resolvedSessionId);
        this.closeProvisionalSession(resolvedSessionId);
        createdStreamSessionId = null;
        const playInfoStartedAt = Date.now();
        const replacement = await this.awaitPlaybackStep(
          fetchSession(),
          actionEpoch,
          PLAY_INFO_STAGE_TIMEOUT_MS,
        );
        if (actionEpoch !== this.playbackActionEpoch || attempt.controller.signal.aborted) {
          this.closeProvisionalSession(replacement.sessionId);
          return false;
        }
        createdStreamSessionId = replacement.sessionId;
        resolvedSessionId = replacement.sessionId;
        queue = replacement.queue;
        durationMs = replacement.durationMs;
        if (streamMetrics) {
          if (streamMetrics.hlsFallbackTriggered) {
            streamMetrics.hlsPlayInfoMs = Math.max(0, Date.now() - playInfoStartedAt);
          }
          streamMetrics.playMethod = replacement.playMethod;
        }
        this.rememberActiveStreamSession(replacement.session, {
          libraryItemId,
          episodeId,
          ownerId,
          serverUrl,
        });
        playbackStore.getState().actions.setSession({
          libraryItemId,
          bookTitle: episodeTitle,
          secondaryTitle: podcastTitle,
          episodeId,
          sessionId: resolvedSessionId,
          queue,
          durationMs,
          chapterIndex,
        });
        const nextTrack = findTrackForPosition(queue, resumePositionMs) ?? queue[0];
        const remainingPrepareMs = Math.max(
          15_000,
          NATIVE_PREPARE_MAX_TIMEOUT_MS - (Date.now() - pausedPrepareStartedAt),
        );
        await this.awaitPlaybackStep(
          this.loadTrack(queue.indexOf(nextTrack), {
            initialPositionMs: Math.max(0, resumePositionMs - nextTrack.startOffsetMs),
            positionIntent: resumePositionIntent,
            readyTimeoutMs: remainingPrepareMs,
          }),
          actionEpoch,
          remainingPrepareMs,
        );
        return true;
      };
      if (hlsFallback) {
        const outcome = await this.runDirectPlayWithHlsSupervision({
          track: targetTrack,
          serverUrl,
          libraryItemId,
          episodeId,
          initialTimeoutMs: hlsFallback.initialTimeoutMs,
          parentSignal: attempt.controller.signal,
          actionEpoch,
          fetchTranscodedSession: hlsFallback.fetchTranscodedSession,
          runLoad: (signal) =>
            this.awaitPlaybackStep(
              this.loadTrack(targetIndex, {
                initialPositionMs: trackPositionMs,
                positionIntent: resumePositionIntent,
                readyTimeoutMs: NATIVE_PREPARE_MAX_TIMEOUT_MS,
                signal,
              }),
              actionEpoch,
              NATIVE_PREPARE_MAX_TIMEOUT_MS,
            ).then(() => undefined),
        });
        if (outcome.mode === "fallback") {
          this.playbackTrace(
            `loadEpisode:hls-fallback ${libraryItemId}:${episodeId} reason=${outcome.reason}`,
          );
          if (streamMetrics) {
            streamMetrics.hlsFallbackTriggered = true;
            streamMetrics.hlsFallbackReason = outcome.reason;
            streamMetrics.hlsHedgeWarmed = outcome.hedgeWarmed;
            streamMetrics.directPlayAbandonedMs = outcome.elapsedMs;
          }
          if (!(await loadReplacementSession(outcome.consumeTranscodedSession))) return;
        }
      } else {
        const readyTimeoutMs = fetchDirectPlaySession ? POLICY_HLS_READY_TIMEOUT_MS : undefined;
        try {
          await this.awaitPlaybackStep(
            this.loadTrack(targetIndex, {
              initialPositionMs: trackPositionMs,
              positionIntent: resumePositionIntent,
              ...(readyTimeoutMs !== undefined ? { readyTimeoutMs } : {}),
            }),
            actionEpoch,
            readyTimeoutMs,
          );
        } catch (hlsError) {
          if (
            !fetchDirectPlaySession ||
            !canTryDirectPlayAfterHlsFailure(hlsError) ||
            actionEpoch !== this.playbackActionEpoch ||
            attempt.controller.signal.aborted ||
            !this.canUseServer()
          ) {
            throw hlsError;
          }
          this.playbackTrace(`loadEpisode:direct-fallback ${libraryItemId}:${episodeId}`);
          streamHlsPolicy.recordHlsFailure(serverUrl, libraryItemId, episodeId);
          if (streamMetrics) streamMetrics.directPlayFallbackTriggered = true;
          if (!(await loadReplacementSession(fetchDirectPlaySession))) return;
          streamHlsPolicy.recordDirectPlaySuccess({ serverUrl, libraryItemId, episodeId });
        }
      }
      if (actionEpoch !== this.playbackActionEpoch) return;
      const loadedPosition = await this.awaitPlaybackStep(this.captureNativePosition("loaded"), actionEpoch);
      if (startsAtSyncedPosition) {
        this.acknowledgeSyncedLoadPosition({ ownerId, libraryItemId, episodeId }, loadedPosition, resumePositionMs);
      }

      if (this.wantedPlayback) {
        await this.awaitPlaybackStep(this.performPlay(), actionEpoch);
        if (attemptedDownloadedAudio) {
          const postPlayState = playbackStore.getState();
          if (this.wantedPlayback && postPlayState.playbackState !== "playing" && this.canUseServer()) {
            await this.loadEpisode(libraryItemId, episodeId, options, {
              preferDownloaded: false,
              preserveRequestedState: true,
            });
            return;
          }
        }
      } else {
        playbackStore.getState().actions.setPlaybackState(options?.autoPlay ? "paused" : "ready");
      }
    } catch (error) {
      const suppressErrorState = Boolean(options?.suppressErrorState && !preparationTarget.explicitlyRequested);
      if (actionEpoch !== this.playbackActionEpoch || error instanceof PlaybackCancelledError) {
        this.closeProvisionalSession(createdStreamSessionId);
        return;
      }
      if (error instanceof PlaybackStorageFailureError) { this.closeProvisionalSession(createdStreamSessionId); throw error; }
      if (!tornDownExistingPlayback && playbackStore.getState().queue.length && !controlledPreparation) {
        this.closeProvisionalSession(createdStreamSessionId);
        if (suppressErrorState) return;
        throw error;
      }
      if (internalOptions?.recoveryEpoch !== undefined) {
        if (streamMetrics) {
          this.logStreamStartMetrics("failed", streamMetrics, {
            stage: streamFailureStage,
            reason: error instanceof Error ? error.message : String(error),
          });
        }
        await this.discardFailedRecoveryAttempt(createdStreamSessionId);
        throw error;
      }
      if (preferDownloaded && attemptedDownloadedAudio && this.canUseServer() && isStreamedPlaybackStartFailure(this.classifyPlaybackFailure(error))) {
        await this.loadEpisode(libraryItemId, episodeId, options, { preferDownloaded: false, preserveRequestedState: true });
        return;
      }
      const state = playbackStore.getState();
      if (controlledPreparation && !tornDownExistingPlayback && state.queue.length) {
        this.runPlaybackFollowUp("close-replaced-target", () => this.syncProgress("close", {
          state, closeStreamSession: state.sessionId !== LOCAL_SESSION_ID, forceDirectProgressUpdate: true,
        }));
      }
      if (state.libraryItemId === libraryItemId && !state.queue.length && state.playbackState === "error" && !createdStreamSessionId) {
        // Native ignores Play while it still wants this start, so a failed retry has to give that up too.
        this.markPlaybackFailure(error as Error);
        this.publishPlaybackRequest("paused", { libraryItemId, episodeId });
        if (suppressErrorState) { state.actions.setPlaybackState("idle"); state.actions.setError(null); return; }
        throw error;
      }
      const failure = this.markPlaybackFailure(this.classifyPlaybackFailure(error));
      if (streamMetrics) {
        this.logStreamStartMetrics("failed", streamMetrics, {
          stage: streamFailureStage,
          reason: error instanceof Error ? error.message : String(error),
        });
      }
      if (this.playbackAttempt) abortPlaybackAttempt(this.playbackAttempt.controller, failure instanceof Error ? failure : new StreamedPlaybackStartFailureError());
      await this.resetAfterStreamedPlaybackStartFailure({
        libraryItemId, episodeId, secondaryTitle: options?.podcastTitle ?? state.secondaryTitle,
        bookTitle: options?.episodeTitle ?? state.bookTitle, sessionId: createdStreamSessionId ?? "",
        currentTimeMs: confirmedResumePositionMs,
        durationMs: state.durationMs, rate: state.rate, errorMessage: failure.message,
      });
      if (suppressErrorState && !(failure instanceof PlaybackStorageFailureError)) {
        playbackStore.getState().actions.setPlaybackState("idle");
        playbackStore.getState().actions.setError(null);
        return;
      }
      throw failure;
    } finally {
      attempt.controller.signal.removeEventListener("abort", abortProgressFetch);
      this.finishPlaybackAttempt(attempt);
      if (actionEpoch === this.playbackActionEpoch) {
        this.activePreparationTarget = null;
        playbackStore.getState().actions.setIsPreparingPlayback(false);
        this.releaseAudibleIntent(this.wantedPlayback ? "playing" : "paused");
      }
    }
  }

  async requestPlay(): Promise<PlaybackControlResult> {
    invalidateBookmarkRelocationUndo();
    this.clearStaleServerUnreachable();
    if (this.temporaryPlaybackSession) {
      this.publishPlaybackRequest("playing");
      await this.resumeTemporaryPlayback();
      return { status: "already_satisfied", state: "playing" };
    }
    const state = playbackStore.getState();
    const preparingTarget = this.preparation ?? this.activePreparationTarget;
    if (preparingTarget) {
      return this.requestTarget(preparingTarget.libraryItemId, preparingTarget.episodeId);
    }
    if (state.requestedPlaybackState === "playing" &&
        (state.playbackState === "playing" || state.playbackControlIntent?.requestedAudibleState === "playing")) {
      return state.playbackControlIntent ? { status: "accepted", intentId: state.playbackControlIntent.id } : { status: "already_satisfied", state: "playing" };
    }
    if (!state.queue.length && state.libraryItemId) return this.requestTarget(state.libraryItemId, state.episodeId);
    this.publishPlaybackRequest("playing");
    const accepted = this.beginPlaybackControlIntent({ kind: "play", libraryItemId: state.libraryItemId,
      episodeId: state.episodeId, requestedAudibleState: "playing" });
    if (accepted.status !== "accepted") return accepted;
    try {
      await this.performPlay();
      return accepted;
    } finally {
      this.finishPlaybackControlIntent(accepted.intentId);
    }
  }

  async requestPause(): Promise<PlaybackControlResult> {
    const state = playbackStore.getState();
    if (state.requestedPlaybackState === "paused" && !state.isPreparingPlayback && state.playbackState === "paused") {
      return { status: "already_satisfied", state: "paused" };
    }
    if (this.activePreparationTarget) this.activePreparationTarget.explicitlyRequested = true;
    this.publishPlaybackRequest("paused");
    if (this.temporaryPlaybackSession) {
      await this.pauseTemporaryPlayback();
      return { status: "already_satisfied", state: "paused" };
    }
    if (state.isPreparingPlayback && state.playbackControlIntent) {
      const intentId = state.playbackControlIntent.id;
      await this.performPause();
      return { status: "accepted", intentId };
    }
    const preparingTarget = this.activePreparationTarget;
    const accepted = this.beginPlaybackControlIntent({ kind: preparingTarget ? "start" : "pause",
      libraryItemId: preparingTarget?.libraryItemId ?? state.libraryItemId,
      episodeId: preparingTarget ? preparingTarget.episodeId : state.episodeId, requestedAudibleState: "paused" });
    if (accepted.status !== "accepted") return accepted;
    try {
      await this.performPause();
      return accepted;
    } finally {
      if (!preparingTarget || preparingTarget !== this.activePreparationTarget) this.finishPlaybackControlIntent(accepted.intentId);
    }
  }

  async play(options?: {
    touchProgressCache?: boolean;
    updatePlaybackStore?: boolean;
    disableLocalStreamFallback?: boolean;
  }) {
    if (!options) { await this.requestPlay(); return; }
    invalidateBookmarkRelocationUndo();
    this.publishPlaybackRequest("playing");
    if (this.temporaryPlaybackSession) {
      await this.resumeTemporaryPlayback();
      return;
    }
    await this.performPlay(options);
  }

  async pause(options?: { syncProgress?: boolean; updatePlaybackStore?: boolean }) {
    if (!options) { await this.requestPause(); return; }
    this.publishPlaybackRequest("paused");
    if (this.temporaryPlaybackSession) {
      await this.pauseTemporaryPlayback();
      return;
    }
    await this.performPause(options);
  }

  async stop() {
    this.publishPlaybackRequest("paused");
    this.cancelStreamRecovery();
    this.wantedPlayback = false;
    invalidateBookmarkRelocationUndo();
    await this.closeActiveBookForTransition({ closed: true });
  }

  async prepareForDownloadedBookDeletion(
    libraryItemId: string,
  ): Promise<DownloadedBookDeletionPlaybackSnapshot | null> {
    await this.flushPendingSkipBurstBeforeExit();
    const state = playbackStore.getState();
    const isActiveLocalSession =
      state.libraryItemId === libraryItemId &&
      state.sessionId === LOCAL_SESSION_ID &&
      state.queue.some((track) => track.source.isLocal);

    if (!isActiveLocalSession) {
      return null;
    }

    const snapshot: DownloadedBookDeletionPlaybackSnapshot = {
      libraryItemId,
      wasActiveLocalSession: true,
      wasPlaying: state.playbackState === "playing",
      positionMs: state.positionMs,
    };

    if (state.playbackState === "playing") {
      this.recordListeningInterruptionForState(state);
      try {
        await this.engine.pause();
      } catch (error) {
        if (__DEV__) {
          console.warn("[player-service] download-delete:pause-before-delete-failed", {
            libraryItemId,
            error,
          });
        }
      }
      playbackStore.getState().actions.setPlaybackState("paused");
    }

    await this.syncProgress("download_deleted", {
      state: playbackStore.getState(),
      forceDirectProgressUpdate: true,
    });

    await this.unloadAndResetPlayback({
      // A deleted download streams next, so it stays in the car. An Imported Audiobook is gone.
      closed: isImportedAudiobookId(libraryItemId),
      preservePlaybackControlIntent: true,
    });
    return snapshot;
  }

  async resumeAfterDownloadedBookDeletion(snapshot: DownloadedBookDeletionPlaybackSnapshot | null) {
    if (!snapshot?.wasActiveLocalSession) return;

    try {
      await this.loadBook(snapshot.libraryItemId, { autoPlay: false }, { preferDownloaded: false, preserveRequestedState: true });
      await this.seekToImmediate(snapshot.positionMs, {
        syncProgress: false,
        allowDuringPlaybackControlIntent: true,
      });
      if (snapshot.wasPlaying) {
        await this.performPlay({ applyAutoRewind: false });
      }
    } catch (error) {
      if (__DEV__) {
        console.warn("[player-service] download-delete:stream-reload-failed", {
          libraryItemId: snapshot.libraryItemId,
          error,
        });
      }
    }
  }

  async prepareForDownloadedEpisodeDeletion(
    libraryItemId: string,
    episodeId: string,
  ): Promise<DownloadedEpisodeDeletionPlaybackSnapshot | null> {
    await this.flushPendingSkipBurstBeforeExit();
    const state = playbackStore.getState();
    const isActiveLocalSession =
      state.libraryItemId === libraryItemId &&
      state.episodeId === episodeId &&
      state.sessionId === LOCAL_SESSION_ID &&
      state.queue.some((track) => track.source.isLocal);
    if (!isActiveLocalSession) return null;

    const snapshot: DownloadedEpisodeDeletionPlaybackSnapshot = {
      libraryItemId,
      episodeId,
      wasActiveLocalSession: true,
      wasPlaying: state.playbackState === "playing",
      positionMs: state.positionMs,
      episodeTitle: state.bookTitle,
      podcastTitle: state.secondaryTitle,
    };

    if (state.playbackState === "playing") {
      this.recordListeningInterruptionForState(state);
      try {
        await this.engine.pause();
      } catch (error) {
        if (__DEV__) {
          console.warn("[player-service] episode-download-delete:pause-before-delete-failed", {
            libraryItemId,
            episodeId,
            error,
          });
        }
      }
      playbackStore.getState().actions.setPlaybackState("paused");
    }

    await this.syncProgress("download_deleted", {
      state: playbackStore.getState(),
      forceDirectProgressUpdate: true,
    });
    await this.unloadAndResetPlayback({ preservePlaybackControlIntent: true });
    return snapshot;
  }

  async resumeAfterDownloadedEpisodeDeletion(
    snapshot: DownloadedEpisodeDeletionPlaybackSnapshot | null,
  ) {
    if (!snapshot?.wasActiveLocalSession) return;

    try {
      await this.loadEpisode(
        snapshot.libraryItemId,
        snapshot.episodeId,
        {
          autoPlay: false,
          episodeTitle: snapshot.episodeTitle,
          podcastTitle: snapshot.podcastTitle,
        },
        { preferDownloaded: false, preserveRequestedState: true },
      );
      await this.seekToImmediate(snapshot.positionMs, {
        syncProgress: false,
        allowDuringPlaybackControlIntent: true,
      });
      if (snapshot.wasPlaying) {
        await this.performPlay({ applyAutoRewind: false });
      }
    } catch (error) {
      if (__DEV__) {
        console.warn("[player-service] episode-download-delete:stream-reload-failed", {
          libraryItemId: snapshot.libraryItemId,
          episodeId: snapshot.episodeId,
          error,
        });
      }
    }
  }

  /**
   * Start a finished audiobook again from the beginning. Resuming a finished book would load it at
   * its end, where the engine never reaches PLAYING and Play appears to hang until the start wait
   * times out, so the Listening Position is committed back to 0 (unfinished) before starting.
   */
  async requestStartOver(libraryItemId: string): Promise<PlaybackControlResult> {
    const state = playbackStore.getState();
    const isLoaded = state.libraryItemId === libraryItemId && !state.episodeId && state.queue.length > 0;
    if (isLoaded) {
      await this.resetActiveBook({ libraryItemId });
    } else {
      const ownerId = resolveListeningOwnerKey(libraryItemId);
      const existing = await this.readNativeResume(libraryItemId, null, ownerId);
      const durationMs = Math.max(existing?.durationMs ?? 0,
        state.libraryItemId === libraryItemId ? state.durationMs : 0);
      await commitListeningStateCommand({ libraryItemId, positionMs: 0, durationMs,
        isFinished: false, reason: "mark_unread" });
      displayedListeningPositionStore.getState().actions.setResumeResolution({
        libraryItemId, positionMs: 0, durationMs });
    }
    this.updateUserServerStateCache({ libraryItemId, currentTimeSeconds: 0, durationSeconds: 0, isFinished: false });
    return this.requestStart(libraryItemId);
  }

  async resetActiveBook(payload: { libraryItemId: string; durationSeconds?: number }) {
    this.cancelStreamRecovery();
    const actionEpoch = this.playbackActionEpoch;
    this.wantedPlayback = false;
    this.cancelPendingSkipBurst();
    const state = playbackStore.getState();
    if (state.libraryItemId !== payload.libraryItemId || !state.queue.length) return;
    const ownerId = state.ownerId ?? resolveListeningOwnerKey(payload.libraryItemId);
    if (ownerId) claimListeningMutation({ ownerId, libraryItemId: payload.libraryItemId, episodeId: state.episodeId });
    await this.engine.pause();
    if (actionEpoch !== this.playbackActionEpoch) return;
    const record = ownerId && nativeListeningPosition.capability() !== "web"
      ? await nativeListeningPosition.set({ ownerId, libraryItemId: payload.libraryItemId,
          episodeId: state.episodeId, positionMs: 0,
          durationMs: Math.max(state.durationMs, secondsToMs(payload.durationSeconds ?? 0)),
          isFinished: false, reason: "mark_unread", commandId: this.createPlaybackControlIntentId("pause") })
      : null;
    if (actionEpoch !== this.playbackActionEpoch) return;
    if (record) await this.projectNativePosition(record, true);
    else state.actions.setPosition({ positionMs: 0, trackPositionMs: 0 });
    await this.engine.unload();
    if (actionEpoch !== this.playbackActionEpoch) return;
    state.actions.resetAfterFailedStart({ libraryItemId: payload.libraryItemId, ownerId,
      bookTitle: state.bookTitle, positionMs: 0, rate: state.rate, error: "" });
    playbackStore.getState().actions.setError(null);
    playbackStore.getState().actions.setPlaybackState("idle");
  }

  async finishActiveBook(payload: { libraryItemId: string; durationSeconds?: number }) {
    this.cancelStreamRecovery();
    const actionEpoch = this.playbackActionEpoch;
    this.cancelPendingSkipBurst();
    const state = playbackStore.getState();
    if (state.libraryItemId !== payload.libraryItemId || !state.queue.length) {
      throw new Error("Active playback session not found");
    }
    this.publishPlaybackRequest("paused", { libraryItemId: payload.libraryItemId, episodeId: state.episodeId });

    const finalDurationMs = Math.max(
      state.durationMs,
      secondsToMs(payload.durationSeconds ?? 0),
      resolveQueueDurationMs(state.queue),
    );
    const finalPositionMs = Math.max(0, finalDurationMs);
    const finalTrack = findTrackForPosition(state.queue, finalPositionMs);
    if (!finalTrack) {
      throw new Error("Unable to resolve final playback position");
    }

    const finalTrackIndex = state.queue.indexOf(finalTrack);
    const finalTrackPositionMs = Math.max(
      0,
      Math.min(finalPositionMs - finalTrack.startOffsetMs, finalTrack.durationMs),
    );
    const finalChapter = findChapterForPosition(state.chapterIndex, finalPositionMs);
    const finalCurrentTimeSeconds = msToSeconds(finalPositionMs);
    const ownerId = state.ownerId ?? resolveListeningOwnerKey(payload.libraryItemId);
    if (ownerId) claimListeningMutation({ ownerId, libraryItemId: payload.libraryItemId, episodeId: state.episodeId });

    try {
      await this.engine.pause();
    } catch {
      // Ignore pause failures; the session is being ended explicitly below.
    }

    if (actionEpoch !== this.playbackActionEpoch) return;
    if (ownerId && nativeListeningPosition.capability() !== "web") {
      const record = await nativeListeningPosition.set({ ownerId,
        libraryItemId: payload.libraryItemId, episodeId: state.episodeId,
        positionMs: finalPositionMs, durationMs: finalDurationMs, isFinished: true,
        reason: "mark_finished", commandId: this.createPlaybackControlIntentId("pause") });
      if (actionEpoch !== this.playbackActionEpoch) return;
      if (record) await this.projectNativePosition(record, true);
    }

    const completedState = playbackStore.getState();
    const finishedTimeListenedSeconds = this.listeningTime.snapshot().seconds;
    if (actionEpoch !== this.playbackActionEpoch) return;
    localListeningRecorder.finish({ ownerId, libraryItemId: payload.libraryItemId, episodeId: state.episodeId });
    try {
      await this.engine.unload();
    } finally {
      if (actionEpoch !== this.playbackActionEpoch) return;
      playbackStore.getState().actions.endSession({
        libraryItemId: payload.libraryItemId,
        bookTitle: state.bookTitle,
        positionMs: finalPositionMs,
        trackPositionMs: finalTrackPositionMs,
        durationMs: finalDurationMs,
        trackDurationMs: finalTrack.durationMs,
        currentTrackIndex: finalTrackIndex >= 0 ? finalTrackIndex : state.currentTrackIndex,
        currentChapterId: finalChapter?.id ?? null,
      });
      playbackStore.getState().actions.setLastSyncAt(null);
      this.listeningTime.reset();
      this.lastSyncAttemptAt = 0;
      this.lastTrackedPositionMs = finalPositionMs;
    }
    const syncResult = await syncListeningPosition({
      state: completedState,
      serverUrl: this.sessionServerUrl,
      isCurrentPlayback: () => actionEpoch === this.playbackActionEpoch,
      reason: "finish",
      currentTimeSeconds: finalCurrentTimeSeconds,
      durationSeconds: finalCurrentTimeSeconds,
      timeListenedSeconds: finishedTimeListenedSeconds,
      isFinished: true,
      title: state.bookTitle,
      sessionKind: this.resolveSessionKind(state.sessionId),
      closeStreamSession: true,
      forceDirectProgressUpdate: true,
      intentKind: "mark_finished",
      updateLocalProgress: (progress) => {
        // Episode Listening Position is durable on Touched Episode rows — never book maps.
        if (state.episodeId) return;
        this.updateUserServerStateCache(progress);
      },
      setLastSyncAt: (timestamp) => {
        this.lastSyncAt = timestamp;
        playbackStore.getState().actions.setLastSyncAt(timestamp);
      },
    });

    if (actionEpoch === this.playbackActionEpoch) {
      this.lastSyncAt = syncResult?.syncedToServer ? this.lastSyncAt : 0;
      playbackStore.getState().actions.setLastSyncAt(syncResult?.syncedToServer ? this.lastSyncAt : null);
    }
    if (state.sessionId === "local") void uploadLocalListening();
  }

  private async seekToImmediate(
    positionMs: number,
    options?: {
      confirmDisplayedPosition?: boolean;
      /** The sync never makes the caller, or a following seek, wait for the server. */
      syncProgress?: boolean;
      rollbackOptimisticPositionMs?: number;
      allowDuringPlaybackControlIntent?: boolean;
      progressSyncReason?: Extract<ProgressSyncReason, "seek" | "auto_rewind">;
      commandId?: string;
    },
  ) {
    if (!options?.allowDuringPlaybackControlIntent && this.hasBlockingPlaybackControlIntent()) {
      return;
    }
    const state = playbackStore.getState();
    if (!state.queue.length) return;
    const actionEpoch = this.playbackActionEpoch;
    const seekSerial = ++this.seekSerial;
    this.logDebug(`seekTo: ${positionMs}`);

    const maxPosition = state.durationMs > 0 ? state.durationMs : positionMs;
    const boundedPosition = Math.max(0, Math.min(positionMs, maxPosition));
    const targetTrack = findTrackForPosition(state.queue, boundedPosition);
    if (!targetTrack) return;

    const targetIndex = state.queue.indexOf(targetTrack);
    const trackPositionMs = Math.max(0, boundedPosition - targetTrack.startOffsetMs);
    const isPlaying = this.shouldContinuePlaying(state);
    const isFinished = state.durationMs > 0 && boundedPosition >= state.durationMs - secondsToMs(3);
    if (isPlaying) {
      this.nativeSeekPauseGuardUntilMs = Date.now() + NATIVE_SEEK_PAUSE_GUARD_MS;
    }

    displayedListeningPositionStore.getState().actions.startUserPositionChange({
      libraryItemId: state.libraryItemId as string,
      positionMs: boundedPosition,
      durationMs: state.durationMs,
      isFinished,
    });

    let rebuilt = false;
    try {
      const reload = async () => {
        const result = await this.loadTrack(targetIndex, {
          initialPositionMs: trackPositionMs,
          autoPlay: isPlaying,
          positionIntent: "relocate",
          positionCommandId: options?.commandId,
        });
        rebuilt = result === "recovered";
      };
      if (targetIndex !== state.currentTrackIndex || this.transportStale) {
        await reload();
      } else {
        const requestRevision = this.playbackRequestRevision;
        try {
          await this.engine.seek(trackPositionMs, { reason: options?.progressSyncReason ?? "seek" });
        } catch (error) {
          // Auto Rewind runs before Play. If the loaded audio can no longer seek (a stream
          // paused for a long time), reload it rather than failing the Play. A Pause since then
          // leaves nothing to reload for.
          if (options?.progressSyncReason !== "auto_rewind" || actionEpoch !== this.playbackActionEpoch ||
              requestRevision !== this.playbackRequestRevision ||
              error instanceof PlaybackCancelledError || error instanceof PlaybackStorageFailureError) throw error;
          this.playbackTrace("autoRewind:seek-failed → reload");
          await reload();
        }
      }
    } catch (error) {
      displayedListeningPositionStore
        .getState()
        .actions.rollbackUserPositionChange(state.libraryItemId as string, {
          optimisticPositionMs: options?.rollbackOptimisticPositionMs,
        });
      throw error;
    }

    if (actionEpoch !== this.playbackActionEpoch) return;
    // A rebuilt stream committed its own queue, file and position (HLS is a single file).
    if (!rebuilt) playbackStore.getState().actions.setPosition({
      positionMs: boundedPosition,
      trackPositionMs,
    });
    // A newer seek (e.g. continued scrubbing) supersedes this checkpoint; it
    // confirms its own displayed position and syncs progress.
    try {
      await this.captureNativePosition(options?.progressSyncReason ?? "seek", {
        targetMs: boundedPosition,
        isLatest: () => seekSerial === this.seekSerial && !this.pendingSkipBurst,
      });
    }
    catch (error) {
      if (error instanceof PlaybackCancelledError) return;
      throw error;
    }
    if (options?.confirmDisplayedPosition !== false) {
      displayedListeningPositionStore.getState().actions.confirmUserPositionChange(
        {
          libraryItemId: state.libraryItemId as string,
          positionMs: boundedPosition,
          durationMs: state.durationMs,
          isFinished,
        },
        {
          optimisticPositionMs: options?.rollbackOptimisticPositionMs,
        },
      );
    }
    const chapterAtPosition = findChapterForPosition(state.chapterIndex, boundedPosition);
    playbackStore.getState().actions.setCurrentChapter(chapterAtPosition?.id ?? null);
    this.lastTrackedPositionMs = boundedPosition;
    const syncReason = options?.progressSyncReason ?? "seek";
    if (options?.syncProgress !== false) {
      this.runPlaybackFollowUp(`${syncReason}-progress-sync`, () => this.syncProgress(syncReason));
    }
  }

  async seekTo(positionMs: number, options?: { syncProgress?: boolean }) {
    this.cancelStreamRecovery();
    invalidateBookmarkRelocationUndo();
    this.cancelPendingSkipBurst();
    if (this.skipSeekInFlight) {
      await this.skipSeekInFlight.catch(() => undefined);
    }
    const state = playbackStore.getState();
    if (state.libraryItemId) {
      deviceBooksStore.getState().actions.clearListeningInterruption(state.libraryItemId, {
        userKey: this.resolveUserKeyForLibraryItem(state.libraryItemId),
      });
    }
    await this.seekToImmediate(positionMs, options);
  }

  async skipBy(seconds: number, goBackwards: boolean = false) {
    this.cancelStreamRecovery();
    invalidateBookmarkRelocationUndo();
    if (this.temporaryPlaybackSession) {
      const temporaryPositionMs = temporaryPlaybackStore.getState().positionMs;
      const deltaMs = secondsToMs(seconds) * (goBackwards ? -1 : 1);
      await this.seekTemporaryEngineTo(temporaryPositionMs + deltaMs);
      return;
    }
    const state = playbackStore.getState();
    if (this.hasBlockingPlaybackControlIntent()) return;
    if (!state.queue.length || !state.libraryItemId) return;
    deviceBooksStore.getState().actions.clearListeningInterruption(state.libraryItemId, {
      userKey: this.resolveUserKeyForLibraryItem(state.libraryItemId),
    });
    let skipMs = secondsToMs(seconds);
    if (goBackwards) {
      skipMs = -skipMs;
    }
    const now = Date.now();
    const basePositionMs = this.getSkipBasePositionMs(state);
    const maxPosition = state.durationMs > 0 ? state.durationMs : basePositionMs + skipMs;
    const targetPositionMs = Math.max(0, Math.min(basePositionMs + skipMs, maxPosition));
    const isFinished =
      state.durationMs > 0 && targetPositionMs >= state.durationMs - secondsToMs(3);

    const existingBurst =
      this.pendingSkipBurst?.libraryItemId === state.libraryItemId ? this.pendingSkipBurst : null;
    if (this.pendingSkipBurst && !existingBurst) {
      this.cancelPendingSkipBurst();
    }

    this.pendingSkipBurst = {
      libraryItemId: state.libraryItemId,
      targetPositionMs,
      startedAt: existingBurst?.startedAt ?? now,
      lastUpdatedAt: now,
    };

    displayedListeningPositionStore.getState().actions.startUserPositionChange({
      libraryItemId: state.libraryItemId,
      positionMs: targetPositionMs,
      durationMs: state.durationMs,
      isFinished,
    });

    this.scheduleSkipBurstFlush();
  }

  async playClipPreview(payload: {
    libraryItemId: string;
    episodeId?: string | null;
    bookmarkId?: string | null;
    startTimeSeconds: number;
    endTimeSeconds: number;
  }) {
    await this.startTemporaryPlayback({
      surface: "clip-editor",
      libraryItemId: payload.libraryItemId,
      episodeId: payload.episodeId,
      bookmarkId: payload.bookmarkId,
      bookmarkTitle: null,
      kind: "clip",
      startTimeSeconds: payload.startTimeSeconds,
      endTimeSeconds: payload.endTimeSeconds,
      retainEndedState: true,
    });
  }

  async playBookmarkTemporarily(payload: {
    libraryItemId: string;
    episodeId?: string | null;
    bookmarkId: string;
    bookmarkTitle: string;
    kind: "point" | "clip";
    startTimeSeconds: number;
    endTimeSeconds?: number | null;
  }) {
    invalidateBookmarkRelocationUndo();
    await this.startTemporaryPlayback({
      surface: "bookmark-list",
      ...payload,
      retainEndedState: false,
    });
  }

  /**
   * Bookmark Sheet preview (ADR 0047): taps on the tape, Play, and Edge Auditions.
   * A "point" preview is open-ended (listen on from here, for Mark In / Mark Out);
   * a "clip" preview stops at its end. Successive previews switch in place.
   */
  async playBookmarkSheetPreview(payload: {
    libraryItemId: string;
    episodeId?: string | null;
    previewId: string;
    kind: "point" | "clip";
    startTimeSeconds: number;
    endTimeSeconds?: number | null;
  }) {
    await this.startTemporaryPlayback({
      surface: "bookmark-sheet",
      libraryItemId: payload.libraryItemId,
      episodeId: payload.episodeId,
      bookmarkId: payload.previewId,
      bookmarkTitle: null,
      kind: payload.kind,
      startTimeSeconds: payload.startTimeSeconds,
      endTimeSeconds: payload.endTimeSeconds ?? null,
      retainEndedState: true,
    });
  }

  /**
   * Opening the Bookmark Sheet pauses Active Playback so the Listening Position holds
   * still while the listener marks and previews. The visit is not a Listening
   * Interruption: `resumeAfterBookmarkSheet` decides about Auto-Rewind on close.
   */
  async pauseForBookmarkSheet(libraryItemId: string): Promise<{ wasPlaying: boolean; pausedAtMs: number }> {
    const pausedAtMs = Date.now();
    const state = playbackStore.getState();
    if (state.libraryItemId !== libraryItemId || state.episodeId || state.playbackState !== "playing") {
      return { wasPlaying: false, pausedAtMs };
    }
    await this.requestPause();
    deviceBooksStore.getState().actions.consumeListeningInterruption(libraryItemId, {
      userKey: this.resolveUserKeyForLibraryItem(libraryItemId),
    });
    return { wasPlaying: true, pausedAtMs };
  }

  /**
   * Closing the Bookmark Sheet when it paused playing audio: return to the Listening
   * Position and keep listening. Auto-Rewind applies only when the caller asks for it
   * (a long visit, see `resolveSheetResume`), measured from when the sheet paused.
   */
  async resumeAfterBookmarkSheet(payload: { applyAutoRewind: boolean; takenOverAtMs: number }) {
    await this.returnFromTemporaryPlayback();
    const state = playbackStore.getState();
    if (!state.libraryItemId || !state.queue.length) return;
    if (payload.applyAutoRewind) {
      this.recordListeningInterruptionForState(state, payload.takenOverAtMs);
    }
    // The restore guard swallows "playing" right after a preview; this play is wanted.
    this.postPreviewStatusGuard = null;
    await this.requestPlay();
  }

  private async startTemporaryPlayback(payload: {
    surface: "bookmark-list" | "clip-editor" | "bookmark-sheet";
    libraryItemId: string;
    episodeId?: string | null;
    bookmarkId?: string | null;
    bookmarkTitle?: string | null;
    kind: "point" | "clip";
    startTimeSeconds: number;
    endTimeSeconds?: number | null;
    retainEndedState: boolean;
  }) {
    this.cancelStreamRecovery();
    await this.captureNativePosition("preview_begin");
    const operationId = ++this.temporaryPlaybackOperationId;
    const startMs = secondsToMs(payload.startTimeSeconds);
    const endMs =
      payload.kind === "clip" && typeof payload.endTimeSeconds === "number"
        ? secondsToMs(payload.endTimeSeconds)
        : null;
    if (payload.kind === "clip" && (endMs === null || endMs <= startMs)) {
      throw new Error("Clip end must be after clip start");
    }

    const existingSession = this.temporaryPlaybackSession;
    // The Bookmark List and the Bookmark Sheet move between previews without hopping
    // back to the Listening Position in between; other surfaces restore first.
    const canSwitchInPlace =
      existingSession?.surface === payload.surface &&
      (payload.surface === "bookmark-list" || payload.surface === "bookmark-sheet");
    if (existingSession && !canSwitchInPlace) {
      await this.returnFromTemporaryPlaybackSession(existingSession);
      if (operationId !== this.temporaryPlaybackOperationId) return;
    }

    const stateBeforePlayback = playbackStore.getState();
    const availability = resolveTemporaryPlaybackAvailability({
      targetLibraryItemId: payload.libraryItemId,
      targetEpisodeId: payload.episodeId ?? null,
      activeLibraryItemId: stateBeforePlayback.libraryItemId,
      activeEpisodeId: stateBeforePlayback.episodeId,
      activeQueueLength: stateBeforePlayback.queue.length,
    });
    if (!availability.available) {
      throw new Error(availability.reason ?? "Unable to play bookmark");
    }

    const switchSource = canSwitchInPlace ? this.temporaryPlaybackSession : null;
    const restoreState: TemporaryPlaybackRestoreState = switchSource?.restoreState ?? {
      libraryItemId: stateBeforePlayback.libraryItemId,
      episodeId: stateBeforePlayback.episodeId,
      positionMs: stateBeforePlayback.positionMs,
      queueWasLoaded: stateBeforePlayback.queue.length > 0,
    };
    if (!switchSource && stateBeforePlayback.playbackState === "playing") {
      playbackStore.getState().actions.setPlaybackState("paused");
    }

    const temporarySession: TemporaryPlaybackSession = {
      id: operationId,
      surface: payload.surface,
      libraryItemId: payload.libraryItemId,
      episodeId: payload.episodeId ?? null,
      bookmarkId: payload.bookmarkId ?? null,
      bookmarkTitle: payload.bookmarkTitle ?? null,
      kind: payload.kind,
      startMs,
      endMs,
      restoreState,
      // An ended preview already handed the engine back to the Listening Position's track.
      currentTrackIndex:
        switchSource && !switchSource.stoppedAtEnd
          ? switchSource.currentTrackIndex
          : stateBeforePlayback.currentTrackIndex,
      stoppedAtEnd: false,
      retainEndedState: payload.retainEndedState,
      startConfirmed: false,
    };
    if (nativeListeningPosition.capability() === "native") await nativeListeningPosition.capture(false);
    this.temporaryPlaybackSession = temporarySession;
    temporaryPlaybackStore.getState().actions.startLoading({
      surface: payload.surface,
      libraryItemId: payload.libraryItemId,
      episodeId: payload.episodeId ?? null,
      bookmarkId: payload.bookmarkId ?? null,
      bookmarkTitle: payload.bookmarkTitle ?? null,
      kind: payload.kind,
      startMs,
      endMs,
      returnPositionMs: restoreState.positionMs,
    });

    this.publishPlaybackRequest("playing", { libraryItemId: payload.libraryItemId, episodeId: payload.episodeId ?? null });
    try {
      await this.seekTemporaryEngineTo(startMs, operationId);
      if (!this.isCurrentTemporaryPlaybackOperation(operationId)) return;
      this.temporaryPositionSettledId = operationId;
      await this.performPlay({
        touchProgressCache: false,
        updatePlaybackStore: false,
        disableLocalStreamFallback: true,
      });
      if (!this.isCurrentTemporaryPlaybackOperation(operationId)) return;
      temporaryPlaybackStore.getState().actions.setPlaying();
    } catch (error) {
      if (!this.isCurrentTemporaryPlaybackOperation(operationId)) return;
      const message = error instanceof Error ? error.message : "Unable to play bookmark";
      const failedSession = this.temporaryPlaybackSession;
      if (failedSession) {
        try {
          await this.restoreEngineToListeningPosition(failedSession.restoreState, {
            currentEngineTrackIndex: failedSession.currentTrackIndex,
          });
        } catch (restoreError) {
          await this.discardFailedPreviewRestore(failedSession.restoreState, restoreError);
        }
        this.restorePlaybackStoreToListeningPosition(failedSession.restoreState);
      }
      this.temporaryPlaybackSession = null;
      temporaryPlaybackStore.getState().actions.reset();
      temporaryPlaybackStore.getState().actions.setError(message);
      throw error;
    }
  }

  private async seekTemporaryEngineTo(positionMs: number, expectedOperationId?: number) {
    const temporarySession = this.temporaryPlaybackSession;
    if (!temporarySession) return;
    const operationId = expectedOperationId ?? temporarySession.id;
    if (temporarySession.id !== operationId) return;

    const state = playbackStore.getState();
    if (
      state.libraryItemId !== temporarySession.libraryItemId ||
      (state.episodeId ?? null) !== temporarySession.episodeId ||
      !state.queue.length
    ) {
      throw new Error("Temporary playback requires the media item to be loaded");
    }

    const boundedPosition = clampTemporaryPlaybackPosition({
      kind: temporarySession.kind,
      startMs: temporarySession.startMs,
      endMs: temporarySession.endMs,
      mediaDurationMs: state.durationMs,
      requestedPositionMs: positionMs,
    });
    const targetTrack = findTrackForPosition(state.queue, boundedPosition);
    if (!targetTrack) {
      throw new Error("Unable to resolve temporary playback position");
    }

    const targetIndex = state.queue.indexOf(targetTrack);
    const trackPositionMs = Math.max(0, boundedPosition - targetTrack.startOffsetMs);
    if (targetIndex !== temporarySession.currentTrackIndex) {
      this.temporaryPlaybackSession = {
        ...temporarySession,
        currentTrackIndex: targetIndex,
      };
      await this.engine.load(targetTrack, {
        initialPositionMs: trackPositionMs,
        rate: state.rate,
        pitchCorrectionQuality: settingsStore.getState().pitchCorrectionQuality,
        listeningContext: this.listeningContext(targetTrack, { captureEnabled: false }),
        positionIntent: "preview",
      });
    } else {
      await this.engine.seek(trackPositionMs);
    }

    if (!this.isCurrentTemporaryPlaybackOperation(operationId)) return;
    temporaryPlaybackStore.getState().actions.setPosition(boundedPosition);
  }

  private async restoreEngineToListeningPosition(
    restoreState: TemporaryPlaybackRestoreState,
    options?: { currentEngineTrackIndex?: number },
  ) {
    if (!restoreState.libraryItemId || !restoreState.queueWasLoaded) {
      await this.engine.pause();
      return;
    }

    const state = playbackStore.getState();
    if (
      state.libraryItemId !== restoreState.libraryItemId ||
      (state.episodeId ?? null) !== restoreState.episodeId ||
      !state.queue.length
    ) {
      await this.engine.pause();
      return;
    }

    const maxPosition = state.durationMs > 0 ? state.durationMs : restoreState.positionMs;
    const boundedPosition = Math.max(0, Math.min(restoreState.positionMs, maxPosition));
    const targetTrack = findTrackForPosition(state.queue, boundedPosition);
    if (!targetTrack) {
      await this.engine.pause();
      return;
    }

    const targetIndex = state.queue.indexOf(targetTrack);
    const trackPositionMs = Math.max(0, boundedPosition - targetTrack.startOffsetMs);
    const currentEngineTrackIndex = options?.currentEngineTrackIndex ?? state.currentTrackIndex;
    await this.engine.pause();
    if (targetIndex !== currentEngineTrackIndex) {
      await this.engine.load(targetTrack, {
        initialPositionMs: trackPositionMs,
        rate: state.rate,
        pitchCorrectionQuality: settingsStore.getState().pitchCorrectionQuality,
        listeningContext: this.listeningContext(targetTrack, { captureEnabled: false }),
        positionIntent: "preview",
      });
    } else {
      await this.engine.seek(trackPositionMs);
    }
    if (nativeListeningPosition.capability() === "native") await nativeListeningPosition.capture(true);
  }

  private async discardFailedPreviewRestore(restoreState: TemporaryPlaybackRestoreState, error: unknown) {
    const epoch = this.playbackActionEpoch;
    const state = playbackStore.getState();
    await this.engine.unload().catch(() => undefined);
    if (epoch !== this.playbackActionEpoch || state.libraryItemId !== restoreState.libraryItemId) return;
    if (!restoreState.libraryItemId) return;
    state.actions.resetAfterFailedStart({ libraryItemId: restoreState.libraryItemId,
      ownerId: state.ownerId, episodeId: restoreState.episodeId, secondaryTitle: state.secondaryTitle,
      bookTitle: state.bookTitle, positionMs: restoreState.positionMs, rate: state.rate,
      error: error instanceof Error ? error.message : "Unable to restore normal listening" });
  }

  private restorePlaybackStoreToListeningPosition(restoreState: TemporaryPlaybackRestoreState) {
    if (!restoreState.libraryItemId || !restoreState.queueWasLoaded) {
      return null;
    }

    const state = playbackStore.getState();
    if (
      state.libraryItemId !== restoreState.libraryItemId ||
      (state.episodeId ?? null) !== restoreState.episodeId ||
      !state.queue.length
    ) {
      return null;
    }

    const maxPosition = state.durationMs > 0 ? state.durationMs : restoreState.positionMs;
    const boundedPosition = Math.max(0, Math.min(restoreState.positionMs, maxPosition));
    const targetTrack = findTrackForPosition(state.queue, boundedPosition);
    if (!targetTrack) {
      return null;
    }

    const targetIndex = state.queue.indexOf(targetTrack);
    const trackPositionMs = Math.max(0, boundedPosition - targetTrack.startOffsetMs);
    if (targetIndex !== state.currentTrackIndex) {
      playbackStore.getState().actions.setCurrentTrack(targetIndex, targetTrack.durationMs);
    }
    playbackStore.getState().actions.setPosition({
      positionMs: boundedPosition,
      trackPositionMs,
    });
    const chapterAtPosition = findChapterForPosition(state.chapterIndex, boundedPosition);
    playbackStore.getState().actions.setCurrentChapter(chapterAtPosition?.id ?? null);
    playbackStore.getState().actions.setPlaybackState("paused");
    this.lastTrackedPositionMs = boundedPosition;
    return boundedPosition;
  }

  async returnFromTemporaryPlayback(options?: {
    surface?: "bookmark-list" | "clip-editor" | "bookmark-sheet";
    libraryItemId?: string;
    episodeId?: string | null;
  }) {
    const temporarySession = this.temporaryPlaybackSession;
    if (
      !temporarySession ||
      (options?.surface && temporarySession.surface !== options.surface) ||
      (options?.libraryItemId && temporarySession.libraryItemId !== options.libraryItemId) ||
      (options?.episodeId !== undefined && temporarySession.episodeId !== options.episodeId)
    ) {
      return;
    }

    ++this.temporaryPlaybackOperationId;
    await this.returnFromTemporaryPlaybackSession(temporarySession);
  }

  private async returnFromTemporaryPlaybackSession(
    temporarySession: TemporaryPlaybackSession,
  ) {
    if (this.temporaryPlaybackSession?.id !== temporarySession.id) return;

    this.temporaryPlaybackSession = { ...temporarySession, stoppedAtEnd: true };
    this.publishPlaybackRequest("paused");

    try {
      await this.restoreEngineToListeningPosition(temporarySession.restoreState, {
        currentEngineTrackIndex: temporarySession.currentTrackIndex,
      });
    } catch (error) {
      await this.discardFailedPreviewRestore(temporarySession.restoreState, error);
      throw error;
    } finally {
      const restoredPositionMs = this.restorePlaybackStoreToListeningPosition(
        temporarySession.restoreState,
      );
      if (restoredPositionMs !== null) {
        this.postPreviewStatusGuard = {
          untilMs: Date.now() + POST_PREVIEW_STATUS_GUARD_MS,
          restoredPositionMs,
        };
      }
      if (this.temporaryPlaybackSession?.id === temporarySession.id) {
        this.temporaryPlaybackSession = null;
        temporaryPlaybackStore.getState().actions.reset();
      }
    }
  }

  async restoreListeningPositionAfterPreview() {
    await this.returnFromTemporaryPlayback();
  }

  async pauseTemporaryPlayback() {
    if (!this.temporaryPlaybackSession) return;
    await this.engine.pause();
    temporaryPlaybackStore.getState().actions.setPaused();
  }

  async resumeTemporaryPlayback() {
    const temporarySession = this.temporaryPlaybackSession;
    if (!temporarySession || temporarySession.stoppedAtEnd) return;
    await this.engine.play();
    temporaryPlaybackStore.getState().actions.setPlaying();
  }

  async cancelPreviewForExplicitNavigation() {
    const temporarySession = this.temporaryPlaybackSession;
    if (!temporarySession) return;

    try {
      await this.engine.pause();
    } catch {
      // Ignore cancellation pause failures; explicit navigation is about to take over.
    } finally {
      this.temporaryPlaybackSession = null;
      temporaryPlaybackStore.getState().actions.reset();
    }
  }

  async relocateToBookmark(payload: {
    libraryItemId: string;
    episodeId?: string | null;
    positionMs: number;
    episodeTitle?: string | null;
    podcastTitle?: string | null;
  }): Promise<BookmarkRelocationUndoToken | null> {
    invalidateBookmarkRelocationUndo();
    const stateBeforeRelocation = playbackStore.getState();
    const previous = stateBeforeRelocation.libraryItemId
      ? {
          libraryItemId: stateBeforeRelocation.libraryItemId,
          episodeId: stateBeforeRelocation.episodeId,
          positionMs: stateBeforeRelocation.positionMs,
          title: stateBeforeRelocation.bookTitle,
          secondaryTitle: stateBeforeRelocation.secondaryTitle,
        }
      : null;

    await this.returnFromTemporaryPlayback();
    const targetEpisodeId = payload.episodeId ?? null;
    const current = playbackStore.getState();
    const targetIsLoaded =
      current.libraryItemId === payload.libraryItemId &&
      (current.episodeId ?? null) === targetEpisodeId &&
      current.queue.length > 0;

    if (!targetIsLoaded) {
      if (targetEpisodeId) {
        await this.loadEpisode(payload.libraryItemId, targetEpisodeId, {
          autoPlay: false,
          episodeTitle: payload.episodeTitle,
          podcastTitle: payload.podcastTitle,
        });
      } else {
        await this.loadBook(payload.libraryItemId, { autoPlay: false });
      }
    } else if (current.playbackState === "playing") {
      await this.performPause();
    } else {
      await this.engine.pause();
      playbackStore.getState().actions.setPlaybackState("paused");
    }

    const targetPositionBeforeRelocation = playbackStore.getState().positionMs;
    await this.seekTo(payload.positionMs);
    await this.engine.pause();
    playbackStore.getState().actions.setPlaybackState("paused");

    if (!previous) return null;
    return {
      id: `bookmark-relocation-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      relocated: {
        libraryItemId: payload.libraryItemId,
        episodeId: targetEpisodeId,
        previousPositionMs: targetPositionBeforeRelocation,
      },
      previous,
    };
  }

  async undoBookmarkRelocation(token: BookmarkRelocationUndoToken) {
    if (!consumeBookmarkRelocationUndo(token.id)) {
      throw new Error("This progress change can no longer be undone");
    }

    await this.returnFromTemporaryPlayback();
    const current = playbackStore.getState();
    const relocatedIsLoaded =
      current.libraryItemId === token.relocated.libraryItemId &&
      (current.episodeId ?? null) === token.relocated.episodeId &&
      current.queue.length > 0;
    if (!relocatedIsLoaded) {
      throw new Error("This progress change can no longer be undone");
    }

    await this.seekTo(token.relocated.previousPositionMs);
    await this.engine.pause();
    playbackStore.getState().actions.setPlaybackState("paused");

    const restoredTarget = playbackStore.getState();
    const previousIsLoaded =
      restoredTarget.libraryItemId === token.previous.libraryItemId &&
      (restoredTarget.episodeId ?? null) === token.previous.episodeId &&
      restoredTarget.queue.length > 0;

    if (!previousIsLoaded) {
      if (token.previous.episodeId) {
        await this.loadEpisode(token.previous.libraryItemId, token.previous.episodeId, {
          autoPlay: false,
          episodeTitle: token.previous.title,
          podcastTitle: token.previous.secondaryTitle,
        });
      } else {
        await this.loadBook(token.previous.libraryItemId, { autoPlay: false });
      }
    }

    if (!previousIsLoaded || token.previous.positionMs !== token.relocated.previousPositionMs) {
      await this.seekTo(token.previous.positionMs);
    }
    await this.engine.pause();
    playbackStore.getState().actions.setPlaybackState("paused");
  }

  async setRate(rate: number) {
    const normalizedRate = clampPlaybackRate(rate);
    this.logDebug(`setRate: ${normalizedRate}`);
    const state = playbackStore.getState();
    const previousPlaybackState = state.playbackState;
    playbackStore.getState().actions.setRate(normalizedRate);
    if (state.libraryItemId) {
      deviceBooksStore.getState().actions.setBookPlaybackRate(state.libraryItemId, normalizedRate, {
        userKey: this.resolveUserKeyForLibraryItem(state.libraryItemId),
      });
    }
    await this.engine.setRate(normalizedRate, settingsStore.getState().pitchCorrectionQuality);

    // Some native engines may resume when changing playback speed.
    // Preserve the pre-change playback state explicitly.
    if (previousPlaybackState !== "playing") {
      try {
        await this.engine.pause();
      } catch {
        // Ignore pause failures here; state is still preserved in store.
      }
      playbackStore.getState().actions.setPlaybackState(previousPlaybackState);
    }
  }

  async reconcilePlaybackRateRange() {
    const state = playbackStore.getState();
    const normalizedRate = clampPlaybackRate(state.rate ?? DEFAULT_BOOK_PLAYBACK_RATE);
    if (Math.abs(normalizedRate - state.rate) < 0.0001) {
      return;
    }
    await this.setRate(normalizedRate);
  }

  async setPitchCorrectionQuality(quality: PitchCorrectionQuality) {
    this.logDebug(`setPitchCorrectionQuality: ${quality}`);
    settingsStore.getState().actions.setPitchCorrectionQuality(quality);
    await this.engine.setRate(playbackStore.getState().rate, quality);
  }

  async nextTrack() {
    invalidateBookmarkRelocationUndo();
    this.cancelPendingSkipBurst();
    const state = playbackStore.getState();
    const nextIndex = state.currentTrackIndex + 1;
    if (nextIndex >= state.queue.length) {
      if (state.libraryItemId) {
        await this.finishActiveBook({
          libraryItemId: state.libraryItemId,
          durationSeconds: msToSeconds(state.durationMs),
        });
      } else {
        playbackStore.getState().actions.setPlaybackState("ended");
      }
      return;
    }

    const shouldAutoPlay = this.shouldContinuePlaying(state);
    await this.loadTrack(nextIndex, {
      initialPositionMs: 0,
      autoPlay: shouldAutoPlay,
    });
  }

  async previousTrack() {
    invalidateBookmarkRelocationUndo();
    this.cancelPendingSkipBurst();
    const state = playbackStore.getState();
    if (!state.queue.length) return;

    if (state.trackPositionMs > 3000) {
      await this.seekTo(state.queue[state.currentTrackIndex].startOffsetMs);
      return;
    }

    const prevIndex = Math.max(0, state.currentTrackIndex - 1);
    const shouldAutoPlay = this.shouldContinuePlaying(state);
    await this.loadTrack(prevIndex, {
      initialPositionMs: 0,
      autoPlay: shouldAutoPlay,
    });
  }

  async jumpToChapter(chapterId: number) {
    const state = playbackStore.getState();
    if (this.hasBlockingPlaybackControlIntent()) return;
    const chapter = state.chapterIndex.find((item) => item.id === chapterId);
    if (!chapter) return;
    await this.seekTo(chapter.startMs);
  }

  async nextChapter() {
    const state = playbackStore.getState();
    if (this.hasBlockingPlaybackControlIntent()) return;
    if (!state.queue.length) return;

    if (!state.chapterIndex.length) return;

    const currentChapter = this.resolveCurrentChapter(state);
    if (!currentChapter) return;

    const currentIndex = state.chapterIndex.findIndex(
      (chapter) => chapter.id === currentChapter.id,
    );
    const nextChapter = currentIndex >= 0 ? state.chapterIndex[currentIndex + 1] : null;
    if (!nextChapter) return;

    await this.seekTo(nextChapter.startMs);
  }

  async previousChapter() {
    const state = playbackStore.getState();
    if (this.hasBlockingPlaybackControlIntent()) return;
    if (!state.queue.length) return;

    if (!state.chapterIndex.length) return;

    const currentChapter = this.resolveCurrentChapter(state);
    if (!currentChapter) return;

    const currentIndex = state.chapterIndex.findIndex(
      (chapter) => chapter.id === currentChapter.id,
    );

    const shouldRestartCurrent =
      state.positionMs - currentChapter.startMs > CHAPTER_RESTART_THRESHOLD_MS;
    if (shouldRestartCurrent || currentIndex <= 0) {
      await this.seekTo(currentChapter.startMs);
      return;
    }

    const prevChapter = state.chapterIndex[currentIndex - 1];
    if (!prevChapter) return;
    await this.seekTo(prevChapter.startMs);
  }

  private async loadTrack(
    index: number,
    options?: {
      initialPositionMs?: number;
      autoPlay?: boolean;
      positionIntent?: "resume" | "relocate";
      positionCommandId?: string;
      readyTimeoutMs?: number;
      signal?: AbortSignal;
    },
  ): Promise<"loaded" | "recovered"> {
    const state = playbackStore.getState();
    const track = state.queue[index];
    if (!track) {
      throw new Error("Track not found");
    }
    this.logDebug(
      `loadTrack: index=${index} startOffset=${track.startOffsetMs} source=${
        track.source.uri ?? track.source.sourceModule ?? "unknown"
      }`,
    );
    this.playbackTrace(
      `loadTrack:engine-load index=${index} local=${String(track.source.isLocal ?? false)}`,
    );

    const actionEpoch = this.playbackActionEpoch;
    const listeningContext = this.listeningContext(track);
    // A file change during playback has no surrounding start attempt, so a remote one needs
    // the full preparation budget, cancellation, and recovery here.
    const isStandaloneStream = !track.source.isLocal && !state.isPreparingPlayback;
    const canRecover = () => Boolean(options?.autoPlay) && this.wantedPlayback;
    const canTranscode = isStandaloneStream && canRecover() &&
      this.activeStreamSession?.sessionId === state.sessionId &&
      isDirectPlayEligibleForHlsFallback(this.activeStreamSession?.session, state.queue);
    let readyTimeoutMs = options?.readyTimeoutMs ??
      (isStandaloneStream ? canTranscode ? DIRECT_PLAY_HLS_FALLBACK_TIMEOUT_MS : NATIVE_PREPARE_MAX_TIMEOUT_MS : undefined);
    const loadAttempt = isStandaloneStream ? this.beginPlaybackAttempt() : null;
    const loadSignal = options?.signal ?? this.playbackAttempt?.controller.signal;
    this.transportStale = true;
    try {
      const segmentWait = this.prepareHlsStartSegment(
        track, options?.initialPositionMs ?? 0, state.sessionId, loadSignal,
      );
      if (segmentWait) {
        const { waitedMs } = await this.awaitPlaybackStep(segmentWait, actionEpoch);
        if (readyTimeoutMs !== undefined) readyTimeoutMs = Math.max(1, readyTimeoutMs - waitedMs);
      }
      const applied = await this.awaitPlaybackStep(this.engine.load(track, {
        ...(loadSignal ? { signal: loadSignal } : {}),
        initialPositionMs: options?.initialPositionMs ?? 0,
        rate: state.rate,
        pitchCorrectionQuality: settingsStore.getState().pitchCorrectionQuality,
        autoPlay: options?.autoPlay ?? false,
        listeningContext,
        positionIntent: options?.positionIntent ?? "resume",
        ...(options?.positionCommandId ? { positionCommandId: options.positionCommandId } : {}),
        ...(readyTimeoutMs !== undefined ? { readyTimeoutMs } : {}),
      }), actionEpoch, readyTimeoutMs);
      if (loadAttempt) this.finishPlaybackAttempt(loadAttempt);
      this.transportStale = false;

      playbackStore.getState().actions.setCurrentTrack(index, track.durationMs);
      warmNextTrackTiming(state.queue, track);

      const appliedTrackPositionMs = resolveConfirmedLoadPosition(applied, options?.initialPositionMs ?? 0);
      const bookPositionMs = track.startOffsetMs + appliedTrackPositionMs;
      playbackStore.getState().actions.setPosition({
        positionMs: bookPositionMs,
        trackPositionMs: appliedTrackPositionMs,
      });
      this.applyNativeIdentity(applied ?? {}, state.ownerId ?? resolveListeningOwnerKey(track.libraryItemId));
      if (state.libraryItemId) {
        displayedListeningPositionStore.getState().actions.markPlaybackProgress({
          libraryItemId: state.libraryItemId,
          positionMs: bookPositionMs,
          durationMs: state.durationMs,
          isFinished: state.durationMs > 0 && bookPositionMs >= state.durationMs - secondsToMs(3),
        });
      }
      const chapterAtPosition = findChapterForPosition(state.chapterIndex, bookPositionMs);
      playbackStore.getState().actions.setCurrentChapter(chapterAtPosition?.id ?? null);

      this.lastTrackedPositionMs = bookPositionMs;

      if (options?.autoPlay && this.wantedPlayback) {
        await this.performPlay({
          applyAutoRewind: false,
          skipNativeStart: applied?.nativeState === "PLAYING",
          ...(isStandaloneStream
            ? { deferStreamFailure: true, startTimeoutMs: PLAYBACK_MOVEMENT_MAX_TIMEOUT_MS }
            : {}),
        });
      }
      return "loaded";
    } catch (error) {
      if (!isStandaloneStream || actionEpoch !== this.playbackActionEpoch ||
          error instanceof PlaybackCancelledError || error instanceof PlaybackStorageFailureError) throw error;
      const failure = this.markPlaybackFailure(isStreamedPlaybackStartFailure(error) ? error : new StreamedPlaybackStartFailureError());
      // Cancel the native load too, or it could start playing after this one was given up.
      if (loadAttempt) abortPlaybackAttempt(loadAttempt.controller, failure);
      this.transportStale = true;
      if (canRecover()) {
        const fallbackReason = canTranscode ? resolveHlsFallbackReason(error) : null;
        if (fallbackReason && state.libraryItemId) {
          streamHlsPolicy.recordDirectPlayFallback({
            serverUrl: this.sessionServerUrl,
            libraryItemId: state.libraryItemId,
            episodeId: state.episodeId,
            fileKey: track.source.timingKey,
            reason: fallbackReason,
          });
        }
        this.playbackTrace(`loadTrack:recover index=${index} transcode=${String(canTranscode)}`);
        const outcome = await this.recoverStream({
          startPositionMs: track.startOffsetMs + Math.max(0, options?.initialPositionMs ?? 0),
          positionIntent: options?.positionIntent ?? "resume",
          forceTranscode: fallbackReason !== null,
        });
        if (outcome === "recovered") return "recovered";
        if (outcome === "superseded") throw new PlaybackCancelledError();
        throw failure;
      }
      // Paused: leave nothing half-loaded, so the next Play fetches a fresh source.
      await this.resetRecoveredStream(state, failure.message);
      throw failure;
    } finally {
      if (loadAttempt) this.finishPlaybackAttempt(loadAttempt);
    }
  }

  /** Whether moving to another file should keep playing, including while rebuffering. */
  private shouldContinuePlaying(state: PlaybackStoreState) {
    return state.playbackState === "playing" ||
      (this.wantedPlayback && (state.playbackState === "loading" || state.playbackState === "error"));
  }

  private resolveCurrentChapter(state: PlaybackStoreState) {
    if (!state.chapterIndex.length) return null;
    // Position is the most reliable source after seek operations.
    return findChapterForPosition(state.chapterIndex, state.positionMs);
  }

  private async handleStatus(status: Omit<AudioEngineStatus, "trackId" | "state"> & {
    trackId?: string | null; state?: AudioEngineStatus["state"];
  }) {
    const statusEpoch = this.playbackActionEpoch;
    // Store the latest engine status only when debug logging is enabled.
    const debugStatus = DEBUG_PLAYBACK_EVENTS
      ? {
          ...status,
          updatedAt: Date.now(),
        }
      : null;

    const state = playbackStore.getState();
    if (!state.queue.length) return;
    const ownsStatus = () => {
      const latest = playbackStore.getState();
      return statusEpoch === this.playbackActionEpoch &&
        latest.libraryItemId === state.libraryItemId && latest.episodeId === state.episodeId &&
        latest.ownerId === state.ownerId &&
        latest.queue[latest.currentTrackIndex]?.id === state.queue[state.currentTrackIndex]?.id &&
        !isStaleListeningPositionEvent(latest, status);
    };
    if (status.ownerId && state.ownerId && status.ownerId !== state.ownerId) return;
    if (status.libraryItemId && status.libraryItemId !== state.libraryItemId) return;
    if (status.episodeId !== undefined && status.episodeId !== state.episodeId) return;
    if (isStaleListeningPositionEvent(state, status)) return;
    const handledAsTemporaryPlayback = await this.handleTemporaryPlaybackStatus(status, state);
    if (handledAsTemporaryPlayback) {
      // Every early return here looks identical from the outside: audio keeps
      // playing while `playbackStore.positionMs` stands still. Naming which
      // guard swallowed the tick is the difference between a diagnosis and a
      // guess (Read-Along's frozen-highlight bug).
      if (__DEV__) console.log(`[Status] swallowed by temporary playback engine=${status.positionMs}`);
      return;
    }
    if (!ownsStatus()) return;

    const currentTrack = state.queue[state.currentTrackIndex];
    if (!currentTrack) return;
    if (status.trackId && status.trackId !== currentTrack.id) return;

    let trackPositionMs = Math.max(0, status.positionMs);
    let positionMs = currentTrack.startOffsetMs + trackPositionMs;
    if (__DEV__) {
      console.log(
        `[Status] engine=${Math.round(status.positionMs)} track=${state.currentTrackIndex} offset=${
          currentTrack.startOffsetMs
        } book=${Math.round(positionMs)} storeWas=${Math.round(
          state.positionMs,
        )} enginePlaying=${status.isPlaying} storeState=${state.playbackState}`,
      );
    }
    const displayedPositionRecord = state.libraryItemId
      ? displayedListeningPositionStore.getState().byLibraryItemId[state.libraryItemId]
      : undefined;
    const resumeFloorMs = displayedPositionRecord?.chosenResumePositionMs;
    const newerRevision = status.positionRevision != null &&
      status.positionRevision > (state.positionRevision ?? -1);
    const invalidPosition = !Number.isFinite(positionMs) || status.initialSeekPending ||
      (!newerRevision && resumeFloorMs != null && positionMs < resumeFloorMs) ||
      (!newerRevision && positionMs < state.positionMs - 1500 && status.isPlaying !== true);
    if (invalidPosition) {
      // Invalid position evidence must not suppress a legitimate PAUSED/ERROR state.
      trackPositionMs = state.trackPositionMs;
      positionMs = state.positionMs;
    }
    if (await this.shouldIgnorePostPreviewStatus(status, positionMs)) {
      if (__DEV__) console.log(`[Status] swallowed by post-preview guard book=${positionMs}`);
      return;
    }
    // Both preview guards can await native work. Recheck ownership and sample
    // order before projecting a callback that a newer event may have overtaken.
    if (!ownsStatus()) return;
    const latestState = playbackStore.getState();
    const updates: Parameters<PlaybackStoreState["actions"]["applyStatusUpdate"]>[0] = {
      positionMs,
      trackPositionMs,
    };
    const previousPlaybackState = latestState.playbackState;

    let didTransitionToNonPlaying = false;
    const isNativeSeekPauseGuardActive = Date.now() < this.nativeSeekPauseGuardUntilMs;

    if (status.state === "ERROR") updates.playbackState = "error";
    else if (status.state === "LOADING" && !this.trackEndTransitionInFlight) updates.playbackState = "loading";

    // Keep store playbackState aligned with engine state.
    if (status.isPlaying === true && latestState.requestedPlaybackState !== "paused" && latestState.playbackState !== "playing") {
      this.nativeSeekPauseGuardUntilMs = 0;
      updates.playbackState = "playing";
      // Playback can resume from system controls/background without going through play().
      // Reconcile and reapply persisted speed on this transition.
      void this.reconcilePlaybackRate("status-transition");
    } else if (
      status.isPlaying === false &&
      (latestState.playbackState === "playing" || latestState.playbackState === "loading" || latestState.playbackState === "error") &&
      !isNativeSeekPauseGuardActive
    ) {
      updates.playbackState = "paused";
      didTransitionToNonPlaying = true;
    }

    if (status.durationMs > 0 && status.durationMs !== state.trackDurationMs) {
      updates.trackDurationMs = status.durationMs;
    }

    // Chapter mapping is based on absolute book time.
    const chapter = findChapterForPosition(state.chapterIndex, positionMs);
    if (chapter?.id !== state.currentChapterId) {
      updates.currentChapterId = chapter?.id ?? null;
    }

    if (debugStatus) {
      updates.debugStatus = debugStatus;
    }

    playbackStore.getState().actions.applyStatusUpdate(updates);
    if (status.isPlaying === true) this.releaseAudibleIntent("playing");
    else if (status.isPlaying === false) this.releaseAudibleIntent("paused");
    if (status.playbackGeneration != null) {
      playbackStore.getState().actions.setListeningIdentity({
        ownerId: status.ownerId ?? state.ownerId,
        playbackGeneration: status.playbackGeneration,
        positionRevision: status.positionRevision ?? state.positionRevision,
        positionSequence: status.positionSequence ?? state.positionSequence,
      });
    }
    if (state.libraryItemId) {
      displayedListeningPositionStore.getState().actions.markPlaybackProgress({
        libraryItemId: state.libraryItemId,
        positionMs,
        durationMs: state.durationMs,
        isFinished: state.durationMs > 0 && positionMs >= state.durationMs - secondsToMs(3),
      });
    }

    // Accumulate real listening time for sync (book advance / rate; large jumps are seeks).
    if (status.isPlaying || didTransitionToNonPlaying) {
      this.listeningTime.recordPositionAdvance(
        positionMs - this.lastTrackedPositionMs,
        latestState.rate,
      );
      this.recordDownloadedListening(latestState, positionMs);
      if (didTransitionToNonPlaying) localListeningRecorder.save();
    }

    this.lastTrackedPositionMs = positionMs;

    if (this.recoveryMonotonicDeadline !== null && status.monotonicTimeMs != null &&
        status.monotonicTimeMs >= this.recoveryMonotonicDeadline) this.recoveryAbort?.abort();

    if (status.reason === "stalled" || status.reason === "media_services_reset" || isRecoverableTransportFailure(status)) {
      this.runPlaybackFollowUp("stream-recovery", () => this.recoverStream());
    }

    let externalPauseSyncResult: {
      syncAttempted: boolean;
      dedupeSkipped: boolean;
    } | null = null;
    // An unconfirmed start is not a listening interruption: recording one would sync its
    // position and Auto Rewind the next Play in the middle of the same start.
    if (didTransitionToNonPlaying && !status.didJustFinish && previousPlaybackState === "playing" &&
        !latestState.isPreparingPlayback &&
        !this.streamRecoveryInFlight && !status.initialSeekPending &&
        status.reason !== "seek-complete" && status.reason !== "initial-seek-complete") {
      this.recordListeningInterruptionForState(state);
      externalPauseSyncResult = await this.syncPauseLikeProgress("external_pause", {
        state: playbackStore.getState(),
      });
    }

    if (updates.playbackState) {
      progressLogStore.getState().actions.appendEntry({
        eventType: "playback_state_transition",
        trigger: didTransitionToNonPlaying ? "native_non_playing_status" : "native_playing_status",
        libraryItemId: state.libraryItemId,
        title: this.resolveBookTitle(state),
        sessionKind: this.resolveSessionKind(state.sessionId),
        fromPlaybackState: previousPlaybackState,
        toPlaybackState: updates.playbackState,
        engineIsPlaying: status.isPlaying === true,
        positionSeconds: msToSeconds(positionMs),
        trackPositionSeconds: msToSeconds(trackPositionMs),
        durationSeconds: msToSeconds(state.durationMs),
        syncAttempted: Boolean(externalPauseSyncResult?.syncAttempted),
        syncReason: externalPauseSyncResult ? "external_pause" : undefined,
        dedupeSkipped: Boolean(externalPauseSyncResult?.dedupeSkipped),
        note: didTransitionToNonPlaying
          ? externalPauseSyncResult?.dedupeSkipped
            ? "External pause sync skipped because an equivalent pause sync just ran"
            : "Native engine reported playback stopped without a manual pause path"
          : "Native engine reported playback resumed outside the direct play() path",
      });
    }

    if (status.isPlaying === true && state.requestedPlaybackState !== "paused" &&
        previousPlaybackState !== "playing" && previousPlaybackState !== "loading") {
      await this.applyAutoRewindBeforePlay(playbackStore.getState());
    }

    if (status.didJustFinish) {
      await this.handleTrackEnded();
      return;
    }

    // Sync to Audiobookshelf/local storage on interval.
    if (status.isPlaying === true && Date.now() - this.lastSyncAttemptAt >= SYNC_INTERVAL_MS) {
      await this.syncProgress("interval");
    }
  }

  private async shouldIgnorePostPreviewStatus(
    status: {
      isPlaying: boolean | null;
    },
    positionMs: number,
  ) {
    const guard = this.postPreviewStatusGuard;
    if (!guard) {
      return false;
    }

    if (Date.now() > guard.untilMs) {
      this.postPreviewStatusGuard = null;
      return false;
    }

    const isRestoredPosition =
      Math.abs(positionMs - guard.restoredPositionMs) <=
      POST_PREVIEW_RESTORED_POSITION_TOLERANCE_MS;
    if (status.isPlaying === true) {
      try {
        await this.engine.pause();
      } catch {
        // Ignore pause failures here; the store must still remain in the restored paused state.
      }
      playbackStore.getState().actions.setPlaybackState("paused");
      return true;
    }

    if (isRestoredPosition) {
      this.postPreviewStatusGuard = null;
      return false;
    }

    return true;
  }

  private async handleTemporaryPlaybackStatus(
    status: {
      positionMs: number;
      durationMs: number;
      isPlaying: boolean | null;
      didJustFinish: boolean;
    },
    state: PlaybackStoreState,
  ) {
    const temporarySession = this.temporaryPlaybackSession;
    if (!temporarySession) return false;
    if (
      state.libraryItemId !== temporarySession.libraryItemId ||
      (state.episodeId ?? null) !== temporarySession.episodeId ||
      !state.queue.length
    ) {
      return true;
    }

    if (temporarySession.stoppedAtEnd) {
      return true;
    }

    const currentTemporaryTrack = state.queue[temporarySession.currentTrackIndex];
    if (!currentTemporaryTrack) {
      return true;
    }

    const trackPositionMs = Math.max(0, status.positionMs);
    const positionMs = currentTemporaryTrack.startOffsetMs + trackPositionMs;
    if (!temporarySession.startConfirmed) {
      // Ticks from before the start seek (an in-place switch) still report where the
      // previous preview was; ignore them until the engine is inside this range.
      const inRange =
        positionMs >= temporarySession.startMs - TEMPORARY_START_TOLERANCE_MS &&
        (temporarySession.endMs === null || positionMs < temporarySession.endMs);
      if (this.temporaryPositionSettledId !== temporarySession.id || !inRange) return true;
      this.temporaryPlaybackSession = { ...temporarySession, startConfirmed: true };
    }
    const boundedPositionMs =
      temporarySession.endMs === null ? positionMs : Math.min(positionMs, temporarySession.endMs);
    temporaryPlaybackStore.getState().actions.setPosition(boundedPositionMs);

    if (temporarySession.endMs !== null && boundedPositionMs >= temporarySession.endMs) {
      await this.finishTemporaryPlaybackAtEnd(temporarySession);
      return true;
    }

    if (status.isPlaying === true) {
      temporaryPlaybackStore.getState().actions.setPlaying();
    } else if (status.isPlaying === false) {
      temporaryPlaybackStore.getState().actions.setPaused();
    }

    return true;
  }

  private async finishTemporaryPlaybackAtEnd(session: TemporaryPlaybackSession) {
    if (!session.retainEndedState) {
      await this.returnFromTemporaryPlayback({ surface: session.surface });
      return;
    }

    const endedSession = { ...session, stoppedAtEnd: true };
    this.temporaryPlaybackSession = endedSession;
    temporaryPlaybackStore.getState().actions.setEnded();
    try {
      await this.restoreEngineToListeningPosition(endedSession.restoreState, {
        currentEngineTrackIndex: endedSession.currentTrackIndex,
      });
      this.restorePlaybackStoreToListeningPosition(endedSession.restoreState);
    } catch (error) {
      await this.discardFailedPreviewRestore(endedSession.restoreState, error);
      const message = error instanceof Error ? error.message : "Unable to restore playback";
      temporaryPlaybackStore.getState().actions.setError(message);
    }
  }

  private async handleTrackEnded() {
    if (this.trackEndTransitionInFlight) return;
    this.trackEndTransitionInFlight = true;

    try {
      const temporarySession = this.temporaryPlaybackSession;
      if (temporarySession) {
        const state = playbackStore.getState();
        const nextTrackIndex = temporarySession.currentTrackIndex + 1;
        const nextTrack = state.queue[nextTrackIndex];
        if (
          !canAdvanceTemporaryPlaybackToTrack({
            nextTrackStartMs: nextTrack?.startOffsetMs ?? null,
            endMs: temporarySession.endMs,
          }) ||
          !nextTrack
        ) {
          await this.finishTemporaryPlaybackAtEnd(temporarySession);
          return;
        }

        this.temporaryPlaybackSession = {
          ...temporarySession,
          currentTrackIndex: nextTrackIndex,
        };
        await this.engine.load(nextTrack, {
          initialPositionMs: 0,
          rate: state.rate,
          pitchCorrectionQuality: settingsStore.getState().pitchCorrectionQuality,
          listeningContext: this.listeningContext(nextTrack, { captureEnabled: false }),
          positionIntent: "preview",
          autoPlay: true,
        });
        temporaryPlaybackStore.getState().actions.setPosition(nextTrack.startOffsetMs);
        await this.engine.play();
        temporaryPlaybackStore.getState().actions.setPlaying();
        return;
      }

      const state = playbackStore.getState();
      if (!state.queue.length) return;

      const nextIndex = state.currentTrackIndex + 1;
      if (nextIndex >= state.queue.length) {
        if (state.libraryItemId) {
          // Natural completion must commit finished progress and reset the
          // requested state that drives Play/Pause, just like marking finished.
          await this.finishActiveBook({ libraryItemId: state.libraryItemId });
        } else {
          this.publishPlaybackRequest("paused");
          playbackStore.getState().actions.setPlaybackState("ended");
        }
        return;
      }

      await this.loadTrack(nextIndex, { initialPositionMs: 0, autoPlay: true });
    } finally {
      this.trackEndTransitionInFlight = false;
    }
  }

  private resolveProgressForSync(payload: {
    libraryItemId: string;
    currentTimeSeconds: number;
    durationSeconds: number;
    timeListenedSeconds: number;
    isFinished: boolean;
    reason: ProgressSyncReason;
  }) {
    const cachedProgress = this.getCachedProgressForLibraryItem(payload.libraryItemId);
    const previousCurrentTimeSeconds = Math.max(0, Math.floor(cachedProgress?.currentTime ?? 0));
    const shouldPreventTransientRegression =
      playbackStore.getState().positionRevision === null &&
      payload.reason !== "seek" &&
      payload.reason !== "auto_rewind" &&
      !payload.isFinished &&
      Boolean(cachedProgress) &&
      !cachedProgress?.isFinished &&
      previousCurrentTimeSeconds >
        payload.currentTimeSeconds + PLAY_START_PROGRESS_FLOOR_TOLERANCE_SECONDS;

    return {
      currentTimeSeconds: shouldPreventTransientRegression
        ? previousCurrentTimeSeconds
        : payload.currentTimeSeconds,
      durationSeconds: Math.max(
        payload.durationSeconds,
        Math.max(0, Math.floor(cachedProgress?.duration ?? 0)),
      ),
      isFinished: shouldPreventTransientRegression
        ? Boolean(cachedProgress?.isFinished)
        : payload.isFinished,
      preventedRegression: shouldPreventTransientRegression,
    };
  }

  /** Downloaded audio has no server session, so its listening time is recorded on the device. */
  private recordDownloadedListening(state: PlaybackStoreState, positionMs: number) {
    if (state.sessionId !== "local" || !state.libraryItemId) return;
    if (isImportedAudiobookId(state.libraryItemId)) return;
    const ownerId = state.ownerId ?? resolveListeningOwnerKey(state.libraryItemId);
    if (!ownerId) return;
    localListeningRecorder.recordAdvance({
      ownerId,
      libraryItemId: state.libraryItemId,
      episodeId: state.episodeId,
      title: this.resolveBookTitle(state) ?? "",
      author: state.queue[state.currentTrackIndex]?.author ?? "",
      durationMs: state.durationMs,
      fromPositionMs: this.lastTrackedPositionMs,
      toPositionMs: positionMs,
      rate: state.rate,
    });
  }

  private async syncProgress(
    reason: ProgressSyncReason,
    options?: {
      state?: PlaybackStoreState;
      closeStreamSession?: boolean;
      forceDirectProgressUpdate?: boolean;
    },
  ) {
    const state = options?.state ?? playbackStore.getState();
    if (!state.libraryItemId || !state.sessionId) return;
    if (state.ownerId && state.ownerId !== resolveListeningOwnerKey(state.libraryItemId)) return;
    this.logDebug(`syncProgress: ${reason}`);
    this.lastSyncAttemptAt = Date.now();

    // Convert values to seconds to match Audiobookshelf API expectations.
    const currentTimeSeconds = msToSeconds(state.positionMs);
    const durationSeconds = msToSeconds(state.durationMs);
    // Only time not yet reported; ABS adds this to the session's total.
    const listeningTimeSnapshot = this.listeningTime.snapshot();
    const timeListenedSeconds = listeningTimeSnapshot.seconds;
    const isFinished =
      state.durationMs > 0 && state.positionMs >= state.durationMs - secondsToMs(3);
    const promotedProgress = this.resolveProgressForSync({
      libraryItemId: state.libraryItemId,
      currentTimeSeconds,
      durationSeconds,
      timeListenedSeconds,
      isFinished,
      reason,
    });
    recordCarPlayResumeSnapshot({
      libraryItemId: state.libraryItemId,
      currentTimeSeconds: promotedProgress.currentTimeSeconds,
      durationSeconds: promotedProgress.durationSeconds,
      isFinished: promotedProgress.isFinished,
      updatedAt: Date.now(),
    });
    // Imported Audiobook position is durable in the native Listening Position ledger and never syncs;
    // only the display snapshot for shelves and lists is updated.
    if (isImportedAudiobookId(state.libraryItemId)) {
      importedBooksStore.getState().actions.recordImportedListening(state.libraryItemId, {
        positionSeconds: promotedProgress.currentTimeSeconds,
        isFinished: promotedProgress.isFinished,
      });
      return;
    }

    if (promotedProgress.preventedRegression && __DEV__) {
      console.warn("[player-service] progress:prevented-transient-regression", {
        reason,
        libraryItemId: state.libraryItemId,
        currentTimeSeconds,
        promotedCurrentTimeSeconds: promotedProgress.currentTimeSeconds,
        timeListenedSeconds,
      });
    }

    const syncResult = await syncListeningPosition({
      state,
      serverUrl: this.sessionServerUrl,
      isCurrentPlayback: () => {
        const live = playbackStore.getState();
        return live.ownerId === state.ownerId && live.libraryItemId === state.libraryItemId &&
          live.episodeId === state.episodeId && live.playbackGeneration === state.playbackGeneration &&
          live.positionRevision === state.positionRevision;
      },
      reason,
      currentTimeSeconds: promotedProgress.currentTimeSeconds,
      durationSeconds: promotedProgress.durationSeconds,
      timeListenedSeconds,
      isFinished: promotedProgress.isFinished,
      title: this.resolveBookTitle(state),
      sessionKind: this.resolveSessionKind(state.sessionId),
      closeStreamSession: options?.closeStreamSession,
      forceDirectProgressUpdate: options?.forceDirectProgressUpdate,
      updateLocalProgress: (progress) => {
        // Episode Listening Position is durable on Touched Episode rows — never book maps.
        if (state.episodeId) return;
        this.updateUserServerStateCache(progress);
      },
      setLastSyncAt: (timestamp) => {
        this.lastSyncAt = timestamp;
        playbackStore.getState().actions.setLastSyncAt(timestamp);
      },
    });
    if (!syncResult) return;
    if (syncResult.timeListenedSettled) this.listeningTime.markDelivered(listeningTimeSnapshot);
    if (state.sessionId === "local") void uploadLocalListening();

    progressLogStore.getState().actions.appendEntry({
      eventType: "progress_sync_point",
      trigger: reason,
      libraryItemId: state.libraryItemId,
      title: this.resolveBookTitle(state),
      sessionKind: this.resolveSessionKind(state.sessionId),
      syncPath:
        syncResult.syncedToServer || (syncResult.online && syncResult.authenticated)
          ? syncResult.syncPath
          : "queue_only",
      outcome: syncResult.syncOutcome,
      currentTimeSeconds: promotedProgress.currentTimeSeconds,
      durationSeconds: promotedProgress.durationSeconds,
      timeListenedSeconds,
      isFinished: promotedProgress.isFinished,
      online: syncResult.online,
      authenticated: syncResult.authenticated,
      hadQueuedProgress: syncResult.hadQueuedProgress,
      forcedDirectProgressUpdate: Boolean(options?.forceDirectProgressUpdate),
      closedStreamSession: Boolean(
        options?.closeStreamSession && state.sessionId !== LOCAL_SESSION_ID,
      ),
      preventedRegression: promotedProgress.preventedRegression,
      errorMessage: syncResult.syncErrorMessage,
    });
  }

  private touchUserServerStateCacheForPlayStart() {
    const state = playbackStore.getState();
    if (!state.libraryItemId) return;

    const cachedProgress = this.getCachedProgressForLibraryItem(state.libraryItemId);
    const currentTimeSeconds = msToSeconds(state.positionMs);
    const durationSeconds = msToSeconds(state.durationMs);
    const isFinished =
      state.durationMs > 0 && state.positionMs >= state.durationMs - secondsToMs(3);
    const previousCurrentTimeSeconds = Math.max(0, Math.floor(cachedProgress?.currentTime ?? 0));
    const shouldPreventTransientRegression =
      state.positionRevision === null &&
      Boolean(cachedProgress) &&
      !cachedProgress?.isFinished &&
      previousCurrentTimeSeconds > currentTimeSeconds + PLAY_START_PROGRESS_FLOOR_TOLERANCE_SECONDS;
    const promotedCurrentTimeSeconds = shouldPreventTransientRegression
      ? previousCurrentTimeSeconds
      : currentTimeSeconds;
    const promotedDurationSeconds = Math.max(
      durationSeconds,
      Math.max(0, Math.floor(cachedProgress?.duration ?? 0)),
    );
    const promotedIsFinished = shouldPreventTransientRegression
      ? Boolean(cachedProgress?.isFinished)
      : isFinished;

    // Promote the currently playing title in local cache immediately; server sync still
    // happens on interval/pause/seek.
    this.updateUserServerStateCache({
      libraryItemId: state.libraryItemId,
      currentTimeSeconds: promotedCurrentTimeSeconds,
      durationSeconds: promotedDurationSeconds,
      isFinished: promotedIsFinished,
    });
  }

  private getCachedProgressForLibraryItem(libraryItemId: string) {
    const activeLibraryUserKey = authStore.getState().activeLibraryUserKey;
    if (!activeLibraryUserKey) return null;

    const cachedUserServerState = queryClient.getQueryData<UserServerState>(
      queryKeys.userServerState(activeLibraryUserKey),
    );
    const progressByLibraryItemId =
      cachedUserServerState?.progressByLibraryItemId ??
      // Compatibility for older persisted query shape.
      (
        cachedUserServerState as UserServerState & {
          progressByBookId?: UserServerState["progressByLibraryItemId"];
        }
      )?.progressByBookId ??
      {};

    const directMatch = progressByLibraryItemId[libraryItemId];
    if (directMatch) return directMatch;

    return pickNewestProgress(
      Object.values(progressByLibraryItemId).filter(
        (progress) => progress?.libraryItemId === libraryItemId,
      ),
    );
  }

  private updateUserServerStateCache(payload: Parameters<typeof updateServerProgressCache>[1]) {
    updateServerProgressCache(
      authStore.getState().activeLibraryUserKey,
      payload,
      resolveListeningOwnerKey(payload.libraryItemId),
    );
  }

  private logDebug(message: string) {
    if (!DEBUG_PLAYBACK_EVENTS) return;
    playbackStore.getState().actions.setDebugMessage(message);
    if (__DEV__) {
    }
  }

  private logSnapshot(context: string) {
    if (!DEBUG_PLAYBACK_EVENTS) return;
    const snapshot = this.engine.getDebugSnapshot();
    playbackStore.getState().actions.setDebugSnapshot(snapshot);
    if (__DEV__) {
    }
  }
}

export const playerService = new PlayerService();
