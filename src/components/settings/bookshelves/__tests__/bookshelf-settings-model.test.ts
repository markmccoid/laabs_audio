import {
  getShelfNameError,
  toBookBookshelfSettingsItem,
  toMissingPodcastPlaylistSettingsItem,
  toPodcastBookshelfSettingsItem,
} from "../bookshelf-settings-model";
import type { BookshelfSettingsItem } from "../bookshelf-settings-types";

describe("bookshelf settings view models", () => {
  it("preserves the audiobook derived shelf presentation", () => {
    expect(
      toBookBookshelfSettingsItem({
        kind: "derived",
        id: "continueListening",
        title: "Continue Listening",
        books: [],
        homeItemCount: 15,
        isVisible: true,
        emptyMessage: "Empty",
      }),
    ).toEqual({
      id: "continueListening",
      title: "Continue Listening",
      kindTone: "derived",
      homeItemCount: 15,
      isVisible: true,
      syncStatus: null,
    });
  });

  it("maps podcast device shelves into the shared custom visual tone", () => {
    expect(
      toPodcastBookshelfSettingsItem({
        kind: "deviceEpisode",
        id: "podcast-shelf:1",
        title: "Commute",
        episodes: [],
        episodeKeys: [],
        homeItemCount: 10,
        isVisible: false,
        isSortable: true,
        emptyMessage: "Empty",
      }),
    ).toMatchObject({
      kindTone: "custom",
      isVisible: false,
    });
  });

  it("retains missing podcast playlists for settings", () => {
    expect(
      toMissingPodcastPlaylistSettingsItem({
        kind: "playlistEpisode",
        id: "playlist:abs-1",
        absPlaylistId: "abs-1",
        name: "Remote list",
        description: null,
        episodeKeys: [],
        createdAt: 1,
        updatedAt: 2,
        serverUpdatedAt: null,
        lastServerSyncAt: 3,
        missingOnServerAt: 4,
        syncState: "missing",
      }),
    ).toMatchObject({
      isVisible: false,
      syncStatus: { label: "Missing", tone: "warning" },
    });
  });
});

describe("getShelfNameError", () => {
  const shelf = (id: string, title: string, isVisible = true): BookshelfSettingsItem => ({
    id,
    title,
    kindTone: "custom",
    homeItemCount: 15,
    isVisible,
    syncStatus: null,
  });
  const lists = {
    shelves: [shelf("discover", "Discover"), shelf("a", "Sci Fi"), shelf("b", "Later", false)],
    suppressedShelves: [
      { id: "playlist:1", title: "Next Up", itemLabel: "3 books", isMissing: false },
      { id: "playlist:2", title: "Gone", itemLabel: "", isMissing: true },
    ],
  };

  it("finds a shelf with the same name, whatever its capitals and spacing", () => {
    expect(getShelfNameError("  sci  FI ", lists)).toContain("“Sci Fi”");
    expect(getShelfNameError("DISCOVER", lists)).toContain("“Discover”");
  });

  it("says when that shelf isn't on Home", () => {
    expect(getShelfNameError("later", lists)).toContain("not on Home");
  });

  it("counts playlists removed from the app, unless the server no longer has them", () => {
    expect(getShelfNameError("next up", lists)).toContain("removed from the app");
    expect(getShelfNameError("gone", lists)).toBeNull();
  });

  it("allows a new name, no name yet, and other capitals for the shelf being renamed", () => {
    expect(getShelfNameError("Sci Fi 2", lists)).toBeNull();
    expect(getShelfNameError(" ", lists)).toBeNull();
    expect(getShelfNameError("SCI FI", lists, "a")).toBeNull();
    expect(getShelfNameError("Discover", lists, "a")).not.toBeNull();
  });
});
