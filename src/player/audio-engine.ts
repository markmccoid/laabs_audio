import { Asset } from "expo-asset";
import * as FileSystem from "expo-file-system/legacy";
import { NativeModules } from "react-native";
import {
  AudioPro,
  AudioProContentType,
  AudioProEventType,
  AudioProState,
  type AudioProEvent,
  type AudioProTrack,
  type AudioProEventOrder,
  type ListeningContext,
  type PlaybackSnapshot,
} from "react-native-audio-pro";
import { nativeListeningPosition } from "../progress/native-listening-position";
import { DEFAULT_BOOK_COVER } from "../constants/default-book-cover";
import { settingsStore, type RemoteCommandMode } from "../store/settings-store";
import { describeLocalAudioSourceUri } from "./local-audio-source-diagnostics";
import { resolvePreciseTiming } from "./mp3-timing-probe";
import { NATIVE_PREPARE_MAX_TIMEOUT_MS } from "./playback-start-attempt";
import type {
  PitchCorrectionQuality,
  PlaybackQueueItem,
  PlaybackSource,
} from "./types";
import { clearReliableTimer, setReliableInterval, setReliableTimeout, type ReliableTimer } from "../utils/reliable-timer";

type AudioHeaders = {
  audio?: Record<string, string>;
  artwork?: Record<string, string>;
};

type NativeStartupTimingsPayload = {
  nativeReadyMs?: number;
  seekMs?: number;
  playingMs?: number;
};

type ExtendedPlaybackSnapshot = PlaybackSnapshot &
  NativeStartupTimingsPayload & {
    bufferedEndMs?: number;
    bytesTransferred?: number;
    mediaRequests?: number;
  };

type ExtendedAudioProEventOrder = AudioProEventOrder &
  NativeStartupTimingsPayload;

type AudioProRuntimeConfig = {
  contentType: AudioProContentType;
  progressIntervalMs: number;
  remoteCommandMode: RemoteCommandMode;
  showNextPrevControls: boolean;
  showSkipControls: boolean;
  disableLockScreenSeek: boolean;
  skipIntervalMs: number;
  skipForwardIntervalMs: number;
  skipBackwardIntervalMs: number;
};

type AudioProWithLiveConfiguration = typeof AudioPro & {
  updateConfiguration?: (options: AudioProRuntimeConfig) => void;
};

type NativeAudioProWithLiveConfiguration = {
  updateConfiguration?: (options: AudioProRuntimeConfig) => void;
};

// Adapter layer that keeps the rest of the app insulated from the underlying player.
export type AudioEngineEvents = {
  onEnded?: () => void;
  onRequestedPlaybackState?: (state: "playing" | "paused") => void;
  onError?: (error: Error) => void;
  onRemoteNext?: () => void;
  onRemotePrevious?: () => void;
  onStatus?: (status: AudioEngineStatus) => void;
};

export type AudioEngineStatus = AudioProEventOrder & {
  state: AudioProState;
  positionMs: number;
  durationMs: number;
  // null means loading, stopped at a natural track boundary, idle, or failed.
  // Only PAUSED is an audible pause that should update the public player state.
  isPlaying: boolean | null;
  didJustFinish: boolean;
  trackId: string | null;
};

export type AudioEngineLoadResult = {
  positionMs: number;
  loadId: string;
  playbackGeneration?: number;
  positionRevision?: number;
  positionSequence?: number;
  nativeState?: AudioProState;
  bytesTransferred?: number;
  timings?: {
    nativeReadyMs?: number;
    seekMs?: number;
    playingMs?: number;
  };
};

export type AudioEngine = {
  load: (
    track: PlaybackQueueItem,
    options?: {
      initialPositionMs?: number;
      rate?: number;
      pitchCorrectionQuality?: PitchCorrectionQuality;
      autoPlay?: boolean;
      listeningContext?: ListeningContext;
      positionIntent?: "resume" | "relocate" | "preview";
      positionCommandId?: string;
      loadId?: string;
      signal?: AbortSignal;
      playbackTargetId?: string;
      readyTimeoutMs?: number;
    },
  ) => Promise<AudioEngineLoadResult>;
  setRequestedPlaybackState: (
    state: "playing" | "paused",
    targetId?: string,
  ) => void;
  play: () => Promise<void>;
  pause: () => Promise<void>;
  seek: (
    positionMs: number,
    options?: { commandId?: string; reason?: string; timeoutMs?: number },
  ) => Promise<void>;
  getPlaybackSnapshot: () => Promise<PlaybackSnapshot | null>;
  /** True once native has passed .unknown (readyToPlay/seek/progress) for the active load. */
  hasPreparationProgress?: () => boolean;
  setRate: (
    rate: number,
    pitchCorrectionQuality?: PitchCorrectionQuality,
  ) => Promise<void>;
  getPositionMs: () => Promise<number>;
  getDurationMs: () => Promise<number>;
  waitForReady: (options?: { timeoutMs?: number }) => Promise<void>;
  waitForPlaying: (options?: {
    timeoutMs?: number;
    maxTimeoutMs?: number;
  }) => Promise<void>;
  // Debug-only snapshot of the underlying engine state.
  getDebugSnapshot: () => Record<string, unknown> | null;
  /**
   * `keepNowPlaying`: the book failed but stays selected, so leave it on Now Playing for a retry.
   * `closed`: no book follows. Without it, a book tapped in the car stays on Now Playing.
   */
  unload: (options?: { keepNowPlaying?: boolean; closed?: boolean }) => Promise<void>;
  setEvents: (events: AudioEngineEvents) => void;
};

