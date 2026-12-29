import {
  clampPercent,
  formatBookDuration,
  formatBookmarkCountSublabel,
  formatSeriesBadgeLabel,
  formatShelfCountSublabel,
  resolveAudioFilesTotalBytes,
  resolveDownloadTilePresentation,
  resolvePlaybackSourceBadge,
  resolvePrimaryPlayLabel,
  selectInlineAuthorBookIds,
} from "./book-detail-formatters";

describe("book-detail-formatters", () => {
  describe("formatBookDuration", () => {
    it("formats hours and minutes cleanly", () => {
      expect(formatBookDuration(8 * 3600 + 16 * 60)).toBe("8h 16m");
      expect(formatBookDuration(2 * 3600 + 5 * 60)).toBe("2h 05m");
      expect(formatBookDuration(3 * 3600)).toBe("3h");
      expect(formatBookDuration(49 * 60)).toBe("49m");
      expect(formatBookDuration(0)).toBe("0m");
      expect(formatBookDuration(null)).toBe("0m");
    });
  });

  describe("formatSeriesBadgeLabel", () => {
    it("appends Book #sequence when sequence is present", () => {
      expect(formatSeriesBadgeLabel("Stormlight Archive", "2")).toBe(
        "Stormlight Archive · Book 2",
      );
      expect(formatSeriesBadgeLabel("Dune", "Book 1")).toBe("Dune · Book 1");
      expect(formatSeriesBadgeLabel("Standalone Series", null)).toBe("Standalone Series");
      expect(formatSeriesBadgeLabel("Standalone Series", "  ")).toBe("Standalone Series");
    });
  });

  describe("resolvePrimaryPlayLabel", () => {
    it("picks the right action copy for playback state", () => {
      expect(
        resolvePrimaryPlayLabel({ action: "pause", isInProgress: true, isFinished: false }),
      ).toBe("Pause");
      expect(
        resolvePrimaryPlayLabel({ action: "play", isInProgress: true, isFinished: false }),
      ).toBe("Continue");
      expect(
        resolvePrimaryPlayLabel({ action: "play", isInProgress: false, isFinished: true }),
      ).toBe("Listen Again");
      expect(
        resolvePrimaryPlayLabel({ action: "play", isInProgress: false, isFinished: false }),
      ).toBe("Listen");
    });
  });

  describe("resolvePlaybackSourceBadge", () => {
    it("distinguishes Offline, On Device, and Stream", () => {
      expect(
        resolvePlaybackSourceBadge({
          isOffline: true,
          isLocalOnly: false,
          hasPlayableLocalDownload: false,
          isViewedBookActive: false,
        }),
      ).toBe("Offline");

      expect(
        resolvePlaybackSourceBadge({
          isOffline: true,
          isLocalOnly: false,
          hasPlayableLocalDownload: true,
          isViewedBookActive: false,
        }),
      ).toBe("On Device");

      expect(
        resolvePlaybackSourceBadge({
          isOffline: false,
          isLocalOnly: false,
          hasPlayableLocalDownload: true,
          isViewedBookActive: true,
          activeTrackIsLocal: false,
        }),
      ).toBe("Stream");

      expect(
        resolvePlaybackSourceBadge({
          isOffline: false,
          isLocalOnly: false,
          hasPlayableLocalDownload: false,
          isViewedBookActive: false,
        }),
      ).toBe("Stream");
    });
  });

  describe("resolveAudioFilesTotalBytes", () => {
    it("sums known audio file sizes and returns null when none are known", () => {
      expect(
        resolveAudioFilesTotalBytes([
          { metadata: { size: 100 * 1024 * 1024 } },
          { metadata: { size: 50 * 1024 * 1024 } },
        ]),
      ).toBe(150 * 1024 * 1024);
      expect(resolveAudioFilesTotalBytes([{ metadata: { size: null } }])).toBeNull();
      expect(resolveAudioFilesTotalBytes(null)).toBeNull();
    });
  });

  describe("resolveDownloadTilePresentation", () => {
    it("formats downloaded, downloading, queued, failed, and available states", () => {
      expect(
        resolveDownloadTilePresentation({
          isFullyDownloaded: true,
          isDownloading: false,
          progressPercent: 100,
          totalBytes: null,
        }),
      ).toEqual({ label: "Downloaded", sublabel: "Offline ready", tone: "downloaded" });

      expect(
        resolveDownloadTilePresentation({
          isFullyDownloaded: true,
          isDownloading: false,
          progressPercent: 100,
          totalBytes: 256 * 1024 * 1024,
        }),
      ).toEqual({ label: "Downloaded", sublabel: "256.00 MB", tone: "downloaded" });

      expect(
        resolveDownloadTilePresentation({
          isFullyDownloaded: false,
          isDownloading: true,
          progressPercent: 42.4,
        }),
      ).toEqual({ label: "Downloading", sublabel: "42%", tone: "downloading" });

      expect(
        resolveDownloadTilePresentation({
          isFullyDownloaded: false,
          isDownloading: false,
          isQueued: true,
          progressPercent: 0,
        }),
      ).toEqual({ label: "Queued", sublabel: "Waiting", tone: "queued" });

      expect(
        resolveDownloadTilePresentation({
          isFullyDownloaded: false,
          isDownloading: false,
          hasFailed: true,
          progressPercent: 0,
        }),
      ).toEqual({ label: "Download", sublabel: "Failed", tone: "failed" });

      expect(
        resolveDownloadTilePresentation({
          isFullyDownloaded: false,
          isDownloading: false,
          progressPercent: 0,
          totalBytes: 1024 * 1024 * 120,
        }),
      ).toEqual({ label: "Download", sublabel: "120.00 MB", tone: "available" });
    });
  });

  describe("counts and author slicing", () => {
    it("formats bookmark and shelf sublabels", () => {
      expect(formatBookmarkCountSublabel(0)).toBe("None");
      expect(formatBookmarkCountSublabel(3)).toBe("3 saved");
      expect(formatShelfCountSublabel(0)).toBe("Add");
      expect(formatShelfCountSublabel(1)).toBe("1 shelf");
      expect(formatShelfCountSublabel(2)).toBe("2 shelves");
    });

    it("excludes the current book and caps inline author items", () => {
      const result = selectInlineAuthorBookIds(["a", "b", "c", "d", "e"], "b", 2);
      expect(result).toEqual({ inlineIds: ["a", "c"], otherCount: 4 });
    });

    it("clamps download percentages cleanly", () => {
      expect(clampPercent(-5)).toBe(0);
      expect(clampPercent(150)).toBe(100);
      expect(clampPercent(Number.NaN)).toBe(0);
    });
  });
});
