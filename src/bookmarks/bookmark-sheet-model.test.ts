import {
  clampClipRange,
  fitWindowToRange,
  quantizeClipRange,
  resolveBookmarkSheetLifecycle,
  resolveClipSeedFromPoint,
  resolveDefaultBookmarkTitle,
  resolveTranscriptTitle,
  resolveEdgeAutoScroll,
  resolveEdgeBounds,
  resolveFineScrubRate,
  resolveInitialWindow,
  resolvePointSeedSeconds,
  resolvePinchWindow,
  resolvePreviewTailRange,
  resolveSheetResume,
  resolveTickSteps,
  revealInWindow,
  snapToNearestBoundary,
  zoomWindowAround,
} from "./bookmark-sheet-model";

const HOUR = 3600;

describe("seeds", () => {
  it("drops a fresh pin three seconds before the Listening Position", () => {
    expect(resolvePointSeedSeconds(100.6)).toBe(97);
    expect(resolvePointSeedSeconds(1)).toBe(0);
  });

  it("seeds an untouched pin's clip as the last 15 seconds heard", () => {
    expect(
      resolveClipSeedFromPoint({ pinSeconds: 97, anchorSeconds: 100, pinMoved: false, durationSeconds: HOUR }),
    ).toEqual({ startSeconds: 85, endSeconds: 100 });
  });

  it("seeds a moved pin's clip forward from the pin", () => {
    expect(
      resolveClipSeedFromPoint({ pinSeconds: 40, anchorSeconds: 100, pinMoved: true, durationSeconds: HOUR }),
    ).toEqual({ startSeconds: 40, endSeconds: 55 });
  });

  it("keeps seeds valid at the start and end of the media", () => {
    expect(
      resolveClipSeedFromPoint({ pinSeconds: 0, anchorSeconds: 2, pinMoved: false, durationSeconds: HOUR }),
    ).toEqual({ startSeconds: 0, endSeconds: 5 });
    expect(
      resolveClipSeedFromPoint({ pinSeconds: 3595, anchorSeconds: 3598, pinMoved: true, durationSeconds: HOUR }),
    ).toEqual({ startSeconds: 3595, endSeconds: 3600 });
  });
});

describe("range rules", () => {
  it("holds the 5 second minimum against the edge being moved", () => {
    expect(clampClipRange({ startSeconds: 98, endSeconds: 100 }, HOUR, "start")).toEqual({
      startSeconds: 95,
      endSeconds: 100,
    });
    expect(clampClipRange({ startSeconds: 98, endSeconds: 100 }, HOUR, "end")).toEqual({
      startSeconds: 98,
      endSeconds: 103,
    });
  });

  it("holds the one hour maximum", () => {
    expect(clampClipRange({ startSeconds: 0, endSeconds: 5000 }, 10_000, "end").endSeconds).toBe(3600);
    expect(clampClipRange({ startSeconds: 0, endSeconds: 5000 }, 10_000, "start").startSeconds).toBe(1400);
  });

  it("exposes the bounds an edge can travel", () => {
    expect(resolveEdgeBounds("start", { startSeconds: 50, endSeconds: 60 }, HOUR)).toEqual({ min: 0, max: 55 });
    expect(resolveEdgeBounds("end", { startSeconds: 50, endSeconds: 60 }, 70)).toEqual({ min: 55, max: 70 });
  });

  it("floors the start and ceils the end so nothing is clipped off", () => {
    expect(quantizeClipRange({ startSeconds: 10.7, endSeconds: 20.2 }, HOUR)).toEqual({
      startSeconds: 10,
      endSeconds: 21,
    });
    expect(quantizeClipRange({ startSeconds: 10, endSeconds: 20 }, HOUR)).toEqual({
      startSeconds: 10,
      endSeconds: 20,
    });
  });
});

