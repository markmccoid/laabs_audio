jest.mock("@/player/playback-store", () => ({
  usePlaybackStore: jest.fn(),
}));

import { displayedListeningPositionStore } from "./displayed-listening-position";

describe("displayedListeningPositionStore local override protection", () => {
  beforeEach(() => {
    displayedListeningPositionStore.getState().actions.clearAll();
  });

  it("ignores late server progress when resume resolution is backed by overriding local evidence", () => {
    displayedListeningPositionStore.getState().actions.setResumeResolution({
      libraryItemId: "book-1",
      positionMs: 0,
      durationMs: 600_000,
      hasLocalEvidence: true,
    });

    displayedListeningPositionStore.getState().actions.acceptFreshServerProgress({
      libraryItemId: "book-1",
      positionMs: 300_000,
      durationMs: 600_000,
    });

    const record = displayedListeningPositionStore.getState().byLibraryItemId["book-1"];
    expect(record?.positionMs).toBe(0);
    expect(record?.chosenResumePositionMs).toBe(0);
    expect(record?.source).toBe("resume_resolution");
  });

  it("still accepts advancing fresh server progress when resume resolution has no overriding local evidence", () => {
    displayedListeningPositionStore.getState().actions.setResumeResolution({
      libraryItemId: "book-1",
      positionMs: 60_000,
      durationMs: 600_000,
    });

    displayedListeningPositionStore.getState().actions.acceptFreshServerProgress({
      libraryItemId: "book-1",
      positionMs: 300_000,
      durationMs: 600_000,
    });

    const record = displayedListeningPositionStore.getState().byLibraryItemId["book-1"];
    expect(record?.positionMs).toBe(300_000);
    expect(record?.chosenResumePositionMs).toBe(300_000);
    expect(record?.source).toBe("fresh_server_progress");
  });
});
