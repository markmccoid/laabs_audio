/**
 * Pure model for the two-detent Bookmark Sheet (ADR 0047, revised by the plan review).
 *
 * Everything here is React-free so it can be unit tested, and the functions the Tape
 * runs on the UI thread are marked as worklets.
 *
 * Positions are canonical whole seconds (CONTEXT.md). The tape works in fractional
 * seconds while a finger is down; `quantizeClipRange` turns a released range into the
 * stored one by flooring the start and ceiling the end, so rounding never cuts the
 * first or last syllable.
 */

export type BookmarkSheetKind = "point" | "clip";
export type ClipEdge = "start" | "end";
export type ClipRange = { startSeconds: number; endSeconds: number };
export type TrimWindow = { startSeconds: number; spanSeconds: number };

export const MIN_CLIP_SECONDS = 5;
export const MAX_CLIP_SECONDS = 3600;
/** Trim Window zoom presets: 15s · 1m · 5m · 15m · 60m. */
export const ZOOM_SPANS_SECONDS = [15, 60, 300, 900, 3600] as const;
/** A fresh Point Bookmark lands a little before "now": people react late. */
export const POINT_LOOKBACK_SECONDS = 3;
/** Length of the clip seeded when a point becomes a clip. */
export const CLIP_SEED_SECONDS = 15;
/** "Last 5s" preview: hear how the clip ends. */
export const PREVIEW_TAIL_SECONDS = 5;
/**
 * A sheet visit shorter than this resumes without Auto-Rewind: the listener just
 * heard the audio, so rewinding would replay what they already know.
 */
export const SHEET_AUTO_REWIND_GRACE_MS = 60_000;
/** Fraction of the tape width at either edge where a dragged handle auto-scrolls. */
export const EDGE_AUTO_SCROLL_ZONE = 0.12;

const clamp = (value: number, min: number, max: number) => {
  "worklet";
  return Math.max(min, Math.min(max, value));
};

// ---------------------------------------------------------------------------
// Seeds
// ---------------------------------------------------------------------------

/** Where a fresh Point Bookmark pin lands for a Listening Position. */
export const resolvePointSeedSeconds = (listeningSeconds: number) =>
  Math.max(0, Math.floor(listeningSeconds - POINT_LOOKBACK_SECONDS));

/**
 * The Clip Range seeded when a Point Bookmark becomes a Clip.
 *
 * - Pin untouched: the clip ends where the listener was ("the last 15 seconds"),
 *   because a fresh bookmark is almost always about something just heard.
 * - Pin moved: the listener chose a moment, so the clip starts at the pin.
 */
export const resolveClipSeedFromPoint = ({
  pinSeconds,
  anchorSeconds,
  pinMoved,
  durationSeconds,
}: {
  pinSeconds: number;
  /** The Listening Position when the sheet opened. */
  anchorSeconds: number;
  pinMoved: boolean;
  durationSeconds: number;
}): ClipRange => {
  const duration = Math.max(MIN_CLIP_SECONDS, durationSeconds);
  if (!pinMoved) {
    const end = clamp(Math.ceil(Math.max(anchorSeconds, MIN_CLIP_SECONDS)), MIN_CLIP_SECONDS, duration);
    const start = Math.max(0, end - CLIP_SEED_SECONDS);
    return clampClipRange({ startSeconds: start, endSeconds: end }, duration);
  }
  const start = Math.floor(pinSeconds);
  return clampClipRange(
    { startSeconds: start, endSeconds: start + CLIP_SEED_SECONDS },
    duration,
    "end",
  );
};

// ---------------------------------------------------------------------------
// Range rules
// ---------------------------------------------------------------------------

/**
 * Enforce `0 <= start`, `end <= duration` and `5s <= end - start <= 3600s`.
 * `movedEdge` says which edge the user is moving; the other edge stays put unless
 * it has to move to keep the range valid.
 */
export const clampClipRange = (
  range: ClipRange,
  durationSeconds: number,
  movedEdge?: ClipEdge,
): ClipRange => {
  "worklet";
  const duration = Math.max(MIN_CLIP_SECONDS, durationSeconds);
  let start = clamp(range.startSeconds, 0, duration - MIN_CLIP_SECONDS);
  let end = clamp(range.endSeconds, MIN_CLIP_SECONDS, duration);
  if (movedEdge === "start") {
    start = clamp(start, Math.max(0, end - MAX_CLIP_SECONDS), end - MIN_CLIP_SECONDS);
  } else if (movedEdge === "end") {
    end = clamp(end, start + MIN_CLIP_SECONDS, Math.min(duration, start + MAX_CLIP_SECONDS));
  } else {
    if (end - start < MIN_CLIP_SECONDS) end = Math.min(duration, start + MIN_CLIP_SECONDS);
    if (end - start < MIN_CLIP_SECONDS) start = Math.max(0, end - MIN_CLIP_SECONDS);
    if (end - start > MAX_CLIP_SECONDS) end = start + MAX_CLIP_SECONDS;
  }
  return { startSeconds: start, endSeconds: end };
};