// We standardize on 1s progress ticks to reduce CPU churn and keep UI consistent.
const UPDATE_INTERVAL_MS = 1000;
const DEFAULT_READY_TIMEOUT_MS = 15000;
const DEFAULT_PLAYING_TIMEOUT_MS = 15000;
const DEFAULT_SEEK_TIMEOUT_MS = 5000;
const REMOTE_SEEK_TIMEOUT_MS = 12000;
const NATIVE_SNAPSHOT_TIMEOUT_MS = 5000;
const SEEK_COMPLETE_TOLERANCE_MS = 1500;
// AudioPro requires a valid artwork URL/string for each track.
const DEFAULT_ARTWORK = DEFAULT_BOOK_COVER;

// AudioPro only supports http(s):// and file:// schemes.
const ensureFileScheme = (uri: string) => {
  if (!uri) return uri;
  if (
    uri.startsWith("file://") ||
    uri.startsWith("http://") ||
    uri.startsWith("https://")
  ) {
    return uri;
  }
  if (uri.startsWith("/")) {
    return `file://${uri}`;
  }
  return uri;
};


// Resolve a bundled asset module into a local file URI AudioPro can read.
const resolveAssetFileUri = async (moduleId: number) => {
  const asset = Asset.fromModule(moduleId);
  if (!asset.localUri) {
    await asset.downloadAsync();
  }
  const uri = asset.localUri ?? asset.uri;
  if (!uri) {
    throw new Error("Unable to resolve local asset URI.");
  }
  const resolved = ensureFileScheme(uri);
  if (
    !resolved.startsWith("file://") &&
    !resolved.startsWith("http://") &&
    !resolved.startsWith("https://")
  ) {
    throw new Error(`Unsupported asset URI scheme: ${resolved}`);
  }
  return resolved;
};

// Normalize any source into a playable URL for AudioPro.
const resolveSourceUri = async (source: PlaybackSource) => {
  if (typeof source.sourceModule === "number") {
    return resolveAssetFileUri(source.sourceModule);
  }
  if (source.uri) {
    return ensureFileScheme(source.uri);
  }
  throw new Error("Invalid audio source: missing uri or sourceModule.");
};

// Reject promptly even when a bridge or fetch implementation ignores abort.
// Keep the underlying rejection observed; a timeout is never committed evidence.
const awaitBounded = <T>(
  operation: Promise<T>,
  timeoutMs: number,
  label: string,
  signal?: AbortSignal,
): Promise<T> =>
  new Promise((resolve, reject) => {
    let settled = false;
    const finish = (error?: unknown, value?: T) => {
      if (settled) return;
      settled = true;
      clearReliableTimer(timeout);
      signal?.removeEventListener("abort", onAbort);
      if (error !== undefined) reject(error);
      else resolve(value as T);
    };
    const onAbort = () =>
      finish(new Error(`${label} was cancelled or superseded`));
    const deadlineAt = Date.now() + timeoutMs;
    const timeout = setReliableTimeout(
      () => finish(new Error(`Timed out waiting for ${label}`)),
      timeoutMs,
    );
    signal?.addEventListener("abort", onAbort, { once: true });
    operation.then(
      (value) => {
        if (Date.now() >= deadlineAt)
          finish(new Error(`Timed out waiting for ${label}`));
        else finish(undefined, value);
      },
      (error) => finish(error),
    );
    if (signal?.aborted) onAbort();
  });

// Artwork never gates playback start. Native fetches it asynchronously, treats a
// failure as "no artwork" (it used to abort playback, which is why JS once
// pre-validated every remote cover with a blocking GET), and drops results from a
// superseded load.
const resolveArtworkUri = async (track: PlaybackQueueItem) => {
  if (track.artworkUri) return ensureFileScheme(track.artworkUri);
  return resolveAssetFileUri(DEFAULT_ARTWORK);
};

const toStatus = (
  position: number,
  duration: number,
  state: AudioProState,
  didJustFinish = false,
  trackId: string | null = null,
  order: AudioProEventOrder = {},
): AudioEngineStatus => ({
  ...order,
  state,
  positionMs: Math.max(0, Math.round(position)),
  durationMs: Math.max(0, Math.round(duration)),
  isPlaying:
    state === AudioProState.PLAYING
      ? true
      : state === AudioProState.PAUSED
        ? false
        : null,
  didJustFinish,
  trackId,
});

const isReadyState = (state: AudioProState) =>
  state === AudioProState.PAUSED || state === AudioProState.PLAYING;

