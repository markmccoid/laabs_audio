import { deviceBooksStore } from "@/store/device-books-store";
import { playbackStore } from "./playback-store";
import { playerService } from "./player-service";
import { temporaryPlaybackStore } from "./temporary-playback-store";

jest.mock("react-native-mmkv", () => ({
  createMMKV: () => ({
    getString: jest.fn(),
    set: jest.fn(),
    remove: jest.fn(),
  }),
}));

jest.mock("react-native-audio-pro", () => ({
  AudioPro: {},
  AudioProContentType: { SPEECH: "speech" },
  AudioProEventType: {},
  AudioProState: {},
}));

const service = playerService as any;

const makeEngine = () => ({
  load: jest.fn(async () => undefined),
  play: jest.fn(async () => undefined),
  pause: jest.fn(async () => undefined),
  seek: jest.fn(async () => undefined),
  setRate: jest.fn(async () => undefined),
  getPositionMs: jest.fn(async () => 50_000),
  getDurationMs: jest.fn(async () => 240_000),
  waitForReady: jest.fn(async () => undefined),
  waitForPlaying: jest.fn(async () => undefined),
  getDebugSnapshot: jest.fn(() => null),
  unload: jest.fn(async () => undefined),
  setEvents: jest.fn(),
});

const track = (index: number) => ({
  id: `track-${index + 1}`,
  libraryItemId: "book-1",
  sessionId: "local",
  trackIndex: index,
  title: "Book",
  author: "Author",
  durationMs: 120_000,
  startOffsetMs: index * 120_000,
  source: { uri: `file:///book-${index + 1}.mp3`, isLocal: true },
});

/** A two-file book, listening at 0:50 in the first file. */
const loadTwoTrackBook = () => {
  playbackStore.getState().actions.setSession({
    libraryItemId: "book-1",
    bookTitle: "Book",
    sessionId: "local",
    queue: [track(0), track(1)],
    durationMs: 240_000,
    chapterIndex: [],
  });
  playbackStore.getState().actions.setPosition({ positionMs: 50_000, trackPositionMs: 50_000 });
};