/** The bounds an edge may move within while the other edge stays put. */
export const resolveEdgeBounds = (
  edge: ClipEdge,
  range: ClipRange,
  durationSeconds: number,
) => {
  "worklet";
  if (edge === "start") {
    return {
      min: Math.max(0, range.endSeconds - MAX_CLIP_SECONDS),
      max: Math.max(0, range.endSeconds - MIN_CLIP_SECONDS),
    };
  }
  return {
    min: Math.min(durationSeconds, range.startSeconds + MIN_CLIP_SECONDS),
    max: Math.min(durationSeconds, range.startSeconds + MAX_CLIP_SECONDS),
  };
};

/** Whole-second storage: floor the start, ceil the end, keep the minimum length. */
export const quantizeClipRange = (range: ClipRange, durationSeconds: number): ClipRange => {
  const duration = Math.max(MIN_CLIP_SECONDS, Math.floor(durationSeconds));
  const start = clamp(Math.floor(range.startSeconds + 1e-6), 0, duration - MIN_CLIP_SECONDS);
  let end = clamp(Math.ceil(range.endSeconds - 1e-6), start + MIN_CLIP_SECONDS, duration);
  if (end - start > MAX_CLIP_SECONDS) end = start + MAX_CLIP_SECONDS;
  return { startSeconds: start, endSeconds: end };
};

export const quantizePointSeconds = (seconds: number, durationSeconds: number) =>
  clamp(Math.round(seconds), 0, Math.max(0, Math.floor(durationSeconds)));

// ---------------------------------------------------------------------------
// Trim Window
// ---------------------------------------------------------------------------

/** A span never exceeds the media (but stays at least the smallest preset). */
export const resolveEffectiveSpan = (spanSeconds: number, durationSeconds: number) => {
  "worklet";
  return Math.max(ZOOM_SPANS_SECONDS[0], Math.min(spanSeconds, Math.max(durationSeconds, ZOOM_SPANS_SECONDS[0])));
};

export const clampWindowStart = (
  startSeconds: number,
  spanSeconds: number,
  durationSeconds: number,
) => {
  "worklet";
  return clamp(startSeconds, 0, Math.max(0, durationSeconds - spanSeconds));
};

/** Window that shows a range with breathing room: the smallest preset at least 1.5× its length. */
export const fitWindowToRange = (range: ClipRange, durationSeconds: number): TrimWindow => {
  const length = Math.max(1, range.endSeconds - range.startSeconds);
  const preset = ZOOM_SPANS_SECONDS.find((span) => span >= length * 1.5);
  const span = resolveEffectiveSpan(preset ?? length * 1.25, durationSeconds);
  const center = (range.startSeconds + range.endSeconds) / 2;
  return {
    startSeconds: clampWindowStart(center - span / 2, span, durationSeconds),
    spanSeconds: span,
  };
};

export const resolveInitialWindow = ({
  kind,
  range,
  durationSeconds,
}: {
  kind: BookmarkSheetKind;
  range: ClipRange;
  durationSeconds: number;
}): TrimWindow => {
  if (kind === "clip") return fitWindowToRange(range, durationSeconds);
  const span = resolveEffectiveSpan(60, durationSeconds);
  return {
    startSeconds: clampWindowStart(range.startSeconds - span / 2, span, durationSeconds),
    spanSeconds: span,
  };
};

/** Change zoom while keeping `focusSeconds` at the same place on screen. */
export const zoomWindowAround = ({
  window,
  nextSpanSeconds,
  focusSeconds,
  durationSeconds,
}: {
  window: TrimWindow;
  nextSpanSeconds: number;
  focusSeconds: number;
  durationSeconds: number;
}): TrimWindow => {
  const span = resolveEffectiveSpan(nextSpanSeconds, durationSeconds);
  const fraction = clamp((focusSeconds - window.startSeconds) / window.spanSeconds, 0, 1);
  return {
    startSeconds: clampWindowStart(focusSeconds - fraction * span, span, durationSeconds),
    spanSeconds: span,
  };
};

/** Major (labelled) and minor tick spacing for a span: roughly 4–6 labels across. */
export const resolveTickSteps = (spanSeconds: number) => {
  "worklet";
  const majors = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200];
  let major = majors[majors.length - 1];
  for (let index = 0; index < majors.length; index += 1) {
    if (majors[index] >= spanSeconds / 6) {
      major = majors[index];
      break;
    }
  }
  const divisions = major % 60 === 0 && major <= 120 ? 4 : major === 15 ? 3 : 5;
  return { major, minor: major / divisions };
};

/**
 * Edge auto-scroll speed while a dragged handle sits near an edge of the tape:
 * -1..1, in Trim Window spans per second, growing with depth into the edge zone.
 */
export const resolveEdgeAutoScroll = (handleX: number, width: number) => {
  "worklet";
  if (width <= 0) return 0;
  const zone = width * EDGE_AUTO_SCROLL_ZONE;
  if (handleX < zone) return -clamp((zone - handleX) / zone, 0, 1);
  if (handleX > width - zone) return clamp((handleX - (width - zone)) / zone, 0, 1);
  return 0;
};

