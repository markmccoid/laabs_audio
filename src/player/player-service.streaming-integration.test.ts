import { authStore } from "../auth/auth-store";
import { playbackApi } from "../api/playback-api";
import { sessionsApi } from "../api/sessions-api";
import { displayedListeningPositionStore } from "../progress/displayed-listening-position";
import { nativeListeningPosition } from "../progress/native-listening-position";
import { playbackStore } from "./playback-store";
import { playerService } from "./player-service";
import { buildPlaybackQueue } from "./queue";
import { PlaybackStorageFailureError } from "./playback-start-attempt";
import { streamHlsPolicy } from "./stream-hls-policy";
import { clearReliableTimer } from "../utils/reliable-timer";

jest.mock("../auth/listening-owner", () => ({ resolveListeningOwnerKey: () => "listener" }));
jest.mock("../progress/native-listening-position", () => ({
  nativeListeningPosition: { capability: () => "web", checkpoint: jest.fn(async () => null),
    snapshot: jest.fn(async () => null), get: jest.fn(async () => null), acknowledge: jest.fn(async () => null) },
}));
jest.mock("../api/playback-api", () => ({ playbackApi: { getPlayInfo: jest.fn() } }));
jest.mock("../api/sessions-api", () => ({ sessionsApi: { closeSession: jest.fn(async () => undefined) } }));
jest.mock("react-native-audio-pro", () => ({ AudioPro: {}, AudioProContentType: {}, AudioProEventType: {}, AudioProState: {} }));
jest.mock("react-native-mmkv", () => {
  const disk = new Map<string, string>();
  return { createMMKV: () => ({ getString: (key: string) => disk.get(key),
    set: (key: string, value: string) => disk.set(key, value), remove: (key: string) => disk.delete(key) }) };
});

const service = playerService as any;
const session = (id: string, libraryItemId = "book") => ({
  id, duration: 7200, chapters: [],
  libraryItem: { id: libraryItemId, media: { duration: 7200, tracks: [], metadata: { title: "Book", authorName: "Author" } } },
  audioTracks: [{ index: 1, duration: 7200, startOffset: 0, contentUrl: `/session/${id}/audio.mp3`, mimeType: "audio/mpeg" }],
});

