import { watchBookPlaybackStart } from "./book-playback-start-watcher";
import { playbackStore } from "./playback-store";

jest.mock("react-native-mmkv", () => ({
  createMMKV: () => ({ getString: jest.fn(), set: jest.fn(), remove: jest.fn() }),
}));

describe("watchBookPlaybackStart", () => {
  const stops: (() => void)[] = [];
  const watch = (libraryItemId = "book") => {
    const onPlaying = jest.fn();
    const stop = watchBookPlaybackStart(libraryItemId, onPlaying);
    stops.push(stop);
    return { onPlaying, stop };
  };
  const loadBook = (libraryItemId = "book", episodeId: string | null = null) =>
    playbackStore.getState().actions.setSession({ libraryItemId, episodeId, bookTitle: "Book",
      sessionId: "session", queue: [], durationMs: 1_000, chapterIndex: [] });
  const request = (state: "playing" | "paused") =>
    playbackStore.getState().actions.setRequestedPlaybackState(state);
  const report = (state: "playing" | "paused" | "error") =>
    playbackStore.getState().actions.setPlaybackState(state);
  const flush = async () => { await Promise.resolve(); await Promise.resolve(); };

  beforeEach(() => playbackStore.getState().actions.reset());
  afterEach(() => stops.splice(0).forEach((stop) => stop()));

  it("fires once while the start is still being confirmed", async () => {
    const { onPlaying } = watch();
    loadBook();
    playbackStore.getState().actions.setIsPreparingPlayback(true);
    request("playing");
    await flush();
    expect(onPlaying).not.toHaveBeenCalled();
    report("playing");
    report("paused");
    report("playing");
    await flush();
    expect(onPlaying).toHaveBeenCalledTimes(1);
  });

  it("opens once when several taps wait on the same start", async () => {
    const first = watch();
    const second = watch();
    loadBook();
    request("playing");
    report("playing");
    await flush();
    expect(first.onPlaying.mock.calls.length + second.onPlaying.mock.calls.length).toBe(1);
  });

  it("stays silent for a failed start, a Pause, another book, an Episode, or after stopping", async () => {
    const { onPlaying } = watch();
    loadBook();
    request("playing");
    report("error");
    request("paused");
    report("playing");
    loadBook("other");
    request("playing");
    loadBook("book", "episode");
    await flush();
    expect(onPlaying).not.toHaveBeenCalled();
    const stopped = watch();
    stopped.stop();
    loadBook();
    await flush();
    expect(stopped.onPlaying).not.toHaveBeenCalled();
  });
});
