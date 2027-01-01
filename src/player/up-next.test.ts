import { playbackStore } from "./playback-store";
import { startUpNext } from "./up-next-runtime";
import { restoreUpNextItems, selectUpNextItems, upNextStore } from "./up-next-store";

jest.mock("../store/mmkv-storage", () => ({
  mmkvStorage: { getItem: () => null, setItem: jest.fn(), removeItem: jest.fn() },
}));
jest.mock("../auth/auth-store", () => ({ authStore: { getState: () => ({}) } }));
jest.mock("../store/device-books-store", () => ({ selectHomeShelfScopeKey: () => "home" }));

const { actions } = upNextStore.getState();
const ids = (scopeKey = "home") =>
  selectUpNextItems(upNextStore.getState(), scopeKey).map((item) => item.libraryItemId);
const add = (...bookIds: string[]) =>
  bookIds.forEach((libraryItemId) => actions.addToEnd("home", { libraryItemId }));

beforeEach(() => upNextStore.setState({ itemsByScope: {} }));

describe("Up Next list", () => {
  it("adds to the end, and leaves a book already there in place", () => {
    add("a", "b", "a");
    expect(ids()).toEqual(["a", "b"]);
  });

  it("puts Play Next first, moving a book that is already there", () => {
    add("a", "b");
    actions.playNext("home", { libraryItemId: "b" });
    actions.playNext("home", { libraryItemId: "c" });
    expect(ids()).toEqual(["c", "b", "a"]);
  });

  it("reorders without losing or inventing books", () => {
    add("a", "b", "c");
    actions.reorder("home", ["c", "gone", "b", "a", "c"]);
    expect(ids()).toEqual(["c", "b", "a"]);
  });

  it("keeps the place of a hidden book when the others are reordered", () => {
    add("a", "playing", "b", "c");
    actions.reorder("home", ["c", "a", "b"]);
    expect(ids()).toEqual(["c", "playing", "a", "b"]);
  });

  it("keeps each sign-in and library apart", () => {
    add("a");
    actions.addToEnd("other", { libraryItemId: "a" });
    actions.clear("home");
    expect(ids()).toEqual([]);
    expect(ids("other")).toEqual(["a"]);
    add("a");
    actions.removeFromAllScopes("a");
    expect(upNextStore.getState().itemsByScope).toEqual({});
  });

  it("restores only readable entries", () => {
    expect(restoreUpNextItems(["x"])).toEqual({});
    const restored = restoreUpNextItems({
      home: [null, {}, { libraryItemId: "a", title: 4 }, { libraryItemId: "a" }],
      empty: [],
      broken: "x",
    });
    expect(restored).toEqual({
      home: [{ libraryItemId: "a", title: null, author: null, addedAt: 0 }],
    });
  });
});

describe("Up Next while books play", () => {
  let stop: () => void;
  const report = (state: Partial<ReturnType<typeof playbackStore.getState>>) =>
    playbackStore.setState(state);

  beforeEach(() => {
    report({
      libraryItemId: "current",
      episodeId: null,
      playbackState: "paused",
      requestedPlaybackState: "paused",
    });
    add("a", "b");
    stop = startUpNext();
  });
  afterEach(() => stop());

  it("keeps a started book's place while the listener moves between books", () => {
    report({ libraryItemId: "a", playbackState: "playing", requestedPlaybackState: "playing" });
    report({ libraryItemId: "current" });
    report({ libraryItemId: "b", playbackState: "paused", requestedPlaybackState: "paused" });
    expect(ids()).toEqual(["a", "b"]);
  });

  const end = (libraryItemId: string) =>
    playbackStore.getState().actions.endSession({
      libraryItemId,
      bookTitle: null,
      positionMs: 1,
      trackPositionMs: 1,
      durationMs: 1,
      trackDurationMs: 1,
      currentTrackIndex: 0,
      currentChapterId: null,
    });

  it("drops a book when it ends, from any place in the list", () => {
    report({ libraryItemId: "b", playbackState: "playing", requestedPlaybackState: "playing" });
    end("b");
    expect(ids()).toEqual(["a"]);
  });

  it("is left alone when a book outside the list, or an episode, ends", () => {
    end("current");
    report({ libraryItemId: "a", episodeId: "episode", playbackState: "playing" });
    report({ playbackState: "ended" });
    expect(ids()).toEqual(["a", "b"]);
  });
});