/** Fine Scrubbing (same steps as the Chapter Scrubber): slower further from the tape. */
export const resolveFineScrubRate = (verticalDistance: number) => {
  "worklet";
  const distance = Math.abs(verticalDistance);
  if (distance >= 150) return 0.125;
  if (distance >= 100) return 0.25;
  if (distance >= 50) return 0.5;
  return 1;
};

// ---------------------------------------------------------------------------
// Snapping
// ---------------------------------------------------------------------------

/** Magnetic radius that scales with zoom: 0.5s at 15s, 4s at 60m. */
export const resolveSnapRadius = (spanSeconds: number) => clamp(spanSeconds * 0.025, 0.5, 4);

export const snapToNearestBoundary = ({
  rawSeconds,
  snapPointsSeconds,
  spanSeconds,
}: {
  rawSeconds: number;
  snapPointsSeconds: readonly number[];
  spanSeconds: number;
}): { seconds: number; snapped: boolean } => {
  const radius = resolveSnapRadius(spanSeconds);
  let best: number | null = null;
  for (const point of snapPointsSeconds) {
    const distance = Math.abs(point - rawSeconds);
    if (distance <= radius && (best === null || distance < Math.abs(best - rawSeconds))) {
      best = point;
    }
  }
  return best === null ? { seconds: rawSeconds, snapped: false } : { seconds: best, snapped: true };
};

// ---------------------------------------------------------------------------
// Preview
// ---------------------------------------------------------------------------

/** The last few seconds of a clip (the whole clip when it is shorter). */
export const resolvePreviewTailRange = (range: ClipRange, tailSeconds = PREVIEW_TAIL_SECONDS): ClipRange => ({
  startSeconds: Math.max(range.startSeconds, range.endSeconds - tailSeconds),
  endSeconds: range.endSeconds,
});

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------

export type BookmarkSheetLifecycle = "new" | "clean" | "dirty" | "busy";

/**
 * - new: nothing saved yet → Cancel / Save
 * - clean: saved and unchanged → Done
 * - dirty: saved with edits → Revert / Save (and a guard on swipe-to-dismiss)
 * - busy: saving or exporting → everything waits
 */
export const resolveBookmarkSheetLifecycle = ({
  hasSavedRecord,
  isDirty,
  isBusy,
}: {
  hasSavedRecord: boolean;
  isDirty: boolean;
  isBusy: boolean;
}): BookmarkSheetLifecycle => {
  if (isBusy) return "busy";
  if (!hasSavedRecord) return "new";
  return isDirty ? "dirty" : "clean";
};

/**
 * What closing the sheet does to Active Playback. The sheet pauses playing audio when
 * it opens (without recording a Listening Interruption), so on close: resume if it was
 * playing, and let the listener's Auto-Rewind rules apply only after a long visit.
 */
export const resolveSheetResume = ({
  wasPlayingAtOpen,
  pausedAtMs,
  nowMs,
}: {
  wasPlayingAtOpen: boolean;
  pausedAtMs: number | null;
  nowMs: number;
}): { resume: boolean; applyAutoRewind: boolean } => {
  if (!wasPlayingAtOpen || pausedAtMs === null) {
    return { resume: false, applyAutoRewind: false };
  }
  return { resume: true, applyAutoRewind: nowMs - pausedAtMs >= SHEET_AUTO_REWIND_GRACE_MS };
};

// ---------------------------------------------------------------------------
// Default title
// ---------------------------------------------------------------------------

const TITLE_WORDS = 7;

export const formatTitleClock = (seconds: number) => {
  const total = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const mm = hours > 0 ? String(minutes).padStart(2, "0") : String(minutes);
  return `${hours > 0 ? `${hours}:` : ""}${mm}:${String(secs).padStart(2, "0")}`;
};

/**
 * Suggested title: the opening words at the start when a transcript covers it,
 * otherwise "{Chapter} · {time}", otherwise "Bookmark · {time}".
 */
export const resolveDefaultBookmarkTitle = ({
  transcriptText,
  chapterTitle,
  startSeconds,
  kind,
}: {
  transcriptText?: string | null;
  chapterTitle?: string | null;
  startSeconds: number;
  kind: BookmarkSheetKind;
}) => {
  const words = (transcriptText ?? "").replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  if (words.length) {
    const opening = words.slice(0, TITLE_WORDS).join(" ").replace(/[\s,;:.!?-]+$/, "");
    return words.length > TITLE_WORDS ? `${opening}…` : opening;
  }
  const label = chapterTitle?.trim() || (kind === "clip" ? "Clip" : "Bookmark");
  return `${label} · ${formatTitleClock(startSeconds)}`;
};

/** Chapter containing a position, for titles and the chapter readout. */
export const findChapterAt = <T extends { startSeconds: number; endSeconds: number }>(
  chapters: readonly T[],
  seconds: number,
): T | null => chapters.find((chapter) => seconds >= chapter.startSeconds && seconds < chapter.endSeconds) ?? null;
