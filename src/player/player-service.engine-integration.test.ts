import { AppState } from "react-native";
import { AudioPro } from "react-native-audio-pro";
import { playbackApi } from "../api/playback-api";
import { authStore } from "../auth/auth-store";
import { nativeListeningPosition } from "../progress/native-listening-position";
import { displayedListeningPositionStore } from "../progress/displayed-listening-position";
import { createAudioEngine } from "./audio-engine";
import { playbackStore } from "./playback-store";
import { playerService } from "./player-service";
import { getPendingProgressSyncIntent } from "../progress/progress-sync-intent-store";
import { deviceBooksStore } from "../store/device-books-store";
import { resolvePlaybackControls } from "./playback-controls-policy";
import { startServerRecovery } from "../auth/server-recovery";
import { syncPendingEpisodeProgressIntents } from "../podcast/episode-progress-sync-service";
import { getEpisodeProgressSyncIntent } from "../podcast/episode-progress-intent-store";
import { queryClient } from "../query/query-client";
import { queueUnsyncedListening } from "../progress/queue-unsynced-listening";

// This bridge double follows RequestedPlaybackState.swift and AudioPro.swift:
// accepting desire does not release a source on its own; play() with autoPlay:true
// and matching playbackRequestCommandId authorizes native auto-start after initial
// seek/ledger commit unless a later Pause or target change revokes startAllowed.
let mockBridge: ReturnType<typeof createBridge>;
function createBridge() {
  const bridge = {
    listener: null as ((event: any) => void) | null,
    track: null as any,
    jsTrack: null as any,
    nativePlayerExists: false,
    deferNativeConstruction: false,
    loadSerial: 0,
    nativeErrors: [] as string[],
    options: null as any,
    state: "STOPPED",
    desired: "paused",
    startAllowed: false,
    command: undefined as string | undefined,
    target: undefined as string | undefined,
    loadedTarget: undefined as string | undefined,
    revision: 0,
    generation: 0,
    positionRevision: 1,
    seekSaves: 0,
    syncedThroughSequence: null as number | null,
    position: 0,
    sampledAt: Date.now(),
    pending: false,
    deferReady: false,
    deferAcknowledgment: false,
    pendingAcknowledgments: [] as (() => void)[],
    snapshot() {
      if (bridge.state === "PLAYING") bridge.position += Date.now() - bridge.sampledAt;
      bridge.sampledAt = Date.now();
      return { state: bridge.state, position: bridge.position, duration: 7_200_000,
        trackId: bridge.track?.id ?? null, loadId: bridge.options?.loadId ?? null,
        initialSeekPending: bridge.pending, playbackGeneration: bridge.generation,
        positionRevision: bridge.positionRevision, positionSequence: bridge.generation + bridge.seekSaves,
        ownerId: bridge.options?.listeningContext?.ownerId,
        libraryItemId: bridge.options?.listeningContext?.libraryItemId,
        episodeId: bridge.options?.listeningContext?.episodeId ?? null,
        requestedPlaybackState: bridge.desired, playbackRequestCommandId: bridge.command,
        playbackTargetId: bridge.target, playbackRequestRevision: bridge.revision };
    },
    emit(type = "STATE_CHANGED", override = {}) {
      bridge.listener?.({ type, track: bridge.track, payload: { ...bridge.snapshot(), ...override } });
    },
    /** AudioPro.swift performSeek: a new revision, then SEEK_COMPLETE and the transport state. */
    landSeek(positionMs: number) {
      bridge.syncedThroughSequence ??= bridge.generation + bridge.seekSaves;
      bridge.position = positionMs;
      bridge.sampledAt = Date.now();
      bridge.positionRevision++;
      bridge.seekSaves++;
      bridge.emit("SEEK_COMPLETE");
      bridge.emit();
    },
    ready() {
      bridge.pending = false;
      bridge.position = bridge.options.startTimeMs;
      bridge.sampledAt = Date.now();
      const mayStart =
        bridge.desired === "playing" &&
        bridge.startAllowed &&
        bridge.target === bridge.loadedTarget;
      bridge.state = mayStart ? "PLAYING" : "PAUSED";
      bridge.emit();
    },
    checkpoint() {
      if (!bridge.track || bridge.pending) return null;
      const snapshot = bridge.snapshot();
      return { schemaVersion: 1, ownerId: snapshot.ownerId, libraryItemId: snapshot.libraryItemId,
        episodeId: snapshot.episodeId, sequence: snapshot.positionSequence, playbackGeneration: snapshot.playbackGeneration,
        // Like the native ledger: book position = the file's start offset + its own time.
        positionRevision: snapshot.positionRevision,
        positionMs: (bridge.options?.listeningContext?.trackStartOffsetMs ?? 0) + snapshot.position,
        trackPositionMs: snapshot.position, durationMs: snapshot.duration, isFinished: false,
        committedAt: Date.now(), evidenceSequence: snapshot.positionSequence,
        syncedThroughSequence: bridge.syncedThroughSequence ?? snapshot.positionSequence, projectedThroughSequence: 0 };
    },
  };
  return bridge;
}
jest.mock("../auth/listening-owner", () => ({ resolveListeningOwnerKey: () => "listener" }));
jest.mock("../data/sqlite/touched-episodes", () => ({
  deleteEpisodePendingProgressIntent: jest.fn(async () => undefined),
  upsertEpisodePendingProgressIntent: jest.fn(async () => undefined),
  upsertTouchedEpisodeProgress: jest.fn(async () => undefined),
}));
jest.mock("../data/sqlite/overlay-writes", () => ({
  deleteShadowPendingProgressIntent: jest.fn(async () => undefined),
  upsertShadowPendingProgressIntent: jest.fn(async () => undefined),
}));
jest.mock("../data/sqlite/server-progress-projection", () => ({
  upsertShadowServerProgressProjection: jest.fn(async () => undefined),
}));
jest.mock("../api/playback-api", () => ({ playbackApi: { getPlayInfo: jest.fn(), getEpisodePlayInfo: jest.fn() } }));
jest.mock("../api/sessions-api", () => ({ sessionsApi: { closeSession: jest.fn(async () => undefined) } }));
jest.mock("../progress/native-listening-position", () => ({ nativeListeningPosition: {
  capability: () => "native", snapshot: jest.fn(async () => mockBridge.snapshot()),
  checkpoint: jest.fn(async () => mockBridge.checkpoint()), get: jest.fn(async () => null),
  acknowledge: jest.fn(async () => null), capture: jest.fn(async () => undefined),
  set: jest.fn(async () => null),
} }));
jest.mock("react-native-mmkv", () => ({ createMMKV: () => ({ getString: jest.fn(), set: jest.fn(), remove: jest.fn() }) }));
jest.mock("expo-asset", () => ({ Asset: { fromModule: () => ({ localUri: "file:///cover.png", uri: "" }) } }));
jest.mock("expo-file-system/legacy", () => ({ getInfoAsync: jest.fn(async () => ({ exists: true, size: 100, isDirectory: false })) }));
jest.mock("react-native-audio-pro", () => ({
  AudioProContentType: { SPEECH: "speech" },
  AudioProState: { IDLE: "IDLE", STOPPED: "STOPPED", PAUSED: "PAUSED", PLAYING: "PLAYING", LOADING: "LOADING", ERROR: "ERROR" },
  AudioProEventType: { STATE_CHANGED: "STATE_CHANGED", REQUESTED_PLAYBACK_STATE_CHANGED: "REQUESTED_PLAYBACK_STATE_CHANGED",
    PROGRESS: "PROGRESS", SEEK_COMPLETE: "SEEK_COMPLETE", TRACK_ENDED: "TRACK_ENDED", PLAYBACK_ERROR: "PLAYBACK_ERROR" },
  AudioPro: {
    configure: jest.fn(),
    setPlaybackSpeed: jest.fn(() => {
      // audioPro.ts stores the preference before play, but forwards to Swift as
      // soon as its JS track is set, even while Swift's ledger is still loading.
      if (!mockBridge.jsTrack || mockBridge.nativePlayerExists) return;
      mockBridge.nativeErrors.push("Cannot set playback speed: no track is playing");
      mockBridge.state = "ERROR";
      mockBridge.emit("PLAYBACK_ERROR", { error: mockBridge.nativeErrors.at(-1) });
      mockBridge.emit();
      // AudioPro.swift onError -> resetInternal invalidates queued ledger work.
      mockBridge.loadSerial++;
      mockBridge.track = null;
      mockBridge.jsTrack = null;
      mockBridge.state = "IDLE";
      mockBridge.emit();
    }),
    setProgressInterval: jest.fn(),
    addEventListener: jest.fn((listener) => { mockBridge.listener = listener; return { remove: jest.fn() }; }),
    getError: () => null, getPlaybackSpeed: () => 1, getVolume: () => 1, getProgressInterval: () => 1000,
    getState: () => mockBridge.state, getPlayingTrack: () => mockBridge.jsTrack,
    getTimings: () => ({ position: mockBridge.position, duration: 7_200_000 }),
    clear: jest.fn(() => { mockBridge.track = null; mockBridge.jsTrack = null; mockBridge.nativePlayerExists = false; mockBridge.loadSerial++; mockBridge.state = "IDLE"; }),
    setRequestedPlaybackState: jest.fn((state, command, target) => {
      mockBridge.desired = state; mockBridge.command = command; mockBridge.target = target;
      mockBridge.startAllowed = false;
      mockBridge.revision++;
      const acknowledgment = { ...mockBridge.snapshot() };
      const publish = () => mockBridge.emit("REQUESTED_PLAYBACK_STATE_CHANGED", acknowledgment);
      if (mockBridge.deferAcknowledgment) mockBridge.pendingAcknowledgments.push(publish);
      else publish();
      if (state === "paused" || target !== mockBridge.loadedTarget) {
        mockBridge.state = "PAUSED"; mockBridge.emit();
      }
    }),
    play: jest.fn((track, options) => {
      mockBridge.jsTrack = track;
      const serial = ++mockBridge.loadSerial;
      mockBridge.loadedTarget = options.playbackTargetId;
      if (options.playbackRequestCommandId) {
        if (options.autoPlay && options.playbackRequestCommandId === mockBridge.command && mockBridge.desired === "playing") {
          mockBridge.startAllowed = true;
        } else {
          mockBridge.startAllowed = false;
        }
      } else {
        mockBridge.desired = options.autoPlay ? "playing" : "paused";
        mockBridge.startAllowed = Boolean(options.autoPlay);
      }
      const constructPlayer = () => {
        if (serial !== mockBridge.loadSerial) return;
        mockBridge.track = track; mockBridge.options = options;
        mockBridge.nativePlayerExists = true;
        mockBridge.loadedTarget = options.playbackTargetId; mockBridge.generation++;
        mockBridge.state = "LOADING"; mockBridge.pending = true; mockBridge.emit();
        if (!mockBridge.deferReady) mockBridge.ready();
      };
      // Swift first activates the ledger on its writer, then constructs AVPlayer
      // on main. JS play() has already returned and stored the incoming track.
      if (mockBridge.deferNativeConstruction) setTimeout(constructPlayer, 1);
      else constructPlayer();
    }),
    pauseRequested: jest.fn(() => { mockBridge.startAllowed = false; mockBridge.state = "PAUSED"; mockBridge.emit(); }),
    resumeRequested: jest.fn((command) => {
      if (command === mockBridge.command && mockBridge.desired === "playing" &&
          mockBridge.target === mockBridge.loadedTarget && !mockBridge.pending) {
        mockBridge.startAllowed = true;
        mockBridge.sampledAt = Date.now();
        mockBridge.state = "PLAYING"; mockBridge.emit();
      }
    }),
    resume: jest.fn(), seekTo: jest.fn(),
  },
}));