describe("trim window", () => {
  it("centres a point in a one minute window", () => {
    expect(
      resolveInitialWindow({ kind: "point", range: { startSeconds: 600, endSeconds: 600 }, durationSeconds: HOUR }),
    ).toEqual({ startSeconds: 570, spanSeconds: 60 });
  });

  it("fits a clip in the smallest preset with room around it", () => {
    expect(fitWindowToRange({ startSeconds: 100, endSeconds: 130 }, HOUR)).toEqual({
      startSeconds: 85,
      spanSeconds: 60,
    });
    expect(fitWindowToRange({ startSeconds: 0, endSeconds: 3000 }, 10_000).spanSeconds).toBe(3750);
  });

  it("never shows past the media", () => {
    expect(fitWindowToRange({ startSeconds: 0, endSeconds: 20 }, 25)).toEqual({ startSeconds: 0, spanSeconds: 25 });
    expect(
      resolveInitialWindow({ kind: "point", range: { startSeconds: 3590, endSeconds: 3590 }, durationSeconds: HOUR }),
    ).toEqual({ startSeconds: 3540, spanSeconds: 60 });
  });

  it("zooms around a focus point", () => {
    expect(
      zoomWindowAround({
        window: { startSeconds: 570, spanSeconds: 60 },
        nextSpanSeconds: 15,
        focusSeconds: 600,
        durationSeconds: HOUR,
      }),
    ).toEqual({ startSeconds: 592.5, spanSeconds: 15 });
  });

  it("picks readable tick steps", () => {
    expect(resolveTickSteps(15)).toEqual({ major: 5, minor: 1 });
    expect(resolveTickSteps(60)).toEqual({ major: 10, minor: 2 });
    expect(resolveTickSteps(3600)).toEqual({ major: 600, minor: 120 });
  });

  it("auto-scrolls harder the deeper a handle sits in an edge zone", () => {
    expect(resolveEdgeAutoScroll(150, 300)).toBe(0);
    expect(resolveEdgeAutoScroll(0, 300)).toBe(-1);
    expect(resolveEdgeAutoScroll(300, 300)).toBe(1);
    expect(resolveEdgeAutoScroll(282, 300)).toBeCloseTo(0.5);
  });

  it("slows the handle as the finger moves away from the tape", () => {
    expect(resolveFineScrubRate(10)).toBe(1);
    expect(resolveFineScrubRate(-60)).toBe(0.5);
    expect(resolveFineScrubRate(120)).toBe(0.25);
    expect(resolveFineScrubRate(200)).toBe(0.125);
  });
});

describe("snapping", () => {
  it("snaps within a zoom-scaled radius", () => {
    expect(snapToNearestBoundary({ rawSeconds: 100.4, snapPointsSeconds: [100], spanSeconds: 15 })).toEqual({
      seconds: 100,
      snapped: true,
    });
    expect(snapToNearestBoundary({ rawSeconds: 101, snapPointsSeconds: [100], spanSeconds: 15 }).snapped).toBe(false);
    expect(snapToNearestBoundary({ rawSeconds: 103, snapPointsSeconds: [100, 104], spanSeconds: 3600 })).toEqual({
      seconds: 104,
      snapped: true,
    });
  });
});

describe("last 5 seconds", () => {
  it("plays the tail of the clip, or all of a short one", () => {
    expect(resolvePreviewTailRange({ startSeconds: 100, endSeconds: 120 })).toEqual({ startSeconds: 115, endSeconds: 120 });
    expect(resolvePreviewTailRange({ startSeconds: 100, endSeconds: 104 })).toEqual({ startSeconds: 100, endSeconds: 104 });
  });
});

describe("lifecycle", () => {
  it("derives the header state", () => {
    expect(resolveBookmarkSheetLifecycle({ hasSavedRecord: false, isDirty: true, isBusy: false })).toBe("new");
    expect(resolveBookmarkSheetLifecycle({ hasSavedRecord: true, isDirty: false, isBusy: false })).toBe("clean");
    expect(resolveBookmarkSheetLifecycle({ hasSavedRecord: true, isDirty: true, isBusy: false })).toBe("dirty");
    expect(resolveBookmarkSheetLifecycle({ hasSavedRecord: true, isDirty: true, isBusy: true })).toBe("busy");
  });
});

describe("resume after the sheet", () => {
  it("does nothing when the book was not playing at open", () => {
    expect(resolveSheetResume({ wasPlayingAtOpen: false, pausedAtMs: 1, nowMs: 100_000 })).toEqual({
      resume: false,
      applyAutoRewind: false,
    });
  });

  it("resumes without rewinding after a short visit", () => {
    expect(resolveSheetResume({ wasPlayingAtOpen: true, pausedAtMs: 0, nowMs: 30_000 })).toEqual({
      resume: true,
      applyAutoRewind: false,
    });
  });

  it("lets Auto-Rewind apply after a long visit", () => {
    expect(resolveSheetResume({ wasPlayingAtOpen: true, pausedAtMs: 0, nowMs: 61_000 })).toEqual({
      resume: true,
      applyAutoRewind: true,
    });
  });
});

