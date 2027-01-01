import { playbackStore } from "./playback-store";
import { selectUpNextNowPlayingBookId, selectUpNextNowPlayingId } from "./up-next-now-playing";

const mockIsFinished = jest.fn((_libraryItemId: string) => false);
jest.mock("../store/mmkv-storage", () => ({
  mmkvStorage: { getItem: () => null, setItem: jest.fn(), removeItem: jest.fn() },
}));
jest.mock("./finished-book-start-over", () => ({
  isAudiobookFinishedAtTapTime: (libraryItemId: string) => mockIsFinished(libraryItemId),
}));

const initial = playbackStore.getState();
const withState = (patch: object) => ({ ...initial, libraryItemId: "a", ...patch });

describe("Up Next now playing", () => {
  beforeEach(() => mockIsFinished.mockReturnValue(false));

  it("shows the player's book, playing or paused", () => {
    expect(selectUpNextNowPlayingId(withState({ playbackState: "playing" }))).toBe("a");
    expect(selectUpNextNowPlayingId(withState({ playbackState: "paused" }))).toBe("a");
  });

  it("shows nothing once the book has ended", () => {
    expect(selectUpNextNowPlayingId(withState({ playbackState: "ended" }))).toBeNull();
  });

  it("shows nothing for a finished book loaded again at launch", () => {
    mockIsFinished.mockReturnValue(true);
    expect(selectUpNextNowPlayingId(withState({ playbackState: "paused" }))).toBeNull();
  });

  it("shows an episode, without hiding a book for it", () => {
    const state = withState({ episodeId: "e", playbackState: "playing" });
    expect(selectUpNextNowPlayingId(state)).toBe("a");
    expect(selectUpNextNowPlayingBookId(state)).toBeNull();
  });
});