export const createAudioEngine = (): AudioEngine => {
  let events: AudioEngineEvents = {};
  let subscription: { remove: () => void } | null = null;
  let configuredKey: string | null = null;
  let hasConfigured = false;
  let currentState: AudioProState = AudioProState.IDLE;
  let currentTrack: AudioProTrack | null = null;
  let currentHeaders: AudioHeaders | undefined;
  let loadAttempt = 0;
  let activeLoadId: string | null = null;
  let currentTrackIsRemote = false;
  let preparationProgressObserved = false;
  let lastAppliedPositionMs = 0;
  let requestedSeekTargetMs: number | null = null;
  let lastOrder: AudioProEventOrder = {};
  let durableContext: ListeningContext | undefined;
  let currentPlayOptions: Parameters<typeof AudioPro.play>[1];
  type StateWaiter = {
    label: string;
    timeoutId: ReliableTimer;
    // Also enforced on every incoming event (settleStateWaiters), so an
    // expired waiter is rejected even if its timer was suspended.
    deadlineAtMs: number;
    predicate: (event?: AudioProEvent) => boolean;
    resolve: () => void;
    reject: (error: Error) => void;
  };
  let stateWaiters: StateWaiter[] = [];
  let sampleMovement: (() => void) | null = null;
  let cancelMovement: ((error: Error) => void) | null = null;
  let operationController = new AbortController();
  let movementController = new AbortController();
  let detachLoadSignal: (() => void) | null = null;
  let abandonedLoad = false;

  const readNativeSnapshot = (
    timeoutMs = NATIVE_SNAPSHOT_TIMEOUT_MS,
    signal = operationController.signal,
  ): Promise<ExtendedPlaybackSnapshot | null> =>
    awaitBounded(
      nativeListeningPosition.snapshot() as Promise<ExtendedPlaybackSnapshot | null>,
      timeoutMs,
      "native playback snapshot",
      signal,
    );

  const waitForNativeMovement = async (
    timeoutMs: number,
    maxTimeoutMs = timeoutMs,
  ) => {
    const effectiveMaxTimeoutMs = Math.max(timeoutMs, maxTimeoutMs);
    const attempt = loadAttempt;
    movementController.abort();
    movementController = new AbortController();
    const signal = movementController.signal;
    const deadlineAt = Date.now() + effectiveMaxTimeoutMs;
    const first = await readNativeSnapshot(
      Math.min(timeoutMs, NATIVE_SNAPSHOT_TIMEOUT_MS),
      signal,
    );
    if (attempt !== loadAttempt)
      throw new Error("Play confirmation was cancelled");
    if (!first) return;
    const expectedLoadId = activeLoadId;
    if (first.loadId !== expectedLoadId)
      throw new Error("Playback ownership changed before play confirmation");
    if (first.reason === "activation-failed")
      throw new Error("Audio session activation failed");
    await new Promise<void>((resolve, reject) => {
      let polling = false;
      let settled = false;
      const startedAt = Date.now();
      const firstClock = first.monotonicTimeMs ?? startedAt;
      let lastProgressClock = firstClock;
      let maxBufferedEndMs = first.bufferedEndMs ?? 0;
      let maxBytesTransferred = first.bytesTransferred ?? 0;
      let maxMediaRequests = first.mediaRequests ?? 0;
      const finish = (error?: Error) => {
        if (settled) return;
        settled = true;
        clearReliableTimer(interval);
        clearReliableTimer(timeout);
        sampleMovement = null;
        cancelMovement = null;
        if (error) reject(error);
        else resolve();
      };
      const poll = async () => {
        if (polling || settled) return;
        polling = true;
        try {
          const remaining = Math.max(1, deadlineAt - Date.now());
          const snapshot = await readNativeSnapshot(
            Math.min(remaining, NATIVE_SNAPSHOT_TIMEOUT_MS),
            signal,
          );
          if (settled) return;
          if (
            !snapshot ||
            snapshot.loadId !== expectedLoadId ||
            snapshot.playbackGeneration !== first.playbackGeneration ||
            snapshot.positionRevision !== first.positionRevision
          ) {
            finish(
              new Error("Playback ownership changed during play confirmation"),
            );
            return;
          }
          const nowClock =
            snapshot.monotonicTimeMs !== undefined &&
            first.monotonicTimeMs !== undefined
              ? snapshot.monotonicTimeMs
              : Date.now();
          const bufferedEndMs = snapshot.bufferedEndMs ?? 0;
          const bytesTransferred = snapshot.bytesTransferred ?? 0;
          const mediaRequests = snapshot.mediaRequests ?? 0;
          if (
            bufferedEndMs > maxBufferedEndMs + 50 ||
            bytesTransferred > maxBytesTransferred ||
            mediaRequests > maxMediaRequests
          ) {
            maxBufferedEndMs = Math.max(maxBufferedEndMs, bufferedEndMs);
            maxBytesTransferred = Math.max(
              maxBytesTransferred,
              bytesTransferred,
            );
            maxMediaRequests = Math.max(maxMediaRequests, mediaRequests);
            lastProgressClock = nowClock;
          }
          const totalElapsed = nowClock - firstClock;
          const idleElapsed = nowClock - lastProgressClock;
          if (
            totalElapsed >= effectiveMaxTimeoutMs ||
            idleElapsed >= timeoutMs
          ) {
            finish(new Error("Timed out waiting for native playback movement"));
          } else if (
            snapshot.state === AudioProState.ERROR ||
            snapshot.reason === "activation-failed"
          ) {
            finish(new Error("Native playback failed before movement"));
          } else if (
            snapshot.state === AudioProState.PLAYING &&
            !snapshot.initialSeekPending &&
            snapshot.position > first.position + 50
          ) {
            finish();
          }
        } catch (error) {
          finish(error instanceof Error ? error : new Error(String(error)));
        } finally {
          polling = false;
        }
      };
      const interval = setReliableInterval(() => {
        void poll();
      }, 250);
      const timeout = setReliableTimeout(
        () =>
          finish(new Error("Timed out waiting for native playback movement")),
        Math.max(1, deadlineAt - Date.now()),
      );
      sampleMovement = () => {
        void poll();
      };
      cancelMovement = finish;
      void poll();
    });
  };

  const buildAudioProConfig = (): AudioProRuntimeConfig => {
    const {
      disableLockScreenSeek,
      remoteCommandMode,
      seekBackwardSeconds,
      seekForwardSeconds,
    } = settingsStore.getState();
    const skipBackwardIntervalMs = Math.max(
      1000,
      Math.round(seekBackwardSeconds * 1000),
    );
    const skipForwardIntervalMs = Math.max(
      1000,
      Math.round(seekForwardSeconds * 1000),
    );
    return {
      // Speech keeps pitch aligned for audiobook-style speed changes.
      contentType: AudioProContentType.SPEECH,
      progressIntervalMs: UPDATE_INTERVAL_MS,
      remoteCommandMode,
      showNextPrevControls: remoteCommandMode === "next-prev",
      showSkipControls: remoteCommandMode === "skip-intervals",
      disableLockScreenSeek,
      // Compatibility for stale AudioPro JS builds that only know one skip interval.
      skipIntervalMs: skipBackwardIntervalMs,
      skipForwardIntervalMs,
      skipBackwardIntervalMs,
    };
  };

  const configure = () => {
    const config = buildAudioProConfig();
    const nextConfiguredKey = JSON.stringify(config);
    if (configuredKey === nextConfiguredKey) return;

    if (hasConfigured) {
      const liveAudioPro = AudioPro as AudioProWithLiveConfiguration;
      if (typeof liveAudioPro.updateConfiguration === "function") {
        liveAudioPro.updateConfiguration(config);
      } else {
        AudioPro.configure(config);
        const nativeAudioPro = NativeModules.AudioPro as
          | NativeAudioProWithLiveConfiguration
          | undefined;
        nativeAudioPro?.updateConfiguration?.(config);
      }
    } else {
      AudioPro.configure(config);
      hasConfigured = true;
    }
    AudioPro.setProgressInterval(UPDATE_INTERVAL_MS);
    configuredKey = nextConfiguredKey;
  };

  settingsStore.subscribe((state, previousState) => {
    if (
      state.disableLockScreenSeek !== previousState.disableLockScreenSeek ||
      state.remoteCommandMode !== previousState.remoteCommandMode ||
      state.seekBackwardSeconds !== previousState.seekBackwardSeconds ||
      state.seekForwardSeconds !== previousState.seekForwardSeconds
    ) {
      configure();
    }
  });

  const settleStateWaiters = (event?: AudioProEvent) => {
    const now = Date.now();
    const pending: StateWaiter[] = [];
    for (const waiter of stateWaiters) {
      if (waiter.predicate(event)) {
        clearReliableTimer(waiter.timeoutId);
        waiter.resolve();
      } else if (now >= waiter.deadlineAtMs) {
        // Event-driven timeout enforcement, in case the timer was suspended.
        clearReliableTimer(waiter.timeoutId);
        waiter.reject(
          new Error(
            `Timed out waiting for ${waiter.label} (state=${AudioPro.getState()})`,
          ),
        );
      } else {
        pending.push(waiter);
      }
    }
    stateWaiters = pending;
  };

  const rejectStateWaiters = (error: Error) => {
    for (const waiter of stateWaiters) {
      clearReliableTimer(waiter.timeoutId);
      waiter.reject(error);
    }
    stateWaiters = [];
  };

  const waitForState = (
    label: string,
    predicate: (event?: AudioProEvent) => boolean,
    timeoutMs: number,
    options?: { allowImmediate?: boolean },
  ) => {
    configure();
    ensureListener();
    if (options?.allowImmediate !== false && predicate(undefined)) {
      return Promise.resolve();
    }

    return new Promise<void>((resolve, reject) => {
      const timeoutId = setReliableTimeout(() => {
        stateWaiters = stateWaiters.filter(
          (waiter) => waiter.timeoutId !== timeoutId,
        );
        reject(
          new Error(
            `Timed out waiting for ${label} (state=${AudioPro.getState()})`,
          ),
        );
      }, timeoutMs);

      stateWaiters.push({
        label,
        timeoutId,
        deadlineAtMs: Date.now() + timeoutMs,
        predicate,
        resolve,
        reject,
      });
    });
  };

  // Map AudioPro events to the engine's simplified status callbacks.
  let requestedPlaybackState: "playing" | "paused" | null = null;
  let playbackRequestCommandId: string | undefined;
  let playbackTargetId: string | undefined;
  let playbackRequestRevision = -1;
  let requestSequence = 0;
  const requestInstanceId = `${Date.now()}-${Math.random()}`;
  const wantsPause = () => requestedPlaybackState === "paused";
  const acceptRequestedPlayback = (request?: AudioProEventOrder) => {
    if (
      request?.requestedPlaybackState &&
      (!playbackRequestCommandId ||
        request.playbackRequestCommandId === playbackRequestCommandId) &&
      (!playbackTargetId || request.playbackTargetId === playbackTargetId) &&
      (request.playbackRequestRevision ?? -1) > playbackRequestRevision
    ) {
      playbackRequestRevision =
        request.playbackRequestRevision ?? playbackRequestRevision;
      const changed = requestedPlaybackState !== request.requestedPlaybackState;
      requestedPlaybackState = request.requestedPlaybackState;
      // The acknowledgment of our own request is not another user command.
      if (changed) events.onRequestedPlaybackState?.(requestedPlaybackState);
    }
  };
  const handleEvent = (event: AudioProEvent) => {
    acceptRequestedPlayback(event.payload);
    if (event.type === AudioProEventType.REQUESTED_PLAYBACK_STATE_CHANGED)
      return;
    // An aborted startup can still deliver native callbacks after cancellation.
    if (abandonedLoad) return;
    const order = event.payload ?? {};
    // A source replacement can reuse a track id, so track equality alone is insufficient.
    if (activeLoadId && order.loadId && order.loadId !== activeLoadId) return;
    if (activeLoadId && durableContext && order.loadId !== activeLoadId) return;
    if (
      durableContext?.captureEnabled &&
      (order.ownerId !== durableContext.ownerId ||
        order.libraryItemId !== durableContext.libraryItemId ||
        order.episodeId !== durableContext.episodeId)
    )
      return;
    if (currentTrack && event.track && event.track.id !== currentTrack.id)
      return;
    if (
      order.playbackGeneration !== undefined &&
      lastOrder.playbackGeneration !== undefined &&
      order.playbackGeneration < lastOrder.playbackGeneration
    )
      return;
    if (
      order.playbackGeneration === lastOrder.playbackGeneration &&
      order.positionRevision !== undefined &&
      lastOrder.positionRevision !== undefined &&
      order.positionRevision < lastOrder.positionRevision
    )
      return;
    const sameRevision =
      order.positionRevision !== undefined &&
      order.positionRevision === lastOrder.positionRevision &&
      order.playbackGeneration === lastOrder.playbackGeneration;
    if (
      sameRevision &&
      order.positionSequence !== undefined &&
      lastOrder.positionSequence !== undefined &&
      order.positionSequence < lastOrder.positionSequence
    )
      return;
    // A seek without capture (clip preview, restoring after preview) keeps the
    // revision, so its backward landing must be accepted as our own command.
    const completesRequestedSeek =
      event.type === AudioProEventType.SEEK_COMPLETE &&
      requestedSeekTargetMs !== null &&
      Number.isFinite(order.position) &&
      Math.abs(order.position! - requestedSeekTargetMs) <= SEEK_COMPLETE_TOLERANCE_MS;
    if (completesRequestedSeek) requestedSeekTargetMs = null;
    const acceptsPosition =
      Number.isFinite(order.position) &&
      order.position! >= 0 &&
      order.initialSeekPending !== true &&
      (!sameRevision || completesRequestedSeek || order.position! >= lastAppliedPositionMs);
    lastOrder = { ...lastOrder, ...order };
    const extendedOrder = order as ExtendedAudioProEventOrder & {
      bufferedEndMs?: number;
      bytesTransferred?: number;
    };
    if (
      extendedOrder.nativeReadyMs !== undefined ||
      (extendedOrder.bufferedEndMs ?? 0) > 0 ||
      (extendedOrder.bytesTransferred ?? 0) > 0 ||
      event.type === AudioProEventType.SEEK_COMPLETE ||
      (event.type === AudioProEventType.STATE_CHANGED &&
        event.payload?.state !== undefined &&
        isReadyState(event.payload.state))
    ) {
      preparationProgressObserved = true;
    }
    sampleMovement?.();
    if (acceptsPosition) lastAppliedPositionMs = order.position!;
    switch (event.type) {
      case AudioProEventType.STATE_CHANGED: {
        const state = event.payload?.state ?? currentState;
        currentState = state;
        settleStateWaiters(event);
        const position = acceptsPosition
          ? order.position!
          : lastAppliedPositionMs;
        const duration =
          event.payload?.duration ?? AudioPro.getTimings().duration;
        events.onStatus?.(
          toStatus(
            position,
            duration,
            currentState,
            false,
            event.track?.id ?? null,
            order,
          ),
        );
        if (state === AudioProState.ERROR && event.payload?.error) {
          rejectStateWaiters(new Error(event.payload.error));
          events.onError?.(new Error(event.payload.error));
        }
        break;
      }
      case AudioProEventType.PROGRESS: {
        const position = acceptsPosition
          ? order.position!
          : lastAppliedPositionMs;
        const duration =
          event.payload?.duration ?? AudioPro.getTimings().duration;
        settleStateWaiters(event);
        events.onStatus?.(
          toStatus(
            position,
            duration,
            currentState,
            false,
            event.track?.id ?? null,
            order,
          ),
        );
        break;
      }
      case AudioProEventType.SEEK_COMPLETE: {
        const position = acceptsPosition
          ? order.position!
          : lastAppliedPositionMs;
        const duration =
          event.payload?.duration ?? AudioPro.getTimings().duration;
        settleStateWaiters(event);
        events.onStatus?.(
          toStatus(
            position,
            duration,
            currentState,
            false,
            event.track?.id ?? null,
            order,
          ),
        );
        break;
      }
      case AudioProEventType.TRACK_ENDED: {
        const position = acceptsPosition
          ? order.position!
          : lastAppliedPositionMs;
        const duration =
          event.payload?.duration ?? AudioPro.getTimings().duration;
        events.onStatus?.(
          toStatus(
            position,
            duration,
            currentState,
            false,
            event.track?.id ?? null,
            order,
          ),
        );
        events.onEnded?.();
        break;
      }
      case AudioProEventType.PLAYBACK_ERROR: {
        cancelMovement?.(
          new Error(event.payload?.error ?? "Native playback failed"),
        );
        // Native PLAYBACK_ERROR reports a failed command. Only a native
        // STATE_CHANGED: ERROR means the transport itself entered ERROR.
        if (event.payload?.error) {
          rejectStateWaiters(new Error(event.payload.error));
          events.onError?.(new Error(event.payload.error));
        }
        break;
      }
      case AudioProEventType.REMOTE_NEXT: {
        events.onRemoteNext?.();
        break;
      }
      case AudioProEventType.REMOTE_PREV: {
        events.onRemotePrevious?.();
        break;
      }
      default:
        break;
    }
  };

  const ensureListener = () => {
    if (subscription) return;
    subscription = AudioPro.addEventListener(handleEvent);
  };

  return {
    setRequestedPlaybackState(state, targetId) {
      requestedPlaybackState = state;
      playbackTargetId = targetId ?? playbackTargetId;
      playbackRequestCommandId = `${requestInstanceId}-${++requestSequence}`;
      ensureListener();
      AudioPro.setRequestedPlaybackState(
        state,
        playbackRequestCommandId,
        playbackTargetId,
      );
    },
    setEvents(nextEvents) {
      events = nextEvents;
      ensureListener();
    },
    async load(track, options) {
      operationController.abort();
      movementController.abort();
      detachLoadSignal?.();
      cancelMovement?.(new Error("Audio load was superseded"));
      rejectStateWaiters(new Error("Audio load was superseded"));
      // Native pause clears pending autoplay as well as audible playback.
      if (currentTrack) AudioPro.pauseRequested();
      operationController = new AbortController();
      const signal = operationController.signal;
      const attempt = ++loadAttempt;
      const onAbort = () => {
        if (attempt !== loadAttempt) return;
        ++loadAttempt;
        abandonedLoad = true;
        operationController.abort();
        movementController.abort();
        cancelMovement?.(new Error("Audio load was cancelled"));
        rejectStateWaiters(new Error("Audio load was cancelled"));
        AudioPro.pauseRequested();
      };
      options?.signal?.addEventListener("abort", onAbort, { once: true });
      detachLoadSignal = () =>
        options?.signal?.removeEventListener("abort", onAbort);
      if (options?.signal?.aborted) onAbort();
      const loadId = options?.loadId ?? `audio-load-${Date.now()}-${attempt}`;
      const assertCurrent = () => {
        if (signal.aborted)
          throw new Error("Audio load was cancelled or superseded");
        if (attempt !== loadAttempt)
          throw new Error("Audio load was superseded");
      };
      configure();
      ensureListener();

      // Resolve source + artwork into URLs AudioPro accepts.
      assertCurrent();
      // Starts now so its range request overlaps source and artwork resolution.
      const preciseTimingVerdict = resolvePreciseTiming(track.source);
      const url = await awaitBounded(
        resolveSourceUri(track.source),
        DEFAULT_READY_TIMEOUT_MS,
        "audio source",
        signal,
      );
      assertCurrent();
      const artwork = await awaitBounded(
        resolveArtworkUri(track),
        DEFAULT_READY_TIMEOUT_MS,
        "artwork resolution",
        signal,
      );
      assertCurrent();
      const audioTrack: AudioProTrack = {
        id: track.id,
        url,
        title: track.title,
        artwork,
        artist: track.author,
      };

      if (track.source.isLocal) {
        const sourceDescription = describeLocalAudioSourceUri(url);
        try {
          const fileInfo = await FileSystem.getInfoAsync(url);
          console.log(
            "[audio-engine][local-source]",
            JSON.stringify({
              trackId: track.id,
              mimeType: track.source.mimeType ?? null,
              ...sourceDescription,
              exists: fileInfo.exists,
              sizeBytes: fileInfo.exists ? fileInfo.size : null,
              isDirectory: fileInfo.exists ? fileInfo.isDirectory : null,
              modificationTime: fileInfo.exists
                ? fileInfo.modificationTime
                : null,
            }),
          );
        } catch (error) {
          console.warn(
            "[audio-engine][local-source]",
            JSON.stringify({
              trackId: track.id,
              mimeType: track.source.mimeType ?? null,
              ...sourceDescription,
              exists: null,
              inspectionError:
                error instanceof Error ? error.message : String(error),
            }),
          );
        }
      }

      assertCurrent();
      cancelMovement?.(new Error("Audio load was superseded"));
      rejectStateWaiters(new Error("Audio load was superseded"));
      abandonedLoad = false;
      activeLoadId = loadId;
      currentTrackIsRemote = !track.source.isLocal;
      preparationProgressObserved = false;
      lastOrder = {};
      lastAppliedPositionMs = 0;
      requestedSeekTargetMs = null;
      durableContext = options?.listeningContext;
      currentTrack = audioTrack;

      const headers = track.source.headers
        ? { audio: track.source.headers }
        : undefined;
      currentHeaders = headers;

      // Set the rate BEFORE play() so the new session is established at the
      // correct speed atomically. AudioPro.play() reads its playbackSpeed from
      // the module's internal store, which otherwise still holds the PREVIOUS
      // book's rate — the session (and the CarPlay Now Playing rate label it
      // seeds from MPNowPlayingInfoPropertyDefaultPlaybackRate) would briefly
      // show the wrong rate on a book switch, and CarPlay can cache that label.
      if (typeof options?.rate === "number") {
        AudioPro.setPlaybackSpeed(options.rate);
      }

      // Cancellable: a superseded load must not sit out the probe's own timeout.
      const preciseTiming = await awaitBounded(
        preciseTimingVerdict,
        DEFAULT_READY_TIMEOUT_MS,
        "timing probe",
        signal,
      );
      assertCurrent();

      currentPlayOptions = {
        autoPlay: options?.autoPlay ?? false,
        preciseTiming: preciseTiming.precise,
        startTimeMs: options?.initialPositionMs ?? 0,
        headers,
        loadId,
        listeningContext: options?.listeningContext,
        positionIntent: options?.positionIntent ?? "resume",
        positionCommandId: options?.positionCommandId,
        playbackRequestCommandId,
        playbackTargetId: options?.playbackTargetId ?? playbackTargetId,
      };
      // When a playback request command exists, native authorizes auto-start
      // inside play() only if autoPlay is true and the command is still the
      // latest Play request (ADR-0042). A Pause during preparation revokes
      // startAllowed so native settles PAUSED instead of PLAYING; either
      // ready state settles load() here so the caller sees the confirmed state.
      const expectsNativeAutoStart =
        Boolean(options?.autoPlay) && !currentPlayOptions.playbackRequestCommandId;
      const readyTimeoutMs =
        options?.readyTimeoutMs ??
        (track.source.isLocal
          ? options?.initialPositionMs
            ? DEFAULT_READY_TIMEOUT_MS + 5000
            : DEFAULT_READY_TIMEOUT_MS
          : NATIVE_PREPARE_MAX_TIMEOUT_MS);
      let settledReadyEvent: AudioProEvent | undefined;
      // Register first: native readiness can arrive synchronously on a local file.
      const ready = waitForState(
        "track and initial seek to be ready",
        (event) => {
          if (!event) return false;
          if (event.track?.id !== audioTrack.id) return false;
          if (options?.listeningContext && event.payload?.loadId !== loadId)
            return false;
          if (event.payload?.loadId && event.payload.loadId !== loadId)
            return false;
          if (event.payload?.initialSeekPending === true) return false;
          const target = options?.initialPositionMs ?? 0;
          // Compatibility for old bridges: a setup PAUSED-zero cannot prove a nonzero seek.
          if (
            event.payload?.initialSeekPending === undefined &&
            target > 0 &&
            event.type !== AudioProEventType.SEEK_COMPLETE
          )
            return false;
          const state = event.payload?.state ?? currentState;
          const matched = expectsNativeAutoStart
            ? state === AudioProState.PLAYING
            : isReadyState(state);
          if (matched) settledReadyEvent = event;
          return matched;
        },
        readyTimeoutMs,
        { allowImmediate: false },
      );
      try {
        AudioPro.play(audioTrack, currentPlayOptions);
        // play() already carries the rate configured above. Native source
        // preparation is asynchronous; a live rate command here can arrive
        // before a player exists and invalidate the pending load.
      } catch (error) {
        // Settle the registered waiter too, so a synchronous native failure
        // cannot leave a later unhandled readiness rejection.
        rejectStateWaiters(
          error instanceof Error ? error : new Error(String(error)),
        );
      }
      await ready;
      assertCurrent();
      const extractTimings = (payload?: ExtendedAudioProEventOrder) =>
        payload &&
        (payload.nativeReadyMs !== undefined ||
          payload.seekMs !== undefined ||
          payload.playingMs !== undefined)
          ? {
              nativeReadyMs: payload.nativeReadyMs,
              seekMs: payload.seekMs,
              playingMs: payload.playingMs,
            }
          : undefined;
      const readyPayload = settledReadyEvent?.payload as
        | (NonNullable<AudioProEvent["payload"]> & NativeStartupTimingsPayload)
        | undefined;
      const readyState = readyPayload?.state ?? currentState;
      const readyEventConfirmsOwnedLoad = (ctx: ListeningContext) => {
        if (!readyPayload) return false;
        if (settledReadyEvent?.track?.id !== audioTrack.id) return false;
        if (readyPayload.loadId !== loadId) return false;
        if (readyPayload.initialSeekPending === true) return false;
        if (!Number.isFinite(readyPayload.position)) return false;
        if (
          expectsNativeAutoStart
            ? readyState !== AudioProState.PLAYING
            : !isReadyState(readyState)
        ) {
          return false;
        }
        if (
          ctx.captureEnabled &&
          (readyPayload.ownerId !== ctx.ownerId ||
            readyPayload.libraryItemId !== ctx.libraryItemId ||
            readyPayload.episodeId !== ctx.episodeId)
        ) {
          return false;
        }
        return true;
      };
      if (options?.listeningContext) {
        // Collapse the post-readiness readNativeSnapshot() bridge round-trip on
        // autoPlay loads whenever the native ready event already carries full
        // confirmed ledger metadata (ADR-0041).
        if (options.autoPlay && readyEventConfirmsOwnedLoad(options.listeningContext)) {
          lastAppliedPositionMs = readyPayload!.position!;
          lastOrder = { ...lastOrder, ...readyPayload };
          currentState = readyState;
          const timings = extractTimings(readyPayload);
          return {
            positionMs: readyPayload!.position!,
            loadId,
            playbackGeneration: readyPayload?.playbackGeneration,
            positionRevision: readyPayload?.positionRevision,
            positionSequence: readyPayload?.positionSequence,
            nativeState: readyState,
            ...(timings ? { timings } : {}),
          };
        }
        const snapshot = await readNativeSnapshot(
          NATIVE_SNAPSHOT_TIMEOUT_MS,
          signal,
        );
        assertCurrent();
        if (snapshot) {
          if (
            snapshot.loadId !== loadId ||
            snapshot.initialSeekPending ||
            snapshot.trackId !== audioTrack.id ||
            (expectsNativeAutoStart
              ? snapshot.state !== AudioProState.PLAYING
              : !isReadyState(snapshot.state)) ||
            (options.listeningContext.captureEnabled &&
              (snapshot.ownerId !== options.listeningContext.ownerId ||
                snapshot.libraryItemId !==
                  options.listeningContext.libraryItemId ||
                snapshot.episodeId !== options.listeningContext.episodeId))
          ) {
            throw new Error(
              "Native load did not confirm its applied listening position",
            );
          }
          lastAppliedPositionMs = snapshot.position;
          lastOrder = { ...snapshot };
          currentState = snapshot.state;
          const timings = extractTimings(snapshot);
          return {
            positionMs: snapshot.position,
            loadId,
            playbackGeneration: snapshot.playbackGeneration,
            positionRevision: snapshot.positionRevision,
            positionSequence: snapshot.positionSequence,
            nativeState: snapshot.state,
            ...(snapshot.bytesTransferred !== undefined
              ? { bytesTransferred: snapshot.bytesTransferred }
              : {}),
            ...(timings ? { timings } : {}),
          };
        }
      }
      const fallbackTimings = extractTimings(readyPayload ?? lastOrder);
      return {
        positionMs: lastAppliedPositionMs,
        loadId,
        playbackGeneration: lastOrder.playbackGeneration,
        positionRevision: lastOrder.positionRevision,
        positionSequence: lastOrder.positionSequence,
        nativeState: readyState,
        ...(fallbackTimings ? { timings: fallbackTimings } : {}),
      };
    },
    async play() {
      if (wantsPause()) return;
      if (abandonedLoad || operationController.signal.aborted)
        throw new Error("Playback request was cancelled; load a fresh source");
      const attempt = loadAttempt;
      configure();
      ensureListener();
      const playingTrack = AudioPro.getPlayingTrack();
      if (!playingTrack && currentTrack) {
        AudioPro.play(currentTrack, {
          ...currentPlayOptions,
          autoPlay: true,
          startTimeMs: lastAppliedPositionMs,
          headers: currentHeaders,
          playbackRequestCommandId,
          playbackTargetId,
        });
        if (playbackRequestCommandId)
          AudioPro.resumeRequested(playbackRequestCommandId);
        return;
      }
      const snapshot =
        durableContext && nativeListeningPosition.capability() !== "web"
          ? await readNativeSnapshot()
          : null;
      if (attempt !== loadAttempt)
        throw new Error("Playback request was superseded");
      if (wantsPause()) return;
      const state = snapshot?.state ?? AudioPro.getState();
      if (state === AudioProState.PLAYING) {
        // The app requested Play explicitly. Reassert native audio-session
        // ownership even if a stale transport snapshot still says PLAYING.
        if (playbackRequestCommandId)
          AudioPro.resumeRequested(playbackRequestCommandId);
        else AudioPro.resume();
        return;
      }
      if (state === AudioProState.PAUSED || state === AudioProState.STOPPED) {
        if (playbackRequestCommandId)
          AudioPro.resumeRequested(playbackRequestCommandId);
        else AudioPro.resume();
        return;
      }
      if (state === AudioProState.IDLE && currentTrack) {
        // Reload the last track if the engine was cleared.
        AudioPro.play(currentTrack, {
          ...currentPlayOptions,
          autoPlay: true,
          startTimeMs: lastAppliedPositionMs,
          headers: currentHeaders,
          playbackRequestCommandId,
          playbackTargetId,
        });
        if (playbackRequestCommandId)
          AudioPro.resumeRequested(playbackRequestCommandId);
        return;
      }
      if (playbackRequestCommandId)
        AudioPro.resumeRequested(playbackRequestCommandId);
      else AudioPro.resume();
    },
    async pause() {
      // Same-target Pause preserves load/readiness and only cancels audible confirmation.
      movementController.abort();
      stateWaiters = stateWaiters.filter((waiter) => {
        if (waiter.label !== "playback to start") return true;
        clearReliableTimer(waiter.timeoutId);
        waiter.reject(new Error("Play confirmation cancelled by pause"));
        return false;
      });
      cancelMovement?.(new Error("Play confirmation cancelled by pause"));
      AudioPro.pauseRequested();
    },
    async seek(positionMs, options) {
      const seekTimeoutMs =
        options?.timeoutMs ??
        (options?.reason === "auto_rewind"
          ? DEFAULT_SEEK_TIMEOUT_MS
          : currentTrackIsRemote
            ? REMOTE_SEEK_TIMEOUT_MS
            : DEFAULT_SEEK_TIMEOUT_MS);
      const completed = waitForState(
        "seek to complete",
        (event) => {
          if (event?.type !== AudioProEventType.SEEK_COMPLETE) return false;
          const completedPosition =
            event.payload?.position ?? AudioPro.getTimings().position;
          return (
            Math.abs(completedPosition - positionMs) <=
            SEEK_COMPLETE_TOLERANCE_MS
          );
        },
        seekTimeoutMs,
        { allowImmediate: false },
      );
      requestedSeekTargetMs = positionMs;
      AudioPro.seekTo(positionMs);
      try {
        await completed;
      } finally {
        if (requestedSeekTargetMs === positionMs) requestedSeekTargetMs = null;
      }
    },
    hasPreparationProgress() {
      return preparationProgressObserved;
    },
    async setRate(rate) {
      AudioPro.setPlaybackSpeed(rate);
    },
    async getPlaybackSnapshot() {
      const snapshot = await readNativeSnapshot();
      if (snapshot) acceptRequestedPlayback(snapshot);
      return snapshot;
    },
    async getPositionMs() {
      if (durableContext && nativeListeningPosition.capability() !== "web") {
        return (await readNativeSnapshot())!.position;
      }
      const { position } = AudioPro.getTimings();
      return position;
    },
    async getDurationMs() {
      if (durableContext && nativeListeningPosition.capability() !== "web") {
        return (await readNativeSnapshot())!.duration;
      }
      const { duration } = AudioPro.getTimings();
      return duration;
    },
    async waitForReady(options) {
      if (abandonedLoad || operationController.signal.aborted)
        throw new Error("Audio readiness was cancelled");
      await waitForState(
        "track to be ready",
        () => {
          const state = AudioPro.getState();
          return isReadyState(state);
        },
        options?.timeoutMs ?? DEFAULT_READY_TIMEOUT_MS,
      );
    },
    async waitForPlaying(options) {
      if (abandonedLoad || operationController.signal.aborted)
        throw new Error("Play confirmation was cancelled");
      if (durableContext && nativeListeningPosition.capability() !== "web") {
        await waitForNativeMovement(
          options?.timeoutMs ?? DEFAULT_PLAYING_TIMEOUT_MS,
          options?.maxTimeoutMs,
        );
        return;
      }
      const targetTrackId = currentTrack?.id;
      await waitForState(
        "playback to start",
        (event) => {
          const state = AudioPro.getState();
          if (state !== AudioProState.PLAYING) return false;
          if (!targetTrackId) return true;
          const resolvedTrackId =
            event?.track?.id ?? AudioPro.getPlayingTrack()?.id;
          return resolvedTrackId === targetTrackId;
        },
        options?.maxTimeoutMs ?? options?.timeoutMs ?? DEFAULT_PLAYING_TIMEOUT_MS,
      );
    },
    getDebugSnapshot() {
      // Used by the debug panel and console logs only.
      const timings = AudioPro.getTimings();
      return {
        state: AudioPro.getState(),
        position: timings.position,
        duration: timings.duration,
        playbackSpeed: AudioPro.getPlaybackSpeed(),
        volume: AudioPro.getVolume(),
        error: AudioPro.getError(),
        progressInterval: AudioPro.getProgressInterval(),
        track: AudioPro.getPlayingTrack(),
      };
    },
    async unload(options) {
      movementController.abort();
      ++loadAttempt;
      operationController.abort();
      operationController = new AbortController();
      detachLoadSignal?.();
      detachLoadSignal = null;
      abandonedLoad = true;
      cancelMovement?.(new Error("Audio engine was unloaded"));
      activeLoadId = null;
      currentTrackIsRemote = false;
      preparationProgressObserved = false;
      durableContext = undefined;
      currentPlayOptions = undefined;
      lastOrder = {};
      requestedSeekTargetMs = null;
      rejectStateWaiters(new Error("Audio engine was unloaded"));
      AudioPro.clear(options);
      currentTrack = null;
      currentHeaders = undefined;
      currentState = AudioProState.IDLE;
    },
  };
};