describe("default title", () => {
  it("uses the opening words when a transcript covers the start", () => {
    expect(
      resolveDefaultBookmarkTitle({
        transcriptText: "It was the best of times, it was the worst of times.",
        startSeconds: 10,
        kind: "point",
      }),
    ).toBe("It was the best of times");
    expect(resolveDefaultBookmarkTitle({ transcriptText: "Call me Ishmael.", startSeconds: 10, kind: "clip" })).toBe(
      "Call me Ishmael",
    );
  });

  it("reads only the first sentence and drops spoken filler at its start", () => {
    expect(resolveTranscriptTitle("And so, the ship sailed at dawn. Nobody waved.")).toBe("The ship sailed at dawn");
    expect(resolveTranscriptTitle("Well no.")).toBe("Well no");
    expect(resolveTranscriptTitle('  "Where are you going?" she asked him quietly.')).toBe("Where are you going?");
  });

  it("cuts a long sentence at an early clause break, else on a strong word with an ellipsis", () => {
    expect(
      resolveTranscriptTitle("When the rain finally came, everyone in the village ran outside to dance."),
    ).toBe("When the rain finally came");
    expect(
      resolveTranscriptTitle("The old lighthouse keeper walked along the edge of the cliff every single morning."),
    ).toBe("The old lighthouse keeper walked along…");
  });

  it("returns null for empty text", () => {
    expect(resolveTranscriptTitle("   ")).toBeNull();
  });

  it("falls back to the chapter and time, then to the kind", () => {
    expect(resolveDefaultBookmarkTitle({ chapterTitle: "Chapter 3", startSeconds: 3725, kind: "point" })).toBe(
      "Chapter 3 · 1:02:05",
    );
    expect(resolveDefaultBookmarkTitle({ startSeconds: 65, kind: "clip" })).toBe("Clip · 01:05");
  });
});

describe("reveal in window", () => {
  const duration = 3600;
  // A 15-minute clip from 10:00 to 25:00 seen through a 5-minute window in the middle.
  const clip = { startSeconds: 600, endSeconds: 1500 };
  const window = { startSeconds: 900, spanSeconds: 300 };

  it("Reset scrolls the clip start just inside the left edge", () => {
    const next = revealInWindow({
      window,
      range: { startSeconds: clip.startSeconds, endSeconds: clip.startSeconds },
      align: "start",
      durationSeconds: duration,
    });
    expect(next).toEqual({ startSeconds: 570, spanSeconds: 300 });
  });

  it("Last 5s scrolls the clip end just inside the right edge", () => {
    const next = revealInWindow({
      window,
      range: resolvePreviewTailRange(clip),
      align: "end",
      durationSeconds: duration,
    });
    expect(next).toEqual({ startSeconds: 1230, spanSeconds: 300 });
  });

  it("keeps a window that already shows the range", () => {
    const shown = { startSeconds: 500, spanSeconds: 300 };
    expect(
      revealInWindow({ window: shown, range: { startSeconds: 600, endSeconds: 600 }, align: "start", durationSeconds: duration }),
    ).toBe(shown);
  });

  it("stays inside the media", () => {
    expect(
      revealInWindow({ window, range: { startSeconds: 10, endSeconds: 10 }, align: "start", durationSeconds: duration }),
    ).toEqual({ startSeconds: 0, spanSeconds: 300 });
    expect(
      revealInWindow({ window, range: { startSeconds: 3595, endSeconds: 3600 }, align: "end", durationSeconds: duration }),
    ).toEqual({ startSeconds: 3300, spanSeconds: 300 });
  });
});

describe("pinch zoom", () => {
  const duration = 36_000;
  const base = { anchorSeconds: 1000, focalFraction: 0.5, startSpanSeconds: 300, durationSeconds: duration };

  it("zooms freely around the moment under the fingers", () => {
    expect(resolvePinchWindow({ ...base, scale: 2 })).toEqual({ startSeconds: 925, spanSeconds: 150 });
    expect(resolvePinchWindow({ ...base, scale: 0.8 })).toEqual({ startSeconds: 812.5, spanSeconds: 375 });
  });

  it("pans with the fingers: the anchor follows the focal point", () => {
    expect(resolvePinchWindow({ ...base, scale: 1, focalFraction: 0.25 })).toEqual({ startSeconds: 925, spanSeconds: 300 });
  });

  it("stays between the smallest and largest presets", () => {
    expect(resolvePinchWindow({ ...base, scale: 100 }).spanSeconds).toBe(15);
    expect(resolvePinchWindow({ ...base, scale: 0.01 }).spanSeconds).toBe(3600);
  });

  it("never zooms out past a short book, nor scrolls off either end", () => {
    expect(resolvePinchWindow({ ...base, scale: 0.01, durationSeconds: 1200 })).toEqual({ startSeconds: 0, spanSeconds: 1200 });
    expect(resolvePinchWindow({ ...base, anchorSeconds: 5, scale: 1 }).startSeconds).toBe(0);
  });
});
