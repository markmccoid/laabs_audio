/**
 * Sentence-gap trim for exported clips.
 *
 * Clip Ranges are whole seconds (ADR 0035): a Read-Along selection floors its
 * start and ceils its end. When the selected sentence ends at 30.35s and the
 * next begins at 30.70s, the ceiled end of 31s carries the first word of the
 * next sentence into the clip (and the mirror case at the start carries the
 * tail of the previous one).
 *
 * Export undoes only that rounding slack, using the Book Transcript already on
 * the device; nothing extra is stored, so playback and sync are untouched. A
 * boundary moves only when all of these hold:
 *
 * - a transcript segment straddles it and reaches no more than one second into
 *   the clip (the most whole-second rounding can add);
 * - there is silence between that segment and the clip's own speech;
 * - the cut lands in the middle of that silence, never more than one second in;
 * - the clip stays at least `minDurationSeconds` long.
 *
 * Anything else leaves the range exactly as it was. It applies to every clip in
 * a transcribed book, not only Read-Along ones: a hand-made clip that runs a
 * few tenths into the next sentence is tidied the same way.
 */

export type TrimSegment = {
  startMs: number;
  endMs: number;
};

export type TrimRange = {
  startSeconds: number;
  endSeconds: number;
};

/** The most whole-second rounding can add at either end of a Clip Range. */
const ROUNDING_SLACK_MS = 1000;

const toMs = (seconds: number) => Math.round(seconds * 1000);

/** Where to end the clip, or null to leave the end alone. */
const resolveTrimmedEndMs = (segments: TrimSegment[], startMs: number, endMs: number) => {
  // The first segment that only reaches into the clip's last second.
  const bleeding = segments.find(
    (segment) =>
      segment.startMs > startMs &&
      segment.startMs > endMs - ROUNDING_SLACK_MS &&
      segment.startMs < endMs &&
      segment.endMs > endMs,
  );
  if (!bleeding) return null;

  const before = segments.filter((segment) => segment.startMs < bleeding.startMs);
  const previousEndMs = before.length ? Math.max(...before.map((segment) => segment.endMs)) : null;
  // No silence between the clip's speech and the bleeding segment: nowhere to cut.
  if (previousEndMs !== null && previousEndMs > bleeding.startMs) return null;

  const floorMs = endMs - ROUNDING_SLACK_MS;
  if (previousEndMs === null) return floorMs;
  return Math.max(floorMs, Math.round((previousEndMs + bleeding.startMs) / 2));
};

/** Where to start the clip, or null to leave the start alone. */
const resolveTrimmedStartMs = (segments: TrimSegment[], startMs: number, endMs: number) => {
  // The segment that began before the clip and ends in its first second.
  const trailing = segments
    .filter(
      (segment) =>
        segment.startMs < startMs &&
        segment.endMs > startMs &&
        segment.endMs < startMs + ROUNDING_SLACK_MS &&
        segment.endMs < endMs,
    )
    .reduce<TrimSegment | null>(
      (latest, segment) => (!latest || segment.endMs > latest.endMs ? segment : latest),
      null,
    );
  if (!trailing) return null;

  const after = segments.filter(
    (segment) => segment !== trailing && segment.endMs > trailing.endMs,
  );
  const nextStartMs = after.length ? Math.min(...after.map((segment) => segment.startMs)) : null;
  if (nextStartMs !== null && nextStartMs < trailing.endMs) return null;

  const ceilingMs = startMs + ROUNDING_SLACK_MS;
  if (nextStartMs === null) return ceilingMs;
  return Math.min(ceilingMs, Math.round((trailing.endMs + nextStartMs) / 2));
};

/**
 * The range to export: `range` with any rounding bleed into neighbouring
 * sentences cut at the silence between them. Pure; `segments` may be the whole
 * book or just those near the range, in any order.
 */
export const trimClipRangeToSentenceGaps = (
  segments: readonly TrimSegment[],
  range: TrimRange,
  options?: { minDurationSeconds?: number },
): TrimRange => {
  const startMs = toMs(range.startSeconds);
  const endMs = toMs(range.endSeconds);
  if (!(endMs > startMs)) return range;

  const minDurationMs = toMs(options?.minDurationSeconds ?? 0);
  const nearby = segments
    .filter((segment) => segment.startMs < endMs && segment.endMs > startMs)
    .sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);
  if (!nearby.length) return range;

  let trimmedEndMs = endMs;
  const candidateEndMs = resolveTrimmedEndMs(nearby, startMs, endMs);
  if (candidateEndMs !== null && candidateEndMs - startMs >= minDurationMs) {
    trimmedEndMs = candidateEndMs;
  }

  let trimmedStartMs = startMs;
  const candidateStartMs = resolveTrimmedStartMs(nearby, startMs, trimmedEndMs);
  if (candidateStartMs !== null && trimmedEndMs - candidateStartMs >= minDurationMs) {
    trimmedStartMs = candidateStartMs;
  }

  if (trimmedStartMs === startMs && trimmedEndMs === endMs) return range;
  return { startSeconds: trimmedStartMs / 1000, endSeconds: trimmedEndMs / 1000 };
};