describe("streamed playback from API metadata through retry", () => {
  let engine: any;
  let pendingReleases: (() => void)[];
  let requests: Promise<unknown>[];
  const track = <T>(request: Promise<T>) => {
    request.catch(() => undefined);
    requests.push(request);
    return request;
  };
  const metadata = (fallbackId: string) => {
    let release!: (value: any) => void;
    const result = new Promise<any>((resolve) => { release = resolve; });
    pendingReleases.push(() => release(session(fallbackId)));
    return { result, release };
  };
  beforeEach(() => {
    jest.clearAllMocks();
    pendingReleases = [];
    requests = [];
    jest.mocked(playbackApi.getPlayInfo).mockReset();
    streamHlsPolicy.resetForTests();
    jest.spyOn(console, "log").mockImplementation(() => undefined);
    playbackStore.getState().actions.reset();
    displayedListeningPositionStore.getState().actions.clearAll();
    authStore.setState({ status: "authenticated", accessToken: "test-token", serverUrl: "https://example.com" });
    playbackStore.getState().actions.setSession({ libraryItemId: "book", bookTitle: "Book", sessionId: null,
      queue: [], durationMs: 7_200_000, chapterIndex: [] });
    playbackStore.getState().actions.setPosition({ positionMs: 180_000, trackPositionMs: 180_000 });
    playbackStore.getState().actions.setListeningIdentity({ ownerId: "listener" });
    service.cancelStreamRecovery();
    service.wantedPlayback = false;
    service.transportStale = false;
    service.temporaryPlaybackSession = null;
    engine = { load: jest.fn(async () => ({ positionMs: 180_000, loadId: "confirmed" })),
      play: jest.fn(async () => undefined), pause: jest.fn(async () => undefined),
      setRequestedPlaybackState: jest.fn(),
      unload: jest.fn(async () => undefined), waitForPlaying: jest.fn(async () => undefined),
      setRate: jest.fn(async () => undefined), getDebugSnapshot: jest.fn(() => null) };
    service.engine = engine;
    jest.spyOn(service, "canUseServer").mockReturnValue(true);
    jest.spyOn(service, "resolveDownloadedSession").mockReturnValue(null);
    jest.spyOn(service, "startFreshServerProgressFetch").mockReturnValue(null);
    jest.spyOn(service, "runPlaybackFollowUp").mockImplementation(() => undefined);
    jest.mocked(playbackApi.getPlayInfo).mockResolvedValue(session("stream-one") as any);
  });
  afterEach(async () => {
    pendingReleases.forEach((release) => release());
    await Promise.allSettled(requests);
    service.cancelStreamRecovery();
    service.finishPlaybackAttempt();
    clearReliableTimer(service.playbackControlIntentClearTimeout);
    jest.restoreAllMocks();
  });

  const until = async (condition: () => boolean) => {
    for (let i = 0; i < 100 && !condition(); i++) await Promise.resolve();
    expect(condition()).toBe(true);
  };

  const seedLoaded = (state: "playing" | "paused") => {
    playbackStore.getState().actions.setSession({ libraryItemId: "book", bookTitle: "Book", sessionId: "loaded-session",
      queue: [{ id: "loaded-track", libraryItemId: "book", sessionId: "loaded-session", trackIndex: 0,
        title: "Book", durationMs: 7_200_000, startOffsetMs: 0, source: { uri: "https://example.com/loaded-audio.mp3" } }],
      durationMs: 7_200_000, chapterIndex: [] });
    playbackStore.getState().actions.setPosition({ positionMs: 180_000, trackPositionMs: 180_000 });
    playbackStore.getState().actions.setPlaybackState(state);
    playbackStore.getState().actions.setRequestedPlaybackState(state);
  };

  it.each(["playing", "paused"] as const)("reuses a silent startup restore while taps finish with %s requested", async (finalState) => {
    const pending = metadata("restored-stream");
    jest.mocked(playbackApi.getPlayInfo).mockReturnValueOnce(pending.result);
    const restoring = track(playerService.loadBook("book", { autoPlay: false, suppressErrorState: true }));
    await until(() => jest.mocked(playbackApi.getPlayInfo).mock.calls.length === 1);
    await playerService.requestPlay();
    await playerService.requestPause();
    if (finalState === "playing") await playerService.requestPlay();
    pending.release(session("restored-stream"));
    await restoring;
    expect(playbackApi.getPlayInfo).toHaveBeenCalledTimes(1);
    expect(engine.load).toHaveBeenCalledTimes(1);
    expect(engine.play).toHaveBeenCalledTimes(finalState === "playing" ? 1 : 0);
    expect(playbackStore.getState()).toMatchObject({ requestedPlaybackState: finalState,
      isPreparingPlayback: false, positionMs: 180_000, error: null });
  });

  it("a user request during silent startup restore makes later failure visible", async () => {
    const pending = metadata("restored-stream");
    jest.mocked(playbackApi.getPlayInfo).mockReturnValueOnce(pending.result);
    engine.load.mockRejectedValueOnce(new Error("audio unavailable"));
    const restoring = track(playerService.loadBook("book", { autoPlay: false, suppressErrorState: true }));
    await until(() => jest.mocked(playbackApi.getPlayInfo).mock.calls.length === 1);
    await playerService.requestPlay();
    await playerService.requestPause();
    const failure = expect(restoring).rejects.toMatchObject({ suppressPlaybackPopup: true });
    pending.release(session("restored-stream"));
    await failure;
    expect(playbackStore.getState()).toMatchObject({ requestedPlaybackState: "paused", playbackState: "error",
      isPreparingPlayback: false, positionMs: 180_000, queue: [], error: expect.any(String) });
  });

  it("fallback from unusable downloaded audio to streaming preserves a newer Pause", async () => {
    seedLoaded("paused");
    const loaded = playbackStore.getState();
    jest.mocked(service.resolveDownloadedSession).mockReturnValueOnce({ libraryItemId: "book", bookTitle: "Book",
      sessionId: "local-session", queue: loaded.queue.map((track) => ({ ...track, source: { uri: "file:///unusable.mp3", isLocal: true } })),
      durationMs: loaded.durationMs, chapterIndex: [] });
    let fail!: () => void;
    engine.load.mockImplementationOnce(() => new Promise((_, reject) => {
      fail = () => reject(new Error("local audio unavailable"));
      pendingReleases.push(fail);
    }));
    const preparing = track(playerService.loadBook("book", { autoPlay: true }));
    await until(() => Boolean(fail));
    await playerService.requestPause();
    fail();
    await preparing;
    expect(playbackApi.getPlayInfo).toHaveBeenCalledTimes(1);
    expect(engine.load).toHaveBeenCalledTimes(2);
    expect(engine.play).not.toHaveBeenCalled();
    expect(playbackStore.getState()).toMatchObject({ requestedPlaybackState: "paused", isPreparingPlayback: false,
      positionMs: 180_000, error: null });
  });

  it("Play overtaking an unfinished Pause reasserts native playback even while the old audible state says playing", async () => {
    seedLoaded("playing");
    let release!: () => void;
    engine.pause.mockImplementationOnce(() => new Promise<void>((resolve) => {
      release = resolve;
      pendingReleases.push(resolve);
    }));
    const pausing = track(playerService.requestPause());
    const playing = track(playerService.requestPlay());
    await playing;
    release();
    await pausing;
    expect(engine.play).toHaveBeenCalledTimes(1);
    expect(playbackStore.getState()).toMatchObject({ playbackState: "playing", requestedPlaybackState: "playing", positionMs: 180_000 });
    expect(playbackApi.getPlayInfo).not.toHaveBeenCalled();
  });

  it("Pause overtaking an unfinished Play prevents delayed confirmation from restoring playing", async () => {
    seedLoaded("paused");
    let release!: () => void;
    engine.waitForPlaying.mockImplementationOnce(() => new Promise<void>((resolve) => {
      release = resolve;
      pendingReleases.push(resolve);
    }));
    const playing = track(playerService.requestPlay());
    await until(() => Boolean(release));
    await playerService.requestPause();
    release();
    await playing;
    expect(playbackStore.getState()).toMatchObject({ playbackState: "paused", requestedPlaybackState: "paused", positionMs: 180_000, error: null });
    expect(engine.load).not.toHaveBeenCalled();
    expect(playbackApi.getPlayInfo).not.toHaveBeenCalled();
  });

  it("a duplicate explicit Play shares the outstanding transition without repeating native commands", async () => {
    seedLoaded("paused");
    let release!: () => void;
    engine.waitForPlaying.mockImplementationOnce(() => new Promise<void>((resolve) => {
      release = resolve;
      pendingReleases.push(resolve);
    }));
    const playing = track(playerService.requestPlay());
    await until(() => Boolean(release));
    const duplicate = await playerService.requestPlay();
    expect(duplicate).toMatchObject({ status: "accepted", intentId: playbackStore.getState().playbackControlIntent?.id });
    release();
    await playing;
    expect(engine.play).toHaveBeenCalledTimes(1);
    expect(engine.setRequestedPlaybackState).toHaveBeenCalledTimes(1);
    expect(playbackStore.getState().requestedPlaybackState).toBe("playing");
  });

  it("finishes preparation silently when Pause arrives before metadata", async () => {
    let release!: (value: any) => void;
    jest.mocked(playbackApi.getPlayInfo).mockImplementationOnce(() => {
      const held = metadata("cleanup-session");
      release = held.release;
      return held.result;
    });
    const preparing = track(playerService.requestPlay());
    await until(() => Boolean(release));
    await playerService.requestPause();
    expect(playbackStore.getState()).toMatchObject({ requestedPlaybackState: "paused", isPreparingPlayback: true });
    release(session("prepared-silent"));
    await preparing;
    expect(playbackApi.getPlayInfo).toHaveBeenCalledTimes(1);
    expect(engine.load).toHaveBeenCalledTimes(1);
    expect(engine.play).not.toHaveBeenCalled();
    expect(playbackStore.getState()).toMatchObject({ playbackState: "paused", isPreparingPlayback: false, positionMs: 180_000 });
    expect(playbackStore.getState().queue).toHaveLength(1);
  });

  it("system Play gets a fresh source for an unloaded stream and a later system Pause preserves silent preparation", async () => {
    let release!: (value: any) => void;
    jest.mocked(playbackApi.getPlayInfo).mockImplementationOnce(() => {
      const held = metadata("remote-retry");
      release = held.release;
      return held.result;
    });
    playbackStore.getState().actions.setPlaybackState("error");
    playbackStore.getState().actions.setRequestedPlaybackState("paused");
    const playing = track(service.handleNativePlaybackRequest("playing"));
    await until(() => Boolean(release));
    await service.handleNativePlaybackRequest("paused");
    expect(playbackStore.getState()).toMatchObject({ requestedPlaybackState: "paused", isPreparingPlayback: true });
    expect(engine.setRequestedPlaybackState).not.toHaveBeenCalled();
    release(session("remote-retry"));
    await playing;
    expect(playbackApi.getPlayInfo).toHaveBeenCalledTimes(1);
    expect(engine.load).toHaveBeenCalledTimes(1);
    expect(engine.play).not.toHaveBeenCalled();
    expect(playbackStore.getState()).toMatchObject({ playbackState: "paused", requestedPlaybackState: "paused", positionMs: 180_000 });
  });

  it("Play/Pause/Play/Pause shares preparation and applies only the final silent outcome", async () => {
    let release!: (value: any) => void;
    jest.mocked(playbackApi.getPlayInfo).mockImplementationOnce(() => {
      const held = metadata("cleanup-session");
      release = held.release;
      return held.result;
    });
    const preparing = track(playerService.requestPlay());
    await until(() => Boolean(release));
    const pause = track(playerService.requestPause());
    const play = track(playerService.requestPlay());
    const finalPause = track(playerService.requestPause());
    expect(playbackStore.getState().requestedPlaybackState).toBe("paused");
    release(session("rapid-silent"));
    await Promise.all([preparing, pause, play, finalPause]);
    expect(playbackApi.getPlayInfo).toHaveBeenCalledTimes(1);
    expect(engine.load).toHaveBeenCalledTimes(1);
    expect(engine.play).not.toHaveBeenCalled();
    expect(playbackStore.getState()).toMatchObject({ playbackState: "paused", requestedPlaybackState: "paused", positionMs: 180_000 });
  });

  it("Play/Pause/Play reuses pending metadata and plays from confirmed progress", async () => {
    let release!: (value: any) => void;
    jest.mocked(playbackApi.getPlayInfo).mockImplementationOnce(() => {
      const held = metadata("cleanup-session");
      release = held.release;
      return held.result;
    });
    const preparing = track(playerService.requestPlay());
    await until(() => Boolean(release));
    const pause = track(playerService.requestPause());
    const play = track(playerService.requestPlay());
    expect(playbackStore.getState().requestedPlaybackState).toBe("playing");
    release(session("rapid-play"));
    await Promise.all([preparing, pause, play]);
    expect(playbackApi.getPlayInfo).toHaveBeenCalledTimes(1);
    expect(engine.load).toHaveBeenCalledTimes(1);
    expect(engine.play).toHaveBeenCalledTimes(1);
    expect(playbackStore.getState()).toMatchObject({ playbackState: "playing", requestedPlaybackState: "playing", positionMs: 180_000 });
  });

  it("a late metadata response cannot replace the subsequently selected book", async () => {
    let oldMetadata!: (value: any) => void;
    let newMetadata!: (value: any) => void;
    jest.mocked(playbackApi.getPlayInfo)
      .mockImplementationOnce(() => {
        const held = metadata("abandoned-session");
        oldMetadata = held.release;
        return held.result;
      })
      .mockImplementationOnce(() => {
        const held = metadata("new-book-session");
        newMetadata = held.release;
        return held.result;
      });
    const oldRequest = track(playerService.requestPlay()).catch((error) => error);
    await until(() => Boolean(oldMetadata));
    const newRequest = track(playerService.requestStart("other-book"));
    await until(() => Boolean(newMetadata));
    newMetadata(session("new-book-session", "other-book"));
    await newRequest;
    oldMetadata(session("abandoned-session"));
    await oldRequest;
    await until(() => jest.mocked(sessionsApi.closeSession).mock.calls.some(([id]) => id === "abandoned-session"));
    expect(playbackStore.getState()).toMatchObject({ libraryItemId: "other-book", playbackState: "playing", requestedPlaybackState: "playing" });
    expect(engine.load).toHaveBeenCalledTimes(1);
    expect(engine.load.mock.calls[0][0].libraryItemId).toBe("other-book");
    expect(engine.play).toHaveBeenCalledTimes(1);
  });

  it("selecting the loaded book replaces a different pending preparation", async () => {
    seedLoaded("playing");
    const pending = metadata("abandoned-other-book");
    jest.mocked(playbackApi.getPlayInfo).mockReturnValueOnce(pending.result);
    const other = track(playerService.requestStart("other-book")).catch((error) => error);
    await until(() => jest.mocked(playbackApi.getPlayInfo).mock.calls.length === 1);
    await playerService.requestStart("book");
    pending.release(session("abandoned-other-book", "other-book"));
    await other;
    expect(playbackStore.getState()).toMatchObject({ libraryItemId: "book", requestedPlaybackState: "playing", playbackState: "playing" });
    expect(engine.load).toHaveBeenCalledTimes(1);
    expect(engine.load.mock.calls[0][0].libraryItemId).toBe("book");
    expect(engine.play).toHaveBeenCalledTimes(1);
  });

  it("an outgoing stalled stream cannot recover over replacement metadata", async () => {
    seedLoaded("playing");
    const pending = metadata("replacement-session");
    jest.mocked(playbackApi.getPlayInfo).mockReturnValueOnce(pending.result);
    const replacing = track(playerService.requestStart("other-book"));
    await until(() => jest.mocked(playbackApi.getPlayInfo).mock.calls.length === 1);
    await service.recoverStream();
    expect(playbackApi.getPlayInfo).toHaveBeenCalledTimes(1);
    pending.release(session("replacement-session", "other-book"));
    await replacing;
    expect(playbackStore.getState()).toMatchObject({ libraryItemId: "other-book", requestedPlaybackState: "playing", playbackState: "playing" });
    expect(engine.load).toHaveBeenCalledTimes(1);
    expect(engine.load.mock.calls[0][0].libraryItemId).toBe("other-book");
  });

  it("failure after Pause keeps a persistent error and marks it to suppress a popup", async () => {
    let release!: (value: any) => void;
    jest.mocked(playbackApi.getPlayInfo).mockImplementationOnce(() => {
      const held = metadata("cleanup-session");
      release = held.release;
      return held.result;
    });
    engine.load.mockRejectedValueOnce(new Error("audio unavailable"));
    const preparing = track(playerService.requestPlay());
    const failure = expect(preparing).rejects.toMatchObject({ suppressPlaybackPopup: true });
    await until(() => Boolean(release));
    await playerService.requestPause();
    release(session("failed-silent"));
    await failure;
    expect(playbackStore.getState()).toMatchObject({ playbackState: "error", requestedPlaybackState: "paused", isPreparingPlayback: false, positionMs: 180_000, queue: [], error: expect.any(String) });
    expect(engine.play).not.toHaveBeenCalled();
  });

  it("failed metadata for a newly selected book retains that target and stops the outgoing transport", async () => {
    playbackStore.getState().actions.setSession({ libraryItemId: "book", bookTitle: "Book", sessionId: "old-active-session",
      queue: [{ id: "old-track", libraryItemId: "book", sessionId: "old-active-session", trackIndex: 0,
        title: "Book", durationMs: 7_200_000, startOffsetMs: 0, source: { uri: "https://example.com/old-audio.mp3" } }],
      durationMs: 7_200_000, chapterIndex: [] });
    playbackStore.getState().actions.setPosition({ positionMs: 180_000, trackPositionMs: 180_000 });
    playbackStore.getState().actions.setPlaybackState("playing");
    playbackStore.getState().actions.setRequestedPlaybackState("playing");
    jest.mocked(playbackApi.getPlayInfo).mockRejectedValueOnce(new Error("metadata unavailable"));
    await expect(playerService.requestStart("metadata-missing-book")).rejects.toMatchObject({ name: "StreamedPlaybackStartFailureError" });
    expect(playbackStore.getState()).toMatchObject({ libraryItemId: "metadata-missing-book", requestedPlaybackState: "paused",
      queue: [], playbackState: "error", isPreparingPlayback: false, positionMs: 0, error: expect.any(String) });
    expect(engine.unload).toHaveBeenCalledWith({ keepNowPlaying: true });
    expect(engine.play).not.toHaveBeenCalled();
  });

  it("can go back to the loaded book, paused, when a start fails before replacing it", async () => {
    seedLoaded("playing");
    jest.mocked(playbackApi.getPlayInfo).mockRejectedValueOnce(new Error("metadata unavailable"));
    await expect(playerService.requestStart("other-book", { keepLoadedOnFailure: true })).rejects.toThrow();
    expect(playbackStore.getState()).toMatchObject({ libraryItemId: "book", sessionId: "loaded-session", positionMs: 180_000,
      playbackState: "paused", requestedPlaybackState: "paused", isPreparingPlayback: false, error: null });
    expect(engine.setRequestedPlaybackState).toHaveBeenLastCalledWith("paused", "book");
    expect(engine.unload).not.toHaveBeenCalled();
    await until(() => !playbackStore.getState().playbackControlIntent);
    await playerService.requestPlay();
    expect(engine.load).not.toHaveBeenCalled();
    expect(playbackStore.getState()).toMatchObject({ libraryItemId: "book", playbackState: "playing" });
  });

  it.each([
    ["an account switch", () => playerService.endActivePlaybackForLogout()],
    ["a library switch", () => playerService.endActivePlaybackForLibrarySwitch()],
    ["closing the book", () => playerService.stop()],
  ])("takes the book off the car's Now Playing after %s", async (_name, close) => {
    seedLoaded("paused");
    await close();
    expect(engine.unload.mock.calls).toEqual([[{ closed: true }]]);
    expect(playbackStore.getState().libraryItemId).toBeNull();
  });

  it("takes a book that never loaded off the car's Now Playing after an account switch", async () => {
    playbackStore.getState().actions.resetAfterFailedStart({ libraryItemId: "book", bookTitle: "Book",
      positionMs: 180_000, rate: 1, error: "offline" });
    await playerService.endActivePlaybackForLogout();
    expect(engine.unload.mock.calls).toEqual([[{ closed: true }]]);
  });

  it.each([
    { name: "takes a deleted imported audiobook off", libraryItemId: "imp_book", options: { closed: true } },
    { name: "keeps a book that will stream after its download is deleted on", libraryItemId: "book", options: undefined },
  ])("$name the car's Now Playing", async ({ libraryItemId, options }) => {
    playbackStore.getState().actions.setSession({ libraryItemId, bookTitle: "Book", sessionId: "local",
      queue: [{ id: "local-track", libraryItemId, sessionId: "local", trackIndex: 0, title: "Book",
        durationMs: 7_200_000, startOffsetMs: 0, source: { uri: "file:///book.mp3", isLocal: true } }],
      durationMs: 7_200_000, chapterIndex: [] });
    playbackStore.getState().actions.setPlaybackState("paused");
    await playerService.prepareForDownloadedBookDeletion(libraryItemId);
    expect(engine.unload.mock.calls).toEqual([[options]]);
  });

  it("keeps the book tapped in the car on Now Playing while it replaces another", async () => {
    seedLoaded("playing");
    await playerService.requestStart("other-book");
    expect(engine.load).toHaveBeenCalled();
    expect(engine.unload).not.toHaveBeenCalledWith({ closed: true });
  });

  it("Play in the car reloads the kept book when its own stream failed too", async () => {
    seedLoaded("playing");
    service.recoveryFailedEpoch = -1;
    jest.mocked(playbackApi.getPlayInfo).mockRejectedValueOnce(new Error("metadata unavailable"));
    await expect(playerService.requestStart("other-book", { keepLoadedOnFailure: true })).rejects.toThrow();
    engine.getPlaybackSnapshot = jest.fn(async () => ({ state: "ERROR", reason: "item-failed" }));
    await service.handleNativePlaybackRequest("playing");
    expect(playbackApi.getPlayInfo).toHaveBeenLastCalledWith("book", expect.anything());
    expect(engine.load).toHaveBeenCalledTimes(1);
    expect(engine.load.mock.calls[0][1].initialPositionMs).toBe(180_000);
    expect(playbackStore.getState()).toMatchObject({ libraryItemId: "book", playbackState: "playing",
      requestedPlaybackState: "playing", positionMs: 180_000, playbackControlIntent: null });
  });

  it("tells the car when Play cannot bring back a dead stream", async () => {
    seedLoaded("paused");
    service.recoveryFailedEpoch = -1;
    engine.getPlaybackSnapshot = jest.fn(async () => ({ state: "ERROR", reason: "item-failed" }));
    const failed: unknown[] = [];
    playerService.observeNativeStarts((target, start) => void start.catch(() => failed.push(target)));
    jest.mocked(playbackApi.getPlayInfo).mockRejectedValue(new Error("offline"));
    await service.handleNativePlaybackRequest("playing");
    await until(() => failed.length > 0);
    expect(failed).toEqual([{ libraryItemId: "book", episodeId: null }]);
  });

  it.each([
    ["a healthy paused player", { state: "PAUSED", reason: "user-pause" }],
    ["a failed position save", { state: "ERROR", reason: "position-save-failed" }],
  ])("system Play does not reload the stream after %s", async (_name, snapshot) => {
    seedLoaded("paused");
    service.recoveryFailedEpoch = -1;
    engine.getPlaybackSnapshot = jest.fn(async () => snapshot);
    await service.handleNativePlaybackRequest("playing");
    expect(playbackApi.getPlayInfo).not.toHaveBeenCalled();
    expect(engine.load).not.toHaveBeenCalled();
  });

  it("keeps the failed book selected when an earlier start already abandoned the loaded one", async () => {
    seedLoaded("playing");
    const pending = metadata("abandoned-session");
    jest.mocked(playbackApi.getPlayInfo).mockReturnValueOnce(pending.result)
      .mockRejectedValueOnce(new Error("metadata unavailable"));
    const first = track(playerService.requestStart("first-book", { keepLoadedOnFailure: true })).catch((error) => error);
    await until(() => jest.mocked(playbackApi.getPlayInfo).mock.calls.length === 1);
    await expect(playerService.requestStart("second-book", { keepLoadedOnFailure: true })).rejects.toThrow();
    await first;
    expect(playbackStore.getState()).toMatchObject({ libraryItemId: "second-book", queue: [], playbackState: "error" });
  });

  it("reports missing audio after metadata succeeds and retries with a fresh source at saved progress", async () => {
    engine.load.mockRejectedValueOnce(new Error("Audio request failed"));
    await expect(playerService.requestPlay()).rejects.toMatchObject({ name: "StreamedPlaybackStartFailureError" });
    expect(playbackStore.getState()).toMatchObject({ libraryItemId: "book", positionMs: 180_000,
      playbackState: "error", queue: [], playbackControlIntent: null });
    expect(sessionsApi.closeSession).toHaveBeenCalledWith("stream-one");
    jest.mocked(playbackApi.getPlayInfo).mockResolvedValue(session("stream-two") as any);

    await playerService.requestPlay();
    expect(playbackApi.getPlayInfo).toHaveBeenCalledTimes(2);
    expect(engine.load.mock.calls[1][0].source.uri).toContain("/session/stream-two/audio.mp3");
    expect(engine.load.mock.calls[1][1].initialPositionMs).toBe(180_000);
    expect(playbackStore.getState()).toMatchObject({ positionMs: 180_000, playbackState: "playing", playbackControlIntent: null });
  });

  it("leaves failed paused startup restoration unloaded and retains the saved pointer and position", async () => {
    engine.load.mockRejectedValueOnce(new Error("Audio request failed"));
    await playerService.loadBook("book", { autoPlay: false, suppressErrorState: true });
    expect(playbackStore.getState()).toMatchObject({ libraryItemId: "book", positionMs: 180_000,
      playbackState: "idle", queue: [], error: null });
    expect(engine.play).not.toHaveBeenCalled();
  });

  describe("a start whose audio is playing but not yet confirmed", () => {
    let confirm!: () => void;
    let fail!: (error: Error) => void;
    beforeEach(() => {
      confirm = undefined as never;
      engine.load.mockResolvedValue({ positionMs: 180_000, loadId: "confirmed", nativeState: "PLAYING" });
      engine.waitForPlaying.mockImplementationOnce(() => new Promise<void>((resolve, reject) => {
        confirm = resolve;
        fail = reject;
        pendingReleases.push(resolve);
      }));
    });
    const status = (state: "PLAYING" | "PAUSED") => service.handleStatus({ trackId: null, positionMs: 180_000,
      durationMs: 7_200_000, state, isPlaying: state === "PLAYING", didJustFinish: false });

    it("shows playing at once and still waits for the movement check", async () => {
      const starting = track(playerService.requestPlay());
      await until(() => Boolean(confirm));
      expect(playbackStore.getState()).toMatchObject({ playbackState: "playing", isPreparingPlayback: true });
      confirm();
      await starting;
      expect(engine.play).not.toHaveBeenCalled();
      expect(engine.waitForPlaying).toHaveBeenCalledTimes(1);
      expect(playbackStore.getState()).toMatchObject({ playbackState: "playing", isPreparingPlayback: false });
    });

    it("ends paused when Pause arrives before confirmation, without recording an interruption", async () => {
      const interrupted = jest.spyOn(service, "recordListeningInterruptionForState");
      const sync = jest.spyOn(service, "syncPauseLikeProgress");
      const starting = track(playerService.requestPlay());
      await until(() => Boolean(confirm));
      await playerService.requestPause();
      await status("PAUSED");
      await starting;
      expect(playbackStore.getState()).toMatchObject({ playbackState: "paused", requestedPlaybackState: "paused",
        isPreparingPlayback: false, error: null });
      expect(interrupted).not.toHaveBeenCalled();
      expect(sync).not.toHaveBeenCalled();
    });

    it("ends paused even when native sends no Pause status", async () => {
      const starting = track(playerService.requestPlay());
      await until(() => Boolean(confirm));
      await playerService.requestPause();
      await starting;
      expect(playbackStore.getState()).toMatchObject({ playbackState: "paused", isPreparingPlayback: false });
    });

    it("stops showing playing when the audio never moves", async () => {
      engine.waitForPlaying.mockRejectedValue(new Error("Timed out waiting for native playback movement"));
      const starting = track(playerService.requestPlay());
      await until(() => Boolean(confirm));
      fail(new Error("Timed out waiting for native playback movement"));
      await expect(starting).rejects.toThrow();
      expect(playbackStore.getState()).toMatchObject({ playbackState: "error", isPreparingPlayback: false,
        queue: [], positionMs: 180_000 });
    });

    it("stops showing playing when a recovery attempt fails", async () => {
      seedRecovery();
      engine.waitForPlaying.mockRejectedValue(new Error("Timed out waiting for native playback movement"));
      const recovering = track(playerService.loadBook("book", { autoPlay: true },
        { recoveryEpoch: service.playbackActionEpoch } as any));
      await until(() => Boolean(confirm));
      fail(new Error("Timed out waiting for native playback movement"));
      await expect(recovering).rejects.toThrow();
      expect(playbackStore.getState().playbackState).toBe("paused");
    });
  });

  const seedRecovery = () => {
    playbackStore.getState().actions.setSession({ libraryItemId: "book", bookTitle: "Book", sessionId: "stream-one",
      queue: [{ id: "track", libraryItemId: "book", sessionId: "stream-one", trackIndex: 0,
        title: "Book", durationMs: 7_200_000, startOffsetMs: 0, source: { uri: "https://example.com/audio.mp3" } }],
      durationMs: 7_200_000, chapterIndex: [] });
    playbackStore.getState().actions.setPosition({ positionMs: 180_000, trackPositionMs: 180_000 });
    playbackStore.getState().actions.setPlaybackState("loading");
    service.streamRecoveryInFlight = false;
    service.recoveryFailedEpoch = -1;
    service.wantedPlayback = true;
    playbackStore.getState().actions.setRequestedPlaybackState("playing");
  };

  it("stops automatic recovery on storage failure and preserves its distinct message", async () => {
    seedRecovery();
    const load = jest.spyOn(service, "loadBook").mockRejectedValue(new PlaybackStorageFailureError());
    const refresh = jest.spyOn(authStore.getState().actions, "refreshSession").mockResolvedValue(null);
    await service.recoverStream();
    expect(load).toHaveBeenCalledTimes(1);
    expect(refresh).not.toHaveBeenCalled();
    expect(playbackStore.getState()).toMatchObject({ playbackState: "paused", positionMs: 180_000,
      error: expect.stringContaining("save your listening position") });
  });

  it("a superseded recovery cleanup cannot overwrite a newer playing assignment", async () => {
    seedRecovery();
    jest.spyOn(service, "loadBook").mockRejectedValue(new Error("offline"));
    jest.spyOn(authStore.getState().actions, "refreshSession").mockResolvedValue(null);
    let release!: () => void;
    engine.pause.mockImplementation(() => new Promise<void>((resolve) => { release = resolve; }));
    const recovery = service.recoverStream();
    for (let i = 0; i < 40 && !engine.pause.mock.calls.length; i++) await Promise.resolve();
    expect(engine.pause).toHaveBeenCalledTimes(1);
    service.cancelStreamRecovery();
    playbackStore.getState().actions.setPlaybackState("playing");
    release();
    await recovery;
    expect(playbackStore.getState()).toMatchObject({ playbackState: "playing", error: null, positionMs: 180_000 });
    expect(engine.unload).not.toHaveBeenCalled();
  });

  it("clears a stale serverConnectionStatus='unreachable' latch on explicit user Play while online", async () => {
    jest.spyOn(service, "canUseServer").mockRestore();
    authStore.setState({
      status: "authenticated",
      isOnline: true,
      serverConnectionStatus: "unreachable",
      accessToken: "test-token",
      serverUrl: "https://example.com",
    });

    await playerService.requestStart("book");

    expect(authStore.getState().serverConnectionStatus).toBe("unknown");
    expect(playbackApi.getPlayInfo).toHaveBeenCalledTimes(1);
    expect(playbackStore.getState()).toMatchObject({ playbackState: "playing", error: null });
  });

  it("aborts a timed-out fresh server progress fetch so it cannot linger or mark the server unreachable", async () => {
    jest.useFakeTimers();
    try {
      const { meApi } = require("../api/me-api");
      jest.spyOn(service, "startFreshServerProgressFetch").mockRestore();
      let capturedSignal: AbortSignal | undefined;
      jest.spyOn(meApi, "getProgress").mockImplementation((_itemId: string, options?: RequestInit) => {
        capturedSignal = options?.signal ?? undefined;
        return new Promise(() => undefined);
      });

      const loadPromise = track(playerService.loadBook("book", { autoPlay: true }));
      for (let i = 0; i < 20 && !capturedSignal; i++) await Promise.resolve();
      expect(capturedSignal).toBeDefined();
      expect(capturedSignal?.aborted).toBe(false);

      await jest.advanceTimersByTimeAsync(400);
      await loadPromise;

      expect(capturedSignal?.aborted).toBe(true);
      expect(playbackStore.getState()).toMatchObject({ playbackState: "playing", error: null });
    } finally {
      jest.useRealTimers();
    }
  });

  it("falls back to HLS (forceTranscode) when DirectPlay does not become ready within 12s", async () => {
    jest.useFakeTimers();
    try {
      const directSession = {
        ...session("direct-1"),
        playMethod: 0,
        currentTime: 180,
        audioTracks: [
          { index: 1, duration: 7200, startOffset: 0, contentUrl: "/session/direct-1/book.m4b", mimeType: "audio/mp4" },
        ],
      };
      const hlsSession = {
        ...session("hls-2"),
        playMethod: 2,
        currentTime: 180,
        audioTracks: [
          { index: 1, duration: 7200, startOffset: 0, contentUrl: "/session/hls-2/output.m3u8", mimeType: "application/vnd.apple.mpegurl" },
        ],
      };
      jest.mocked(playbackApi.getPlayInfo)
        .mockResolvedValueOnce(directSession as any)
        .mockResolvedValueOnce(hlsSession as any);

      engine.load
        .mockImplementationOnce(() => new Promise(() => undefined))
        .mockResolvedValueOnce({ positionMs: 180_000, loadId: "hls-confirmed", nativeState: "PLAYING" });

      const request = playerService.requestStart("book");
      await jest.advanceTimersByTimeAsync(12_000);
      await request;

      expect(playbackApi.getPlayInfo).toHaveBeenCalledTimes(2);
      expect(playbackApi.getPlayInfo).toHaveBeenNthCalledWith(
        2,
        "book",
        expect.objectContaining({ forceTranscode: true }),
      );
      expect(engine.unload).toHaveBeenCalledTimes(1);
      expect(sessionsApi.closeSession).toHaveBeenCalledWith("direct-1");
      expect(playbackStore.getState()).toMatchObject({
        playbackState: "playing",
        sessionId: "hls-2",
        error: null,
      });
    } finally {
      jest.useRealTimers();
    }
  });

  it("falls back to HLS (forceTranscode) when DirectPlay fails with a media/decode error", async () => {
    const directSession = {
      ...session("direct-err"),
      playMethod: 0,
      currentTime: 60,
      audioTracks: [
        { index: 1, duration: 7200, startOffset: 0, contentUrl: "/session/direct-err/book.m4b", mimeType: "audio/mp4" },
      ],
    };
    const hlsSession = {
      ...session("hls-recovered"),
      playMethod: 2,
      currentTime: 60,
      audioTracks: [
        { index: 1, duration: 7200, startOffset: 0, contentUrl: "/session/hls-recovered/output.m3u8", mimeType: "application/vnd.apple.mpegurl" },
      ],
    };
    jest.mocked(playbackApi.getPlayInfo)
      .mockResolvedValueOnce(directSession as any)
      .mockResolvedValueOnce(hlsSession as any);

    engine.load
      .mockRejectedValueOnce(new Error("Player item failed (AVFoundationErrorDomain -11828): Cannot Open"))
      .mockResolvedValueOnce({ positionMs: 60_000, loadId: "hls-ok", nativeState: "PLAYING" });

    await playerService.requestStart("book");

    expect(playbackApi.getPlayInfo).toHaveBeenCalledTimes(2);
    expect(playbackApi.getPlayInfo).toHaveBeenNthCalledWith(
      2,
      "book",
      expect.objectContaining({ forceTranscode: true }),
    );
    expect(sessionsApi.closeSession).toHaveBeenCalledWith("direct-err");
    expect(playbackStore.getState()).toMatchObject({
      playbackState: "playing",
      sessionId: "hls-recovered",
      error: null,
    });
  });

  it("uses streamed session.currentTime without firing a competing meApi.getProgress request", async () => {
    const { meApi } = require("../api/me-api");
    jest.spyOn(service, "startFreshServerProgressFetch").mockRestore();
    const getProgressSpy = jest.spyOn(meApi, "getProgress").mockResolvedValue({
      currentTime: 999,
      duration: 7200,
      isFinished: false,
      lastUpdate: Date.now(),
    });
    jest.mocked(playbackApi.getPlayInfo).mockResolvedValueOnce({
      ...session("stream-progress"),
      playMethod: 0,
      currentTime: 420,
      updatedAt: Date.now(),
    } as any);

    await playerService.requestStart("book");

    expect(getProgressSpy).not.toHaveBeenCalled();
    expect(engine.load).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ initialPositionMs: 420_000 }),
    );
    expect(playbackStore.getState()).toMatchObject({ playbackState: "playing", error: null });
  });

  it.each([["book", null], ["podcast episode", "episode"]])(
    "reloads a %s at the server's position, not the one its reused session was opened with",
    async (_name, episodeId) => {
      const { meApi } = require("../api/me-api");
      jest.spyOn(service, "startFreshServerProgressFetch").mockRestore();
      const progress = { currentTime: 503, duration: 7200, isFinished: false, lastUpdate: Date.now() };
      const getProgress = jest.spyOn(meApi, episodeId ? "getEpisodeProgress" : "getProgress")
        .mockResolvedValue(progress);
      playbackStore.getState().actions.reset();
      const opened = { ...session("open-session"), playMethod: 0, currentTime: 1000, updatedAt: Date.now() };
      playbackStore.getState().actions.setSession({ libraryItemId: "book", episodeId, bookTitle: "Book",
        sessionId: "open-session", queue: [], durationMs: 7_200_000, chapterIndex: [] });
      service.rememberActiveStreamSession(opened, {
        libraryItemId: "book", episodeId, ownerId: "listener", serverUrl: "https://example.com" });

      if (episodeId) await playerService.loadEpisode("book", episodeId, { autoPlay: true });
      else await playerService.loadBook("book", { autoPlay: true });

      expect(playbackApi.getPlayInfo).not.toHaveBeenCalled();
      expect(getProgress).toHaveBeenCalledTimes(1);
      expect(engine.load).toHaveBeenCalledWith(expect.anything(),
        expect.objectContaining({ initialPositionMs: 503_000 }));
    },
  );

  it.each([
    ["a book from the current position", null, false, 0],
    ["an episode from its saved position", "episode", true, 0],
    ["an episode from the server when the device has no saved position", "episode", false, 1],
  ])("recovers %s when reusing a session", async (_name, episodeId, hasSavedPosition, progressRequests) => {
    const { meApi } = require("../api/me-api");
    jest.spyOn(service, "startFreshServerProgressFetch").mockRestore();
    const getProgress = jest.spyOn(meApi, episodeId ? "getEpisodeProgress" : "getProgress")
      .mockResolvedValue({ currentTime: 503, duration: 7200, isFinished: false, lastUpdate: Date.now() });
    const readNativeResume = jest.spyOn(service, "readNativeResume").mockResolvedValue(hasSavedPosition
      ? { positionMs: 503_000, durationMs: 7_200_000, positionRevision: 1, sequence: 5, syncedThroughSequence: 5, isFinished: false }
      : null);
    try {
      const opened = { ...session("open-session"), playMethod: 0, currentTime: 1000, updatedAt: Date.now() };
      const { queue } = buildPlaybackQueue(opened as any);
      const actions = playbackStore.getState().actions;
      actions.reset();
      actions.setSession({ libraryItemId: "book", episodeId, bookTitle: "Book", sessionId: "open-session",
        queue, durationMs: 7_200_000, chapterIndex: [] });
      actions.setPosition({ positionMs: 503_000, trackPositionMs: 503_000 });
      actions.setPlaybackState("playing");
      actions.setRequestedPlaybackState("playing");
      service.wantedPlayback = true;
      service.transportStale = true;
      service.rememberActiveStreamSession(opened, {
        libraryItemId: "book", episodeId, ownerId: "listener", serverUrl: "https://example.com" });

      await service.recoverStream();

      expect(playbackApi.getPlayInfo).not.toHaveBeenCalled();
      expect(getProgress).toHaveBeenCalledTimes(progressRequests);
      expect(engine.load).toHaveBeenCalledTimes(1);
      expect(engine.load).toHaveBeenCalledWith(expect.anything(),
        expect.objectContaining({ initialPositionMs: 503_000 }));
    } finally {
      readNativeResume.mockRestore();
    }
  });

  it("reuses the active open stream session on transient recovery attempt 0 before opening a fresh one", async () => {
    const openSession = {
      ...session("reusable-session"),
      playMethod: 2,
      currentTime: 180,
      audioTracks: [
        { index: 1, duration: 7200, startOffset: 0, contentUrl: "/session/reusable-session/output.m3u8", mimeType: "application/vnd.apple.mpegurl" },
      ],
    };
    jest.mocked(playbackApi.getPlayInfo).mockResolvedValueOnce(openSession as any);

    await playerService.requestStart("book");
    expect(playbackApi.getPlayInfo).toHaveBeenCalledTimes(1);

    // Recovery knows where to resume, so it must not wait for a progress request.
    const fetchProgress = jest.mocked(service.startFreshServerProgressFetch);
    fetchProgress.mockClear();
    await service.recoverStream();

    expect(fetchProgress).not.toHaveBeenCalled();
    expect(playbackApi.getPlayInfo).toHaveBeenCalledTimes(1);
    expect(playbackStore.getState()).toMatchObject({
      playbackState: "playing",
      sessionId: "reusable-session",
      error: null,
    });
  });

  describe("recovery, file boundaries and lost network", () => {
    const FILE_MS = 3_600_000;
    const twoFiles = (id: string) => ({ ...session(id), playMethod: 0, audioTracks: [
      { index: 1, duration: 3600, startOffset: 0, contentUrl: `/session/${id}/1.mp3`, mimeType: "audio/mpeg" },
      { index: 2, duration: 3600, startOffset: 3600, contentUrl: `/session/${id}/2.mp3`, mimeType: "audio/mpeg" },
    ] });
    const hls = (id: string) => ({ ...session(id), playMethod: 2, audioTracks: [
      { index: 1, duration: 7200, startOffset: 0, contentUrl: `/session/${id}/output.m3u8`, mimeType: "application/vnd.apple.mpegurl" },
    ] });
    const remember = (value: any) => service.rememberActiveStreamSession(value, {
      libraryItemId: "book", episodeId: null, ownerId: "listener", serverUrl: "https://example.com" });
    const loadsAtRequestedPosition = () => engine.load.mockImplementation(async (file: any, options: any) => ({
      positionMs: options.initialPositionMs, loadId: file.id, nativeState: "PLAYING" }));
    const seedTwoFiles = (state: "playing" | "loading" | "paused" = "playing") => {
      const { queue } = buildPlaybackQueue(twoFiles("stream-one") as any);
      const actions = playbackStore.getState().actions;
      actions.setSession({ libraryItemId: "book", bookTitle: "Book", sessionId: "stream-one", queue,
        durationMs: 2 * FILE_MS, chapterIndex: [] });
      actions.setCurrentTrack(0, FILE_MS);
      actions.setPosition({ positionMs: FILE_MS - 500, trackPositionMs: FILE_MS - 500 });
      actions.setPlaybackState(state);
      actions.setRequestedPlaybackState(state === "paused" ? "paused" : "playing");
      service.wantedPlayback = state !== "paused";
      service.streamRecoveryInFlight = false;
      service.recoveryFailedEpoch = -1;
      service.transportStale = false;
      service.trackEndTransitionInFlight = false;
    };
    beforeEach(() => {
      jest.useFakeTimers();
      authStore.setState({ isOnline: true, serverConnectionStatus: "reachable" });
      jest.spyOn(authStore.getState().actions, "refreshSession").mockResolvedValue(null);
      service.clearActiveStreamSession();
      loadsAtRequestedPosition();
    });
    afterEach(() => {
      authStore.setState({ isOnline: true });
      service.cancelStreamRecovery();
      service.activeStreamSession = null;
      jest.useRealTimers();
    });

    it("tries a fresh session after the reused one really fails to load", async () => {
      seedRecovery();
      remember(hls("stream-one"));
      jest.mocked(playbackApi.getPlayInfo).mockResolvedValue(hls("fresh") as any);
      engine.load.mockRejectedValueOnce(new Error("Audio request failed"));
      const outcome = service.recoverStream();
      await jest.advanceTimersByTimeAsync(1_000);
      const result = await outcome;
      expect(engine.load).toHaveBeenCalledTimes(2);
      expect(engine.load.mock.calls[0][0].source.uri).toContain("/session/stream-one/");
      expect(engine.load.mock.calls[1][0].source.uri).toContain("/session/fresh/");
      expect(engine.setRequestedPlaybackState).not.toHaveBeenCalledWith("paused", expect.anything());
      expect(playbackStore.getState()).toMatchObject({ playbackState: "playing", sessionId: "fresh",
        requestedPlaybackState: "playing", isPreparingPlayback: false, error: null });
      expect(result).toBe("recovered");
    });

    it("tries a fresh session when the reused one loads but never moves", async () => {
      seedRecovery();
      remember(hls("stream-one"));
      jest.mocked(playbackApi.getPlayInfo).mockResolvedValue(hls("fresh") as any);
      const failMovement = async () => { throw new Error("Timed out waiting for native playback movement"); };
      engine.waitForPlaying.mockImplementationOnce(failMovement).mockImplementationOnce(failMovement);
      const outcome = service.recoverStream();
      await jest.advanceTimersByTimeAsync(1_000);
      const result = await outcome;
      expect(playbackStore.getState()).toMatchObject({ playbackState: "playing", sessionId: "fresh", error: null });
      expect(result).toBe("recovered");
    });

    it("gives up after two real failures, keeping the position", async () => {
      seedRecovery();
      engine.load.mockRejectedValue(new Error("Audio request failed"));
      const outcome = service.recoverStream();
      await jest.advanceTimersByTimeAsync(5_000);
      const result = await outcome;
      expect(engine.load).toHaveBeenCalledTimes(2);
      expect(playbackStore.getState()).toMatchObject({ playbackState: "error", requestedPlaybackState: "paused",
        queue: [], positionMs: 180_000, isPreparingPlayback: false });
      expect(result).toBe("failed");
    });

    it("lets a slow next file take longer than 20 seconds", async () => {
      seedTwoFiles();
      engine.load.mockImplementation((_file: any, options: any) => new Promise((resolve) => setTimeout(
        () => resolve({ positionMs: options.initialPositionMs, loadId: "slow", nativeState: "PLAYING" }), 40_000)));
      const ended = service.handleTrackEnded();
      await jest.advanceTimersByTimeAsync(41_000);
      await ended;
      expect(engine.load).toHaveBeenCalledTimes(1);
      expect(playbackStore.getState()).toMatchObject({ currentTrackIndex: 1, positionMs: FILE_MS,
        playbackState: "playing", error: null });
    });

    it("cancels a stuck next file and continues it from a transcode", async () => {
      seedTwoFiles();
      remember(twoFiles("stream-one"));
      jest.mocked(playbackApi.getPlayInfo).mockResolvedValue(hls("transcoded") as any);
      engine.load.mockImplementationOnce(() => new Promise(() => undefined));
      const ended = service.handleTrackEnded();
      await jest.advanceTimersByTimeAsync(13_000);
      await ended;
      expect(engine.load.mock.calls[0][1].signal.aborted).toBe(true);
      expect(playbackApi.getPlayInfo).toHaveBeenCalledWith("book", expect.objectContaining({ forceTranscode: true }));
      expect(engine.load.mock.calls[1][1].initialPositionMs).toBe(FILE_MS);
      expect(playbackStore.getState()).toMatchObject({ playbackState: "playing", sessionId: "transcoded",
        positionMs: FILE_MS, error: null });
    });

    it("keeps the position a cross-file seek asked for when its file must be rebuilt", async () => {
      seedTwoFiles();
      remember(twoFiles("stream-one"));
      jest.mocked(playbackApi.getPlayInfo).mockResolvedValue(hls("transcoded") as any);
      engine.load.mockRejectedValueOnce(new Error("Player item failed"));
      const seeking = playerService.seekTo(FILE_MS + 60_000, { syncProgress: false });
      await jest.advanceTimersByTimeAsync(1_000);
      await seeking;
      expect(playbackStore.getState()).toMatchObject({ playbackState: "playing", sessionId: "transcoded",
        currentTrackIndex: 0, positionMs: FILE_MS + 60_000, trackPositionMs: FILE_MS + 60_000 });
    });

    it("unloads after a paused cross-file seek fails, so Play starts fresh", async () => {
      seedTwoFiles("paused");
      engine.load.mockRejectedValueOnce(new Error("Audio request failed"));
      const seeking = expect(playerService.seekTo(FILE_MS + 60_000, { syncProgress: false })).rejects.toThrow();
      await jest.advanceTimersByTimeAsync(3_000);
      await seeking;
      expect(engine.play).not.toHaveBeenCalled();
      expect(playbackStore.getState()).toMatchObject({ queue: [], requestedPlaybackState: "paused", isPreparingPlayback: false });
    });

    it("keeps playing after a skip into another file while buffering", async () => {
      seedTwoFiles("loading");
      await playerService.seekTo(FILE_MS + 60_000, { syncProgress: false });
      expect(engine.load.mock.calls[0][1]).toMatchObject({ autoPlay: true, initialPositionMs: 60_000 });
      expect(playbackStore.getState()).toMatchObject({ currentTrackIndex: 1, playbackState: "playing" });
    });

    it("stays paused after a skip into another file while paused", async () => {
      seedTwoFiles("paused");
      await playerService.seekTo(FILE_MS + 60_000, { syncProgress: false });
      expect(engine.load.mock.calls[0][1]).toMatchObject({ autoPlay: false });
      expect(engine.play).not.toHaveBeenCalled();
    });

    it("reloads the current file when a seek interrupts the load of the next one", async () => {
      seedTwoFiles();
      engine.seek = jest.fn(async () => undefined);
      engine.load.mockImplementationOnce(() => new Promise(() => undefined));
      const ended = service.handleTrackEnded().catch((error: Error) => error.name);
      await jest.advanceTimersByTimeAsync(1_000);
      await playerService.seekTo(60_000, { syncProgress: false });
      expect(await ended).toBe("PlaybackCancelledError");
      expect(engine.seek).not.toHaveBeenCalled();
      expect(engine.load).toHaveBeenCalledTimes(2);
      expect(playbackStore.getState()).toMatchObject({ currentTrackIndex: 0, positionMs: 60_000, playbackState: "playing" });
    });

    it("holds the loaded player while offline and lets it resume in place", async () => {
      seedRecovery();
      authStore.setState({ isOnline: false });
      const outcome = service.recoverStream();
      await jest.advanceTimersByTimeAsync(5 * 60_000);
      expect(engine.unload).not.toHaveBeenCalled();
      expect(engine.pause).not.toHaveBeenCalled();
      expect(playbackStore.getState()).toMatchObject({ playbackState: "loading", error: null });
      expect(playbackStore.getState().queue).toHaveLength(1);
      authStore.setState({ isOnline: true });
      await jest.advanceTimersByTimeAsync(2_000);
      playbackStore.getState().actions.setPlaybackState("playing");
      const result = await outcome;
      expect(engine.load).not.toHaveBeenCalled();
      expect(playbackApi.getPlayInfo).not.toHaveBeenCalled();
      expect(result).toBe("recovered");
    });

    it("rebuilds once online if the player does not resume by itself", async () => {
      seedRecovery();
      authStore.setState({ isOnline: false });
      const outcome = service.recoverStream();
      await jest.advanceTimersByTimeAsync(60_000);
      authStore.setState({ isOnline: true });
      await jest.advanceTimersByTimeAsync(4_000);
      expect(engine.load).not.toHaveBeenCalled();
      await jest.advanceTimersByTimeAsync(2_000);
      const result = await outcome;
      expect(engine.load).toHaveBeenCalledTimes(1);
      expect(playbackStore.getState()).toMatchObject({ playbackState: "playing", positionMs: 180_000 });
      expect(result).toBe("recovered");
    });

    it("does not start playing by itself after a long time offline", async () => {
      seedRecovery();
      authStore.setState({ isOnline: false });
      const outcome = service.recoverStream();
      await jest.advanceTimersByTimeAsync(10 * 60_000 + 1_000);
      const result = await outcome;
      authStore.setState({ isOnline: true });
      await jest.advanceTimersByTimeAsync(10_000);
      expect(engine.load).not.toHaveBeenCalled();
      expect(playbackStore.getState()).toMatchObject({ requestedPlaybackState: "paused", positionMs: 180_000 });
      expect(result).toBe("failed");
    });

    it("a pause while waiting for the network ends recovery quietly", async () => {
      seedRecovery();
      authStore.setState({ isOnline: false });
      const outcome = service.recoverStream();
      await jest.advanceTimersByTimeAsync(1_000);
      await service.handleNativePlaybackRequest("paused");
      const result = await outcome;
      authStore.setState({ isOnline: true });
      await jest.advanceTimersByTimeAsync(10_000);
      expect(engine.load).not.toHaveBeenCalled();
      expect(engine.unload).not.toHaveBeenCalled();
      expect(playbackStore.getState()).toMatchObject({ playbackState: "paused", error: null });
      expect(playbackStore.getState().queue).toHaveLength(1);
      expect(result).toBe("superseded");
    });

    describe("Auto Rewind before Play", () => {
      beforeEach(() => {
        seedTwoFiles("paused");
        playbackStore.getState().actions.setPosition({ positionMs: 180_000, trackPositionMs: 180_000 });
        // iOS and Android: the engine reports the native ledger.
        jest.spyOn(nativeListeningPosition, "capability").mockReturnValue("native");
        jest.spyOn(service, "captureNativePosition").mockResolvedValue(null);
        jest.spyOn(service, "syncProgress").mockResolvedValue(undefined);
        jest.spyOn(service, "consumeAutoRewindDecision").mockReturnValue({ status: "applied", interruptionMs: 5_000,
          thresholdMinutes: 0, rewindSeconds: 1, fromPositionMs: 180_000, toPositionMs: 179_000,
          chapterFloorMs: null, commandId: "rewind-1" });
        engine.seek = jest.fn(async () => undefined);
      });

      it("rewinds within the loaded stream instead of reloading it", async () => {
        await playerService.requestPlay();
        expect(engine.load).not.toHaveBeenCalled();
        expect(engine.seek).toHaveBeenCalledWith(179_000, { reason: "auto_rewind" });
        expect(engine.play).toHaveBeenCalledTimes(1);
        expect(engine.seek.mock.invocationCallOrder[0]).toBeLessThan(engine.play.mock.invocationCallOrder[0]);
        expect(playbackApi.getPlayInfo).not.toHaveBeenCalled();
        expect(playbackStore.getState()).toMatchObject({ playbackState: "playing", positionMs: 179_000, error: null });
      });

      it.each([["moves", 179_000], ["leaves", 180_000]] as const)(
        "starts audio without waiting for the server when Auto Rewind %s the position", async (_, toPositionMs) => {
        jest.mocked(service.runPlaybackFollowUp).mockRestore();
        jest.mocked(service.syncProgress).mockImplementation(() => new Promise(() => undefined));
        jest.mocked(service.consumeAutoRewindDecision).mockReturnValue({ status: "applied", interruptionMs: 5_000,
          thresholdMinutes: 0, rewindSeconds: 1, fromPositionMs: 180_000, toPositionMs,
          chapterFloorMs: null, commandId: "rewind-1" });
        await playerService.requestPlay();
        expect(service.syncProgress).toHaveBeenCalledWith("auto_rewind");
        expect(engine.play).toHaveBeenCalledTimes(1);
        expect(playbackStore.getState()).toMatchObject({ playbackState: "playing", positionMs: toPositionMs,
          playbackControlIntent: null });
      });

      describe("when a seek's status arrives during the save", () => {
        const saveReceiptAt = (positionMs: number) => {
          jest.mocked(service.runPlaybackFollowUp).mockRestore();
          service.captureNativePosition.mockRestore();
          const identity = (positionRevision: number, positionSequence: number) => playbackStore.getState()
            .actions.setListeningIdentity({ ownerId: "listener", playbackGeneration: 1, positionRevision, positionSequence });
          identity(4, 10);
          jest.mocked(nativeListeningPosition.checkpoint).mockImplementationOnce(async () => {
            identity(5, 11);
            return { ownerId: "listener", libraryItemId: "book", episodeId: null, playbackGeneration: 1,
              positionRevision: 5, sequence: 11, syncedThroughSequence: 9, positionMs,
              durationMs: 7_200_000, isFinished: false, committedAt: 1, schemaVersion: 1 } as any;
          });
        };
        const rewindSyncs = () =>
          service.syncProgress.mock.calls.filter(([reason]: [string]) => reason === "auto_rewind").length;

        it("syncs its own rewind", async () => {
          saveReceiptAt(179_000);
          await playerService.requestPlay();
          expect(rewindSyncs()).toBe(1);
          expect(engine.play).toHaveBeenCalledTimes(1);
          expect(engine.load).not.toHaveBeenCalled();
          expect(playbackStore.getState()).toMatchObject({ playbackState: "playing", positionMs: 179_000,
            positionRevision: 5 });
        });

        it("leaves the sync to a newer seek", async () => {
          saveReceiptAt(90_000);
          await playerService.requestPlay();
          expect(rewindSyncs()).toBe(0);
          expect(engine.play).toHaveBeenCalledTimes(1);
          expect(engine.load).not.toHaveBeenCalled();
        });

        it("reports a storage failure instead of rebuilding the stream", async () => {
          saveReceiptAt(179_000);
          jest.mocked(nativeListeningPosition.acknowledge).mockRejectedValueOnce(new Error("disk full"));
          await expect(playerService.requestPlay()).rejects.toBeInstanceOf(PlaybackStorageFailureError);
          expect(engine.play).not.toHaveBeenCalled();
          expect(engine.load).not.toHaveBeenCalled();
          expect(playbackStore.getState()).toMatchObject({ playbackState: "paused", requestedPlaybackState: "paused",
            error: expect.stringContaining("save your listening position") });
        });
      });

      it("still saves the rewound position before audio starts", async () => {
        let saved!: () => void;
        service.captureNativePosition.mockImplementationOnce(() => new Promise<void>((resolve) => { saved = resolve; }));
        const playing = track(playerService.requestPlay());
        await until(() => Boolean(saved));
        expect(engine.play).not.toHaveBeenCalled();
        saved();
        await playing;
        expect(engine.play).toHaveBeenCalledTimes(1);
      });

      it("reloads the audio when the loaded stream can no longer seek", async () => {
        engine.seek.mockRejectedValueOnce(new Error("Timed out waiting for seek to complete"));
        await playerService.requestPlay();
        expect(engine.load).toHaveBeenCalledTimes(1);
        expect(engine.load.mock.calls[0][1]).toMatchObject({ initialPositionMs: 179_000,
          positionIntent: "relocate", positionCommandId: "rewind-1" });
        expect(playbackStore.getState()).toMatchObject({ playbackState: "playing", positionMs: 179_000, error: null });
      });

      it("does not reload or play when Pause arrives during the rewind", async () => {
        let fail!: () => void;
        engine.seek.mockImplementationOnce(() => new Promise<void>((_, reject) => {
          fail = () => reject(new Error("Timed out waiting for seek to complete"));
        }));
        const playing = track(playerService.requestPlay());
        await until(() => Boolean(fail));
        await playerService.requestPause();
        fail();
        await playing;
        expect(engine.play).not.toHaveBeenCalled();
        expect(engine.load).not.toHaveBeenCalled();
        expect(playbackStore.getState()).toMatchObject({ requestedPlaybackState: "paused", error: null });
      });
    });

    it("releases the preparing state when a seek cancels a rebuild", async () => {
      seedRecovery();
      engine.load.mockImplementationOnce(() => new Promise(() => undefined));
      const outcome = service.recoverStream();
      await jest.advanceTimersByTimeAsync(1_000);
      expect(playbackStore.getState().isPreparingPlayback).toBe(true);
      service.cancelStreamRecovery();
      const result = await outcome;
      expect(playbackStore.getState().isPreparingPlayback).toBe(false);
      expect(result).toBe("superseded");
    });

    describe("smart HLS startup and long-pause resume", () => {
      const m4bSession = (id: string, libraryItemId = "institute") => ({
        ...session(id, libraryItemId),
        playMethod: 0,
        currentTime: 180,
        audioTracks: [
          {
            index: 1,
            duration: 7200,
            startOffset: 0,
            contentUrl: `/session/${id}/book.m4b`,
            mimeType: "audio/mp4",
            metadata: { relPath: "book.m4b", size: 600_000_000, mtimeMs: 1234 },
          },
        ],
      });
      const hlsSession = (id: string, libraryItemId = "institute") => ({
        ...session(id, libraryItemId),
        playMethod: 2,
        currentTime: 180,
        audioTracks: [
          {
            index: 1,
            duration: 7200,
            startOffset: 0,
            contentUrl: `/session/${id}/output.m3u8`,
            mimeType: "application/vnd.apple.mpegurl",
          },
        ],
      });

      it("remembers HLS on the current network after a slow DirectPlay and retries DirectPlay after switching networks", async () => {
        streamHlsPolicy.notifyNetworkStateChanged({ type: "cellular", isConnected: true, cellularGeneration: "4g" });
        jest.mocked(playbackApi.getPlayInfo)
          .mockResolvedValueOnce(m4bSession("direct-1") as any)
          .mockResolvedValueOnce(hlsSession("hls-1") as any)
          .mockResolvedValueOnce(hlsSession("hls-2") as any)
          .mockResolvedValueOnce(m4bSession("direct-home") as any);

        engine.load
          .mockImplementationOnce(() => new Promise(() => undefined))
          .mockResolvedValueOnce({ positionMs: 180_000, loadId: "hls-1", nativeState: "PLAYING" })
          .mockResolvedValueOnce({ positionMs: 180_000, loadId: "hls-2", nativeState: "PLAYING" })
          .mockResolvedValueOnce({ positionMs: 180_000, loadId: "direct-home", nativeState: "PLAYING" });

        // First start on slow cellular falls back to HLS.
        const first = playerService.requestStart("institute");
        await jest.advanceTimersByTimeAsync(12_000);
        await first;
        expect(playbackStore.getState().sessionId).toBe("hls-1");

        // Second fresh start on the same cellular network goes straight to HLS (0s DirectPlay wait).
        service.clearActiveStreamSession();
        playbackStore.getState().actions.reset();
        await playerService.requestStart("institute");
        expect(playbackApi.getPlayInfo).toHaveBeenNthCalledWith(
          3,
          "institute",
          expect.objectContaining({ forceTranscode: true }),
        );
        expect(playbackStore.getState().sessionId).toBe("hls-2");

        // Switching to home Wi-Fi resets the slow-network latch so DirectPlay is retried.
        streamHlsPolicy.notifyNetworkStateChanged({ type: "wifi", isConnected: true, ssid: "HomeWiFi" });
        service.clearActiveStreamSession();
        playbackStore.getState().actions.reset();
        await playerService.requestStart("institute");
        expect(playbackApi.getPlayInfo).toHaveBeenNthCalledWith(
          4,
          "institute",
          expect.not.objectContaining({ forceTranscode: true }),
        );
        expect(playbackStore.getState().sessionId).toBe("direct-home");
      });

      it("pre-warms HLS via staggered hedge at 2.5s and closes the unused HLS session when DirectPlay wins at 4s", async () => {
        jest.mocked(playbackApi.getPlayInfo)
          .mockResolvedValueOnce(m4bSession("direct-4s") as any)
          .mockResolvedValueOnce(hlsSession("hls-unused") as any);

        engine.load.mockImplementationOnce(
          () =>
            new Promise((resolve) =>
              setTimeout(
                () => resolve({ positionMs: 180_000, loadId: "direct-ok", nativeState: "PLAYING" }),
                4_000,
              ),
            ),
        );

        const starting = playerService.requestStart("institute");
        await jest.advanceTimersByTimeAsync(4_500);
        await starting;

        expect(playbackApi.getPlayInfo).toHaveBeenCalledTimes(2);
        // Audiobookshelf closes a device's open sessions when that device starts another one.
        expect(playbackApi.getPlayInfo).toHaveBeenNthCalledWith(
          2, "institute", expect.objectContaining({ forceTranscode: true, parallelSession: true }),
        );
        expect(playbackStore.getState().sessionId).toBe("direct-4s");
        expect(sessionsApi.closeSession).toHaveBeenCalledWith("hls-unused");
        expect(sessionsApi.closeSession).not.toHaveBeenCalledWith("direct-4s");
      });

      it("does not start a server transcode while DirectPlay is already progressing", async () => {
        jest.mocked(playbackApi.getPlayInfo).mockResolvedValueOnce(m4bSession("direct-soon") as any);
        engine.hasPreparationProgress = jest.fn(() => true);
        engine.load.mockImplementationOnce(() => new Promise((resolve) => setTimeout(
          () => resolve({ positionMs: 180_000, loadId: "direct-ok", nativeState: "PLAYING" }), 4_000)));

        const starting = playerService.requestStart("institute");
        await jest.advanceTimersByTimeAsync(4_500);
        await starting;

        expect(playbackApi.getPlayInfo).toHaveBeenCalledTimes(1);
        expect(playbackStore.getState().sessionId).toBe("direct-soon");
      });

      it.each([
        { connection: "unmeasured", bytesPerSec: null, warmsUp: true },
        { connection: "slow", bytesPerSec: 250_000, warmsUp: true },
        { connection: "fast", bytesPerSec: 5_000_000, warmsUp: false },
      ])("with a small header and no progress, warms up HLS at 2.5s on a $connection connection: $warmsUp", async ({ bytesPerSec, warmsUp }) => {
        const serverUrl = "https://example.com";
        // A 1 MB `moov` as the first box: size 0x00100000, then "moov".
        const head = new Uint8Array([0x00, 0x10, 0x00, 0x00, 0x6d, 0x6f, 0x6f, 0x76]);
        await streamHlsPolicy.probeAndRecordMoovLayout({
          serverUrl, libraryItemId: "institute",
          source: { uri: `${serverUrl}/book.m4b`, mimeType: "audio/mp4", isLocal: false } as any,
          fetchImpl: jest.fn(async () => ({
            status: 206,
            headers: { get: () => "bytes 0-7/600000000" },
            arrayBuffer: async () => head.buffer,
          })) as any,
        });
        expect(streamHlsPolicy.getStoredRecord(serverUrl, "institute")?.moovSizeBytes).toBe(1024 * 1024);
        if (bytesPerSec) streamHlsPolicy.recordThroughputSample(serverUrl, bytesPerSec, 1_000);
        jest.mocked(playbackApi.getPlayInfo)
          .mockResolvedValueOnce(m4bSession("direct-small") as any)
          .mockResolvedValueOnce(hlsSession("hls-small") as any);
        engine.load.mockImplementationOnce(() => new Promise((resolve) => setTimeout(
          () => resolve({ positionMs: 180_000, loadId: "direct-ok", nativeState: "PLAYING" }), 4_000)));

        const starting = playerService.requestStart("institute");
        await jest.advanceTimersByTimeAsync(4_500);
        await starting;

        expect(playbackApi.getPlayInfo).toHaveBeenCalledTimes(warmsUp ? 2 : 1);
        expect(playbackStore.getState().sessionId).toBe("direct-small");
      });

      const seekFailure = () =>
        new Error("Audio seek did not complete; saved listening position retained");

      it("loads the same HLS session once more when its first seek fails", async () => {
        jest.mocked(playbackApi.getPlayInfo)
          .mockResolvedValueOnce(m4bSession("direct-slow") as any)
          .mockResolvedValueOnce(hlsSession("hls-warm") as any);
        engine.load
          .mockImplementationOnce(() => new Promise(() => undefined))
          .mockRejectedValueOnce(seekFailure())
          .mockResolvedValueOnce({ positionMs: 180_000, loadId: "hls-ok", nativeState: "PLAYING" });

        const starting = playerService.requestStart("institute");
        await jest.advanceTimersByTimeAsync(12_000);
        await starting;

        expect(playbackApi.getPlayInfo).toHaveBeenCalledTimes(2);
        expect(engine.load).toHaveBeenCalledTimes(3);
        expect(engine.load.mock.calls[2][1]).toMatchObject({ initialPositionMs: 180_000 });
        expect(sessionsApi.closeSession).not.toHaveBeenCalledWith("hls-warm");
        expect(playbackStore.getState()).toMatchObject({
          sessionId: "hls-warm", playbackState: "playing", positionMs: 180_000, error: null,
        });
      });

      it("reports the failure when the HLS seek fails twice", async () => {
        jest.mocked(playbackApi.getPlayInfo)
          .mockResolvedValueOnce(m4bSession("direct-slow") as any)
          .mockResolvedValueOnce(hlsSession("hls-warm") as any);
        engine.load
          .mockImplementationOnce(() => new Promise(() => undefined))
          .mockRejectedValueOnce(seekFailure())
          .mockRejectedValueOnce(seekFailure());

        const starting = track(playerService.requestStart("institute")).catch(() => undefined);
        await jest.advanceTimersByTimeAsync(12_000);
        await starting;

        expect(engine.load).toHaveBeenCalledTimes(3);
        expect(playbackStore.getState().error).toBeTruthy();
      });

      describe("when the server's transcode starts after the app's position", () => {
        const originalFetch = global.fetch;
        let segmentStatus: number;
        let segmentRequests: string[];
        // Server at 300 s transcodes from segment 45; the app resumes at 180 s, in segment 30.
        const aheadHlsSession = (id: string) => ({ ...hlsSession(id), startTime: 300 });
        beforeEach(() => {
          segmentStatus = 404;
          segmentRequests = [];
          global.fetch = jest.fn(async (url: string) => {
            if (!String(url).includes("/output-")) return { status: 500 };
            segmentRequests.push(String(url));
            return { status: segmentStatus };
          }) as any;
          jest.mocked(playbackApi.getPlayInfo).mockReset().mockResolvedValue(aheadHlsSession("hls-ahead") as any);
          engine.load.mockReset().mockResolvedValue({ positionMs: 180_000, loadId: "hls-ok", nativeState: "PLAYING" });
        });
        afterEach(() => { global.fetch = originalFetch; });

        it("waits for the segment, then loads once", async () => {
          const starting = playerService.requestStart("institute");
          await jest.advanceTimersByTimeAsync(1_000);
          expect(engine.load).not.toHaveBeenCalled();
          expect(segmentRequests[0]).toBe("https://example.com/session/hls-ahead/output-30.ts");
          segmentStatus = 200;
          await jest.advanceTimersByTimeAsync(300);
          await starting;

          expect(engine.load).toHaveBeenCalledTimes(1);
          expect(engine.load.mock.calls[0][1]).toMatchObject({ initialPositionMs: 180_000, autoPlay: true });
          expect(playbackStore.getState()).toMatchObject({ sessionId: "hls-ahead", playbackState: "playing" });
        });

        it("loads anyway when the segment never appears", async () => {
          const starting = playerService.requestStart("institute");
          await jest.advanceTimersByTimeAsync(6_500);
          await starting;
          expect(engine.load).toHaveBeenCalledTimes(1);
          expect(playbackStore.getState().playbackState).toBe("playing");
        });

        it("does not auto-start when paused during the wait", async () => {
          engine.load.mockResolvedValue({ positionMs: 180_000, loadId: "hls-ok", nativeState: "PAUSED" });
          const starting = track(playerService.requestStart("institute")).catch(() => undefined);
          await jest.advanceTimersByTimeAsync(500);
          await playerService.requestPause();
          segmentStatus = 200;
          await jest.advanceTimersByTimeAsync(500);
          await starting;
          for (const call of engine.load.mock.calls) expect(call[1].autoPlay).toBe(false);
          expect(playbackStore.getState().playbackState).not.toBe("playing");
        });

        it("also waits during a silent restore", async () => {
          const restoring = playerService.loadBook("institute", { autoPlay: false, suppressErrorState: true });
          await jest.advanceTimersByTimeAsync(500);
          expect(segmentRequests.length).toBeGreaterThan(0);
          expect(engine.load).not.toHaveBeenCalled();
          segmentStatus = 200;
          await jest.advanceTimersByTimeAsync(500);
          await restoring;
          expect(engine.load).toHaveBeenCalledTimes(1);
        });

        it("does not wait when the positions agree", async () => {
          jest.mocked(playbackApi.getPlayInfo).mockResolvedValue(
            { ...hlsSession("hls-level"), startTime: 180 } as any,
          );
          await playerService.requestStart("institute");
          expect(segmentRequests).toEqual([]);
          expect(engine.load).toHaveBeenCalledTimes(1);
        });
      });

      it("returns to DirectPlay on the next start after a dropped connection", async () => {
        jest.mocked(playbackApi.getPlayInfo)
          .mockResolvedValueOnce(m4bSession("direct-dropped") as any)
          .mockResolvedValueOnce(hlsSession("hls-after-drop") as any)
          .mockResolvedValueOnce(m4bSession("direct-again") as any);
        engine.load
          .mockRejectedValueOnce(new Error("Player item failed (NSURLErrorDomain -1005): The network connection was lost."))
          .mockResolvedValue({ positionMs: 180_000, loadId: "ok", nativeState: "PLAYING" });

        await playerService.requestStart("institute");
        expect(playbackStore.getState().sessionId).toBe("hls-after-drop");
        service.clearActiveStreamSession();
        playbackStore.getState().actions.reset();
        await playerService.requestStart("institute");
        expect(playbackStore.getState().sessionId).toBe("direct-again");
      });

      describe("when the policy chose HLS", () => {
        const blockDirectPlay = () => streamHlsPolicy.recordDirectPlayFallback({
          serverUrl: "https://example.com", libraryItemId: "institute", fileKey: "old-file", reason: "direct_play_error",
        });

        it("falls back to DirectPlay when the HLS stream fails to load", async () => {
          blockDirectPlay();
          jest.mocked(playbackApi.getPlayInfo)
            .mockResolvedValueOnce(hlsSession("hls-broken") as any)
            .mockResolvedValueOnce(m4bSession("direct-rescue") as any);
          engine.load
            .mockRejectedValueOnce(new Error("Player item failed (NSURLErrorDomain -1008): resource unavailable"))
            .mockResolvedValueOnce({ positionMs: 180_000, loadId: "direct", nativeState: "PLAYING" });

          await playerService.requestStart("institute");

          expect(playbackApi.getPlayInfo).toHaveBeenNthCalledWith(1, "institute", expect.objectContaining({ forceTranscode: true }));
          expect(playbackApi.getPlayInfo).toHaveBeenNthCalledWith(2, "institute", expect.not.objectContaining({ forceTranscode: true }));
          expect(sessionsApi.closeSession).toHaveBeenCalledWith("hls-broken");
          expect(playbackStore.getState()).toMatchObject({
            sessionId: "direct-rescue", playbackState: "playing", positionMs: 180_000, error: null,
          });
          expect(streamHlsPolicy.decideInitialPlayStrategy({
            serverUrl: "https://example.com", libraryItemId: "institute",
          })).toMatchObject({ preferHls: false });
        });

        it("falls back to DirectPlay when a silent restore cannot load HLS", async () => {
          blockDirectPlay();
          jest.mocked(playbackApi.getPlayInfo)
            .mockResolvedValueOnce(hlsSession("hls-broken") as any)
            .mockResolvedValueOnce(m4bSession("direct-restore") as any);
          engine.load
            .mockRejectedValueOnce(new Error("Player item failed (NSURLErrorDomain -1008): resource unavailable"))
            .mockResolvedValueOnce({ positionMs: 180_000, loadId: "direct" });

          await playerService.loadBook("institute", { autoPlay: false, suppressErrorState: true });

          expect(sessionsApi.closeSession).toHaveBeenCalledWith("hls-broken");
          expect(engine.play).not.toHaveBeenCalled();
          expect(playbackStore.getState()).toMatchObject({ sessionId: "direct-restore", playbackState: "ready", error: null });
        });

        it("falls back to DirectPlay when the server cannot open the transcode", async () => {
          blockDirectPlay();
          jest.mocked(playbackApi.getPlayInfo)
            .mockRejectedValueOnce(Object.assign(new Error("Internal Server Error"), { name: "AbsApiError", status: 500 }))
            .mockResolvedValueOnce(m4bSession("direct-rescue") as any);
          engine.load.mockResolvedValueOnce({ positionMs: 180_000, loadId: "direct", nativeState: "PLAYING" });

          await playerService.requestStart("institute");

          expect(playbackApi.getPlayInfo).toHaveBeenCalledTimes(2);
          expect(playbackStore.getState()).toMatchObject({ sessionId: "direct-rescue", playbackState: "playing" });
        });

        it("does not retry as DirectPlay after an authorization failure", async () => {
          blockDirectPlay();
          jest.mocked(playbackApi.getPlayInfo).mockRejectedValueOnce(
            Object.assign(new Error("Forbidden"), { name: "AbsApiError", status: 403 }));
          await track(playerService.requestStart("institute")).catch(() => undefined);
          expect(playbackApi.getPlayInfo).toHaveBeenCalledTimes(1);
        });

        it("notices a replaced file from the HLS session", async () => {
          blockDirectPlay();
          const replaced = hlsSession("hls-current");
          (replaced.libraryItem.media as any).tracks = [
            { index: 1, duration: 7200, metadata: { relPath: "book.m4b", size: 1, mtimeMs: 2 } },
          ];
          jest.mocked(playbackApi.getPlayInfo).mockResolvedValueOnce(replaced as any);
          engine.load.mockResolvedValueOnce({ positionMs: 180_000, loadId: "hls", nativeState: "PLAYING" });
          await playerService.requestStart("institute");
          expect(playbackStore.getState().sessionId).toBe("hls-current");
          expect(streamHlsPolicy.decideInitialPlayStrategy({
            serverUrl: "https://example.com", libraryItemId: "institute",
          })).toMatchObject({ preferHls: false });
        });
      });

      it("grants a progress grace window instead of abandoning DirectPlay when native already reached readyToPlay", async () => {
        jest.mocked(playbackApi.getPlayInfo)
          .mockResolvedValueOnce(m4bSession("direct-progress") as any)
          .mockResolvedValueOnce(hlsSession("hls-unused-2") as any);

        engine.hasPreparationProgress = jest.fn(() => true);
        engine.load.mockImplementationOnce(
          () =>
            new Promise((resolve) =>
              setTimeout(
                () => resolve({ positionMs: 180_000, loadId: "direct-finished", nativeState: "PLAYING" }),
                14_000,
              ),
            ),
        );

        const starting = playerService.requestStart("institute");
        await jest.advanceTimersByTimeAsync(14_500);
        await starting;

        expect(engine.load).toHaveBeenCalledTimes(1);
        expect(playbackStore.getState().sessionId).toBe("direct-progress");
        expect(sessionsApi.closeSession).toHaveBeenCalledWith("hls-unused-2");
      });

      it("falls back to HLS on native errors that mention 'saved listening position retained'", async () => {
        jest.mocked(playbackApi.getPlayInfo)
          .mockResolvedValueOnce(m4bSession("direct-native-timeout") as any)
          .mockResolvedValueOnce(hlsSession("hls-after-native-msg") as any);

        engine.load
          .mockRejectedValueOnce(new Error("Audio did not become ready; saved listening position retained"))
          .mockResolvedValueOnce({ positionMs: 180_000, loadId: "hls-ok", nativeState: "PLAYING" });

        await playerService.requestStart("institute");

        expect(playbackApi.getPlayInfo).toHaveBeenCalledTimes(2);
        expect(playbackApi.getPlayInfo).toHaveBeenNthCalledWith(
          2,
          "institute",
          expect.objectContaining({ forceTranscode: true }),
        );
        expect(playbackStore.getState().sessionId).toBe("hls-after-native-msg");
      });

      it("rebuilds with a fresh server session when resuming after a long pause without Auto Rewind", async () => {
        seedRecovery("paused");
        jest.spyOn(service, "applyAutoRewindBeforePlay").mockResolvedValue(undefined);
        jest.mocked(playbackApi.getPlayInfo).mockResolvedValueOnce(hls("fresh-after-pause") as any);
        engine.waitForPlaying
          .mockImplementationOnce(() => new Promise(() => undefined))
          .mockResolvedValueOnce(undefined);
        engine.load.mockResolvedValueOnce({ positionMs: 180_000, loadId: "fresh-load", nativeState: "PLAYING" });

        const resuming = playerService.requestPlay();
        await jest.advanceTimersByTimeAsync(8_500);
        await resuming;

        expect(sessionsApi.closeSession).toHaveBeenCalledWith("stream-one");
        expect(playbackApi.getPlayInfo).toHaveBeenCalledTimes(1);
        expect(playbackStore.getState()).toMatchObject({
          playbackState: "playing",
          sessionId: "fresh-after-pause",
          positionMs: 180_000,
          error: null,
        });
      });

      it("lets Pause win when tapped while long-pause resume is rebuilding a fresh session", async () => {
        seedRecovery("paused");
        jest.spyOn(service, "applyAutoRewindBeforePlay").mockResolvedValue(undefined);
        let releaseFresh!: (value: any) => void;
        jest.mocked(playbackApi.getPlayInfo).mockImplementationOnce(
          () => new Promise((resolve) => { releaseFresh = resolve; }),
        );
        engine.waitForPlaying.mockImplementationOnce(() => new Promise(() => undefined));
        engine.load.mockResolvedValueOnce({ positionMs: 180_000, loadId: "fresh-paused", nativeState: "PAUSED" });

        const resuming = track(playerService.requestPlay());
        await jest.advanceTimersByTimeAsync(8_500);
        await until(() => Boolean(releaseFresh));

        await playerService.requestPause();
        releaseFresh(hls("fresh-after-pause-cancelled"));
        await resuming;

        expect(playbackStore.getState()).toMatchObject({
          playbackState: "paused",
          requestedPlaybackState: "paused",
          error: null,
        });
        expect(engine.play).toHaveBeenCalledTimes(1); // Only the initial stale resume attempt; rebuild stayed paused.
      });
    });
  });
});