const service = playerService as any;
const session = () => ({ id: "stream-session", duration: 7200, chapters: [],
  libraryItem: { id: "book", media: { duration: 7200, tracks: [], metadata: { title: "Book", authorName: "Author" } } },
  audioTracks: [{ index: 1, duration: 7200, startOffset: 0, contentUrl: "/session/audio.mp3", mimeType: "audio/mpeg" }],
});
const downloaded = () => ({ libraryItemId: "book", bookTitle: "Book", sessionId: "local",
  queue: [{ id: "local-track", libraryItemId: "book", sessionId: "local", trackIndex: 0,
    title: "Book", durationMs: 7_200_000, startOffsetMs: 0, source: { uri: "file:///book.mp3", isLocal: true } }],
  durationMs: 7_200_000, chapterIndex: [] });
async function flushUntil(condition: () => boolean) {
  for (let i = 0; i < 100 && !condition(); i++) {
    for (let microtask = 0; microtask < 30; microtask++) await Promise.resolve();
    if (!condition()) await jest.advanceTimersByTimeAsync(10);
  }
  expect(condition()).toBe(true);
}

describe("public player requests through the real audio engine", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    jest.mocked(nativeListeningPosition.get).mockResolvedValue(null);
    mockBridge = createBridge();
    playbackStore.getState().actions.reset();
    displayedListeningPositionStore.getState().actions.clearAll();
    authStore.setState({ status: "authenticated", accessToken: "token", serverUrl: "https://example.com" });
    service.destroy(); service.cancelStreamRecovery(); service.finishPlaybackAttempt();
    service.preparation = null; service.activePreparationTarget = null;
    service.wantedPlayback = false; service.requestedPlaybackState = "paused";
    service.temporaryPlaybackSession = null;
    service.engine = createAudioEngine();
    service.init();
    jest.spyOn(console, "log").mockImplementation(() => undefined);
    jest.spyOn(service, "canUseServer").mockReturnValue(true);
    jest.spyOn(service, "resolveDownloadedSession").mockReturnValue(null);
    jest.spyOn(service, "startFreshServerProgressFetch").mockReturnValue(null);
    jest.spyOn(service, "runPlaybackFollowUp").mockImplementation(() => undefined);
    jest.mocked(playbackApi.getPlayInfo).mockResolvedValue(session() as any);
  });
  afterEach(async () => {
    service.cancelStreamRecovery(); service.finishPlaybackAttempt(); service.destroy();
    await service.engine.unload();
    jest.clearAllTimers(); jest.useRealTimers(); jest.restoreAllMocks();
  });

  it.each(["streamed", "downloaded"])("starts the first %s book and settles preparation", async (source) => {
    if (source === "downloaded") jest.mocked(service.resolveDownloadedSession).mockReturnValue(downloaded());
    let settled = false;
    const request = playerService.requestStart("book").finally(() => { settled = true; });
    await flushUntil(() => settled);
    await request;
    expect(mockBridge.state).toBe("PLAYING");
    expect(playbackStore.getState()).toMatchObject({ libraryItemId: "book", playbackState: "playing",
      requestedPlaybackState: "playing", isPreparingPlayback: false, error: null });
    expect(AudioPro.play).toHaveBeenCalledTimes(1);
    // Streamed starts collapse the load -> seek -> play handshake inside native
    // without a second JS resumeRequested round-trip. Downloaded loads still run
    // auto-rewind before performPlay releases them.
    expect(AudioPro.resumeRequested).toHaveBeenCalledTimes(source === "streamed" ? 0 : 1);
    // Reentrant native acknowledgments must not mint additional service commands.
    expect(AudioPro.setRequestedPlaybackState).toHaveBeenCalledTimes(1);
  });

  it.each(["streamed", "downloaded"])("finishes %s playback through native end events even when offline", async (source) => {
    const originalAuth = authStore.getState();
    if (source === "downloaded") jest.mocked(service.resolveDownloadedSession).mockReturnValue(downloaded());
    let settled = false;
    const request = playerService.requestStart("book").finally(() => { settled = true; });
    await flushUntil(() => settled);
    await request;
    const finishedRecord = {
      schemaVersion: 1 as const, ownerId: "listener", libraryItemId: "book", episodeId: null,
      sequence: mockBridge.generation + 1, playbackGeneration: mockBridge.generation,
      positionRevision: 2, positionMs: 7_200_000, trackPositionMs: 7_200_000,
      durationMs: 7_200_000, isFinished: true, committedAt: Date.now(),
      syncedThroughSequence: 0, projectedThroughSequence: 0,
    };
    jest.mocked(nativeListeningPosition.set).mockResolvedValueOnce(finishedRecord);
    // Server connectivity must not be required to record natural completion.
    authStore.setState({ isOnline: false });
    try {
      mockBridge.state = "STOPPED";
      mockBridge.position = 7_200_000;
      mockBridge.emit();
      mockBridge.emit("TRACK_ENDED");
      mockBridge.emit("TRACK_ENDED");
      await flushUntil(() => playbackStore.getState().playbackState === "ended" &&
        getPendingProgressSyncIntent("book", "listener")?.intentKind === "mark_finished");

      const state = playbackStore.getState();
      expect(resolvePlaybackControls({ hasIdentity: true, isPlaying: state.playbackState === "playing",
        requestedPlaybackState: state.requestedPlaybackState }).action).toBe("play");
      expect(state).toMatchObject({ playbackState: "ended", requestedPlaybackState: "paused",
        positionMs: 7_200_000, queue: [], error: null });
      expect(mockBridge.desired).toBe("paused");
      expect(nativeListeningPosition.set).toHaveBeenCalledTimes(1);
      expect(nativeListeningPosition.set).toHaveBeenCalledWith(expect.objectContaining({
        ownerId: "listener", libraryItemId: "book", isFinished: true, positionMs: 7_200_000,
      }));
      expect(getPendingProgressSyncIntent("book", "listener")).toMatchObject({
        isFinished: true, currentTime: 7200, duration: 7200, intentKind: "mark_finished",
      });
    } finally {
      authStore.setState(originalAuth);
      deviceBooksStore.getState().actions.clearPendingProgressSync("book", { userKey: "listener" });
    }
  });

  it.each(["streamed", "downloaded"])("starts %s audio when native player construction awaits the ledger", async (source) => {
    mockBridge.deferNativeConstruction = true;
    if (source === "downloaded") jest.mocked(service.resolveDownloadedSession).mockReturnValue(downloaded());
    let settled = false;
    // Attach rejection handling immediately so cleanup can cancel a failed load.
    const outcome = playerService.requestStart("book").then(
      () => { settled = true; return null; },
      (error) => { settled = true; return error; },
    );
    await flushUntil(() => jest.mocked(AudioPro.play).mock.calls.length > 0);
    await jest.advanceTimersByTimeAsync(1_000);
    expect({ nativeState: mockBridge.state, nativeErrors: mockBridge.nativeErrors,
      preparing: playbackStore.getState().isPreparingPlayback, settled }).toEqual({
      nativeState: "PLAYING", nativeErrors: [], preparing: false, settled: true,
    });
    expect(await outcome).toBeNull();
  });

  it.each(["playing", "paused"])("reuses preparation across rapid toggles ending %s", async (desired) => {
    mockBridge.deferReady = true;
    const request = playerService.requestStart("book");
    await flushUntil(() => Boolean(mockBridge.track));
    await playerService.requestPause();
    if (desired === "playing") await playerService.requestPlay();
    mockBridge.ready();
    let settled = false;
    request.finally(() => { settled = true; });
    await flushUntil(() => settled);
    await request;
    expect(mockBridge.state).toBe(desired === "playing" ? "PLAYING" : "PAUSED");
    expect(playbackStore.getState()).toMatchObject({ playbackState: desired, requestedPlaybackState: desired,
      isPreparingPlayback: false, error: null });
    expect(AudioPro.play).toHaveBeenCalledTimes(1);
    expect(playbackApi.getPlayInfo).toHaveBeenCalledTimes(1);
  });

  it("ignores an older Pause acknowledgment delivered after the latest Play", async () => {
    mockBridge.deferReady = true;
    mockBridge.deferAcknowledgment = true;
    const request = playerService.requestStart("book");
    await flushUntil(() => Boolean(mockBridge.track));
    await playerService.requestPause();
    await playerService.requestPlay();
    mockBridge.pendingAcknowledgments.reverse().forEach((publish) => publish());
    mockBridge.ready();
    let settled = false;
    request.finally(() => { settled = true; });
    await flushUntil(() => settled);
    await request;
    expect(mockBridge.state).toBe("PLAYING");
    expect(playbackStore.getState()).toMatchObject({ playbackState: "playing", requestedPlaybackState: "playing",
      isPreparingPlayback: false, error: null });
    expect(AudioPro.setRequestedPlaybackState).toHaveBeenCalledTimes(3);
    expect(AudioPro.play).toHaveBeenCalledTimes(1);
  });

  it.each(["streamed", "downloaded"])("confirms the saved native position before releasing %s playback", async (source) => {
    if (source === "downloaded") jest.mocked(service.resolveDownloadedSession).mockReturnValue(downloaded());
    jest.mocked(nativeListeningPosition.get).mockResolvedValue({
      schemaVersion: 1, ownerId: "listener", libraryItemId: "book", episodeId: null,
      sequence: 3, playbackGeneration: 0, positionRevision: 0, positionMs: 180_000,
      durationMs: 7_200_000, committedAt: Date.now(), syncedThroughSequence: 3,
      projectedThroughSequence: 3, isFinished: false,
    } as any);
    let settled = false;
    const request = playerService.requestStart("book").finally(() => { settled = true; });
    await flushUntil(() => settled);
    await request;
    expect(AudioPro.play).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      startTimeMs: 180_000, autoPlay: source === "streamed", playbackTargetId: "book",
      listeningContext: expect.objectContaining({ ownerId: "listener", libraryItemId: "book", episodeId: null }),
    }));
    expect(mockBridge.state).toBe("PLAYING");
    expect(playbackStore.getState().positionMs).toBeGreaterThanOrEqual(180_000);
    expect(playbackStore.getState().isPreparingPlayback).toBe(false);
  });

  describe("when the server may have newer progress", () => {
    const nativeRecord = (overrides: object) => ({
      schemaVersion: 1, ownerId: "listener", libraryItemId: "book", episodeId: null,
      sequence: 2, playbackGeneration: 0, positionRevision: 0, positionMs: 0,
      durationMs: 7_200_000, reason: "initial-seek-complete", committedAt: Date.now() - 7 * 24 * 60 * 60 * 1000,
      syncedThroughSequence: 0, projectedThroughSequence: 2, isFinished: false, ...overrides,
    });
    const startWith = async (source: string, record: object, serverSeconds: number) => {
      if (source === "downloaded") jest.mocked(service.resolveDownloadedSession).mockReturnValue(downloaded());
      jest.mocked(nativeListeningPosition.get).mockResolvedValue(nativeRecord(record) as any);
      jest.mocked(playbackApi.getPlayInfo).mockResolvedValue({
        ...session(), currentTime: serverSeconds, startTime: serverSeconds } as any);
      jest.mocked(service.startFreshServerProgressFetch).mockReturnValue(Promise.resolve({
        status: "applied", cachedCurrentTimeSeconds: 0, cachedLastUpdate: 0,
        progress: { libraryItemId: "book", currentTime: serverSeconds, duration: 7200, isFinished: false,
          lastUpdate: Date.now() },
      }));
      jest.mocked(service.runPlaybackFollowUp).mockImplementation((...args: unknown[]) => {
        if (args[0] === "synced-load-acknowledge") void (args[1] as () => unknown)();
      });
      let settled = false;
      const request = playerService.requestStart("book").finally(() => { settled = true; });
      await flushUntil(() => settled);
      await request;
    };
    const syncedAcknowledgements = () => jest.mocked(nativeListeningPosition.acknowledge).mock.calls
      .filter(([, , kind]) => kind === "synced");
    const expectStartAt = (startTimeMs: number) => expect(AudioPro.play)
      .toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ startTimeMs }));

    it.each(["streamed", "downloaded"])("ignores an old load of a never-played %s book", async (source) => {
      await startWith(source, {}, 142);
      expectStartAt(142_000);
    });

    it.each(["streamed", "downloaded"])("counts a %s load at the server's position as synced", async (source) => {
      await startWith(source, { positionMs: 100_000, positionRevision: 1, syncedThroughSequence: 2 }, 142);
      expectStartAt(142_000);
      expect(syncedAcknowledgements()).toEqual([
        [{ ownerId: "listener", libraryItemId: "book", episodeId: null }, mockBridge.generation, "synced"],
      ]);
    });

    it.each([
      ["streamed", "offline listening", { positionMs: 100_000 }, 100_000],
      ["downloaded", "offline listening", { positionMs: 100_000 }, 100_000],
      ["streamed", "a seek back to the start", { positionMs: 0, positionRevision: 3 }, 0],
      ["downloaded", "a seek back to the start", { positionMs: 0, positionRevision: 3 }, 0],
    ])("keeps unsynced %s listening: %s", async (source, _, record, expectedMs) => {
      await startWith(source, record, 142);
      expectStartAt(expectedMs);
      expect(syncedAcknowledgements()).toEqual([]);
    });
  });

  it("keeps playing when a chapter jump crosses into a later streamed audio file", async () => {
    jest.mocked(playbackApi.getPlayInfo).mockResolvedValue({
      ...session(), duration: 4800,
      chapters: [{ id: 0, start: 0, end: 2400, title: "CD1" }, { id: 1, start: 2400, end: 4800, title: "CD2" }],
      audioTracks: [
        { index: 1, duration: 2400, startOffset: 0, contentUrl: "/session/cd1.mp3", mimeType: "audio/mpeg" },
        { index: 2, duration: 2400, startOffset: 2400, contentUrl: "/session/cd2.mp3", mimeType: "audio/mpeg" },
      ],
    } as any);
    let started = false;
    const start = playerService.requestStart("book").finally(() => { started = true; });
    await flushUntil(() => started);
    await start;
    expect(mockBridge.state).toBe("PLAYING");

    let jumped = false;
    const jump = playerService.jumpToChapter(1).then(
      () => { jumped = true; return null; },
      (error) => { jumped = true; return error; },
    );
    await flushUntil(() => jumped);
    expect(await jump).toBeNull();
    expect(AudioPro.play).toHaveBeenCalledTimes(2);
    expect(mockBridge.track?.url).toContain("cd2.mp3");
    expect(mockBridge.state).toBe("PLAYING");
    expect(playbackStore.getState()).toMatchObject({ currentTrackIndex: 1,
      playbackState: "playing", requestedPlaybackState: "playing", error: null });
    // Playing from CD2's start (the fake clock has advanced a little since).
    expect(playbackStore.getState().positionMs).toBeGreaterThanOrEqual(2_400_000);
    expect(playbackStore.getState().positionMs).toBeLessThan(2_402_000);
  });

  it("clears preparation with an error when native readiness never arrives", async () => {
    mockBridge.deferReady = true;
    const outcome = playerService.requestStart("book").then(() => null, (error) => error);
    await flushUntil(() => Boolean(mockBridge.track));
    await jest.advanceTimersByTimeAsync(60_000);
    expect(await outcome).toBeInstanceOf(Error);
    expect(playbackStore.getState()).toMatchObject({ isPreparingPlayback: false,
      playbackState: "error", requestedPlaybackState: "paused", error: expect.any(String) });
    expect(AudioPro.resumeRequested).not.toHaveBeenCalled();
  });

  it.each([
    { kind: "book", episodeId: null as string | null },
    { kind: "podcast episode", episodeId: "episode" as string | null },
  ])("starts a $kind from the car's Play button after it failed to start twice", async ({ episodeId }) => {
    const play = episodeId ? playbackApi.getEpisodePlayInfo : playbackApi.getPlayInfo;
    jest.mocked(play).mockRejectedValue(new Error("Audiobookshelf server is unreachable"));
    // AudioPro.swift playFromRemoteCommand: while the book is not loaded, Play is passed on only if
    // it is not already wanted.
    const pressPlay = () => {
      if (mockBridge.desired === "playing") return;
      mockBridge.desired = "playing";
      mockBridge.revision++;
      mockBridge.emit("REQUESTED_PLAYBACK_STATE_CHANGED");
    };
    const settle = async (attempts: number) => {
      await flushUntil(() => jest.mocked(play).mock.calls.length >= attempts);
      await jest.advanceTimersByTimeAsync(60_000);
      await flushUntil(() => !playbackStore.getState().isPreparingPlayback);
    };

    const failedPresses: unknown[] = [];
    playerService.observeNativeStarts((target, start) => {
      void start.catch(() => failedPresses.push(target));
    });

    const outcome = (episodeId ? playerService.requestStartEpisode("book", episodeId)
      : playerService.requestStart("book")).then(() => null, (error) => error);
    await settle(1);
    expect(await outcome).toBeInstanceOf(Error);
    pressPlay();
    await settle(jest.mocked(play).mock.calls.length + 1);
    expect(playbackStore.getState()).toMatchObject({ playbackState: "error", requestedPlaybackState: "paused" });
    // The car is told, so it can say why nothing played.
    expect(failedPresses).toEqual([{ libraryItemId: "book", episodeId }]);

    const attemptsOffline = jest.mocked(play).mock.calls.length;
    jest.mocked(play).mockResolvedValue(session() as any);
    pressPlay();
    await flushUntil(() => jest.mocked(play).mock.calls.length > attemptsOffline);
  });

  describe.each([
    { kind: "book", episodeId: null as string | null, path: "/api/me/progress/book" },
    { kind: "podcast episode", episodeId: "episode" as string | null, path: "/api/me/progress/book/episode" },
  ])("moving a restored, unplayed $kind while paused", ({ episodeId, path }) => {
    const originalAuth = authStore.getState();
    let serverUp: boolean;
    let sent: number[];
    let stopServerRecovery: () => void;

    beforeEach(async () => {
      serverUp = true;
      sent = [];
      // Progress cached by an earlier test would move the start of this one.
      queryClient.clear();
      Object.defineProperty(AppState, "currentState", { value: "active", configurable: true });
      deviceBooksStore.setState({ pendingProgressByUser: {} });
      authStore.setState({ isOnline: true, serverConnectionStatus: "reachable", activeLibraryUserKey: "listener",
        storedUserId: "listener", accessTokenExpiresAt: Date.now() + 86_400_000 } as any);
      jest.spyOn(console, "warn").mockImplementation(() => undefined);
      jest.spyOn(global, "fetch").mockImplementation((async (url: string, init: any) => {
        if (!serverUp) throw new Error("Network request failed");
        if (init?.method === "PATCH" && new URL(url).pathname === path) sent.push(JSON.parse(init.body).currentTime);
        return { ok: true, status: 200, headers: new Headers({ "content-type": "application/json" }),
          text: async () => "{}" };
      }) as any);
      jest.mocked(service.runPlaybackFollowUp).mockRestore();
      jest.mocked(service.resolveDownloadedSession).mockReturnValue(downloaded());
      jest.mocked(AudioPro.seekTo).mockImplementation((positionMs) => {
        const bridge = mockBridge;
        setTimeout(() => bridge.landSeek(positionMs), 5);
      });
      // The native save runs on its own queue, so landing events reach JS first.
      jest.mocked(nativeListeningPosition.checkpoint).mockImplementation(async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        return mockBridge.checkpoint() as any;
      });
      jest.mocked(nativeListeningPosition.get).mockResolvedValue(null);
      jest.mocked(nativeListeningPosition.acknowledge).mockImplementation((async (_scope: any, sequence: number, kind: string) => {
        if (kind === "synced") mockBridge.syncedThroughSequence = sequence;
        return mockBridge.checkpoint();
      }) as any);

      let restored = false;
      void playerService.loadBook("book", { autoPlay: false, suppressErrorState: true })
        .finally(() => { restored = true; });
      await flushUntil(() => restored);
      // Episodes use the same seek path; only the identity differs.
      playbackStore.setState({ episodeId });
      mockBridge.options.listeningContext.episodeId = episodeId;
      jest.mocked(nativeListeningPosition.get).mockImplementation(async () => mockBridge.checkpoint() as any);
      stopServerRecovery = startServerRecovery(async () => serverUp).stop;
      await jest.advanceTimersByTimeAsync(100);
      sent = [];
    });
    afterEach(() => {
      stopServerRecovery();
      jest.mocked(AudioPro.seekTo).mockReset();
      jest.mocked(nativeListeningPosition.checkpoint).mockImplementation(async () => mockBridge.checkpoint() as any);
      jest.mocked(nativeListeningPosition.acknowledge).mockImplementation(async () => null);
      authStore.setState(originalAuth);
      deviceBooksStore.setState({ pendingProgressByUser: {} });
    });

    const queued = () => episodeId
      ? getEpisodeProgressSyncIntent("book", episodeId, "listener")?.currentTimeSeconds
      : getPendingProgressSyncIntent("book", "listener")?.currentTime;
    /** The part of the session runtime that runs when the server becomes usable again. */
    const flushQueues = async () => {
      await queueUnsyncedListening("listener");
      await deviceBooksStore.getState().actions.syncPendingProgress({ userKey: "listener" });
      await syncPendingEpisodeProgressIntents({ userKey: "listener" });
    };

    it("sends the new position soon after the seek", async () => {
      void playerService.seekTo(451_000);
      await jest.advanceTimersByTimeAsync(1_000);
      expect(sent).toEqual([451]);
      expect(queued()).toBeUndefined();
      expect(mockBridge.checkpoint()!.syncedThroughSequence).toBe(mockBridge.checkpoint()!.sequence);
      expect(playbackStore.getState()).toMatchObject({ playbackState: "ready", positionMs: 451_000 });
      expect(mockBridge.state).toBe("PAUSED");
    });

    it("sends a position reached with the skip buttons", async () => {
      void playerService.skipBy(30);
      await jest.advanceTimersByTimeAsync(3_000);
      expect(sent).toEqual([30]);
    });

    it.each([["forward", 451_000], ["back", 119_000], ["to the start", 0]])(
      "queues a seek %s when the server is stopped and sends it on recovery", async (_, targetMs) => {
        void playerService.seekTo(300_000);
        await jest.advanceTimersByTimeAsync(1_000);
        sent = [];
        serverUp = false;
        void playerService.seekTo(targetMs);
        await jest.advanceTimersByTimeAsync(1_000);
        expect(sent).toEqual([]);
        expect(authStore.getState().serverConnectionStatus).toBe("unreachable");
        expect(queued()).toBe(targetMs / 1000);
        serverUp = true;
        await jest.advanceTimersByTimeAsync(31_000);
        expect(authStore.getState().serverConnectionStatus).toBe("reachable");
        void flushQueues();
        await jest.advanceTimersByTimeAsync(1_000);
        expect(sent).toEqual([targetMs / 1000]);
        expect(queued()).toBeUndefined();
      });

    it("does not send or show an earlier seek again once a newer one has started", async () => {
      void playerService.seekTo(451_000);
      await jest.advanceTimersByTimeAsync(6);
      void playerService.seekTo(600_000);
      const shown: number[] = [];
      const unsubscribe = displayedListeningPositionStore.subscribe((state) =>
        shown.push(state.byLibraryItemId.book.positionMs));
      await jest.advanceTimersByTimeAsync(1_000);
      unsubscribe();
      expect(shown.filter((positionMs) => positionMs < 600_000)).toEqual([]);
      expect(sent).toEqual([600]);
    });

    it("does not hold up a seek, or the next one, while the server is slow", async () => {
      jest.mocked(global.fetch).mockImplementation(() => new Promise(() => undefined));
      let finished = 0;
      void playerService.seekTo(451_000).then(() => { finished++; });
      await jest.advanceTimersByTimeAsync(100);
      void playerService.seekTo(600_000).then(() => { finished++; });
      await jest.advanceTimersByTimeAsync(100);
      expect(finished).toBe(2);
      expect(queued()).toBe(600);
    });
  });
});