describe("Bookmark Sheet playback handoff", () => {
  beforeEach(() => {
    service.engine = makeEngine();
    loadTwoTrackBook();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    service.temporaryPlaybackSession = null;
    service.postPreviewStatusGuard = null;
    temporaryPlaybackStore.getState().actions.reset();
    playbackStore.getState().actions.reset();
  });

  describe("pauseForBookmarkSheet", () => {
    it("pauses playing audio without leaving a Listening Interruption behind", async () => {
      playbackStore.getState().actions.setPlaybackState("playing");
      const pause = jest.spyOn(playerService, "requestPause").mockResolvedValue(undefined as any);
      const consume = jest.spyOn(deviceBooksStore.getState().actions, "consumeListeningInterruption");

      const result = await playerService.pauseForBookmarkSheet("book-1");

      expect(result.wasPlaying).toBe(true);
      expect(pause).toHaveBeenCalledTimes(1);
      expect(consume).toHaveBeenCalledWith("book-1", expect.anything());
      expect(pause.mock.invocationCallOrder[0]).toBeLessThan(consume.mock.invocationCallOrder[0]);
    });

    it("leaves paused audio, and other books, alone", async () => {
      const pause = jest.spyOn(playerService, "requestPause").mockResolvedValue(undefined as any);

      expect((await playerService.pauseForBookmarkSheet("book-1")).wasPlaying).toBe(false);
      playbackStore.getState().actions.setPlaybackState("playing");
      expect((await playerService.pauseForBookmarkSheet("book-2")).wasPlaying).toBe(false);
      expect(pause).not.toHaveBeenCalled();
    });
  });

  describe("resumeAfterBookmarkSheet", () => {
    const arrange = () => {
      jest.spyOn(playerService, "returnFromTemporaryPlayback").mockResolvedValue(undefined as any);
      const play = jest.spyOn(playerService, "requestPlay").mockResolvedValue(undefined as any);
      const record = jest.spyOn(service, "recordListeningInterruptionForState").mockImplementation(() => undefined);
      service.postPreviewStatusGuard = { swallow: "playing" };
      return { play, record };
    };

    it("resumes without an Auto-Rewind interruption after a short visit", async () => {
      const { play, record } = arrange();

      await playerService.resumeAfterBookmarkSheet({ applyAutoRewind: false, takenOverAtMs: 1_000 });

      expect(record).not.toHaveBeenCalled();
      expect(play).toHaveBeenCalledTimes(1);
      expect(service.postPreviewStatusGuard).toBeNull();
    });

    it("records the interruption from when the sheet paused after a long visit", async () => {
      const { play, record } = arrange();

      await playerService.resumeAfterBookmarkSheet({ applyAutoRewind: true, takenOverAtMs: 1_000 });

      expect(record).toHaveBeenCalledWith(expect.objectContaining({ libraryItemId: "book-1" }), 1_000);
      expect(play).toHaveBeenCalledTimes(1);
    });
  });

  describe("in-place preview switching", () => {
    it("reloads the right file after a preview that ended on another track", async () => {
      // No native Listening Position module under Jest.
      jest.spyOn(service, "listeningContext").mockReturnValue(undefined);
      // A preview played (and ended) in the second file; ending handed the engine
      // back to the Listening Position's file, the first.
      service.temporaryPlaybackSession = {
        id: 1,
        surface: "bookmark-sheet",
        libraryItemId: "book-1",
        episodeId: null,
        bookmarkId: "bookmark-sheet:test",
        bookmarkTitle: null,
        kind: "clip",
        startMs: 150_000,
        endMs: 160_000,
        restoreState: { libraryItemId: "book-1", episodeId: null, positionMs: 50_000, queueWasLoaded: true },
        currentTrackIndex: 1,
        stoppedAtEnd: true,
        retainEndedState: true,
        startConfirmed: true,
      };

      await playerService.playBookmarkSheetPreview({
        libraryItemId: "book-1",
        previewId: "bookmark-sheet:test",
        kind: "clip",
        startTimeSeconds: 150,
        endTimeSeconds: 160,
      });

      expect(service.engine.load).toHaveBeenCalledWith(
        expect.objectContaining({ id: "track-2" }),
        expect.objectContaining({ initialPositionMs: 30_000 }),
      );
      expect(service.temporaryPlaybackSession.restoreState.positionMs).toBe(50_000);
    });

    it("does not end a Last 5s preview on a stale tick from past the new clip end", async () => {
      jest.spyOn(service, "listeningContext").mockReturnValue(undefined);
      jest.spyOn(service, "performPlay").mockResolvedValue(undefined);
      const status = (positionMs: number) =>
        service.handleTemporaryPlaybackStatus(
          { positionMs, durationMs: 120_000, isPlaying: true, didJustFinish: false },
          playbackStore.getState(),
        );
      // An open-ended preview is playing at 1:01; Mark Out just put the clip end at 1:00.
      await playerService.playBookmarkSheetPreview({
        libraryItemId: "book-1",
        previewId: "bookmark-sheet:test",
        kind: "point",
        startTimeSeconds: 55,
      });
      await status(61_000);

      // Last 5s switches in place; a tick from before its seek still says 1:01.
      let releaseSeek: () => void = () => undefined;
      service.engine.seek.mockImplementationOnce(
        () => new Promise<void>((resolve) => (releaseSeek = resolve)),
      );
      const tail = playerService.playBookmarkSheetPreview({
        libraryItemId: "book-1",
        previewId: "bookmark-sheet:test",
        kind: "clip",
        startTimeSeconds: 55,
        endTimeSeconds: 60,
      });
      await Promise.resolve();
      await status(61_000);
      releaseSeek();
      await tail;
      await status(61_000);

      expect(service.temporaryPlaybackSession.stoppedAtEnd).toBe(false);
      expect(temporaryPlaybackStore.getState().status).toBe("playing");

      await status(56_000);
      expect(temporaryPlaybackStore.getState().positionMs).toBe(56_000);
      await status(60_000);
      expect(service.temporaryPlaybackSession.stoppedAtEnd).toBe(true);
    });
  });
});
