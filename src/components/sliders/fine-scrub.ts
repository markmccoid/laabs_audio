/**
 * Fine Scrubbing, shared by the Scrubber and the Bookmark Sheet's Tape: dragging the
 * finger away from the track slows the response in steps (full, half, quarter, fine).
 */

export type ScrubRate = 1 | 0.5 | 0.25 | 0.125;

/** Vertical distance (pt) from the track at which each slower rate starts. */
export const FINE_SCRUB_RATE_THRESHOLDS = [
  { distance: 150, rate: 0.125 },
  { distance: 100, rate: 0.25 },
  { distance: 50, rate: 0.5 },
] as const;

/** Rate for a finger `verticalDistance` points above or below the track. */
export const resolveFineScrubRate = (verticalDistance: number): ScrubRate => {
  "worklet";
  const distance = Math.abs(verticalDistance);
  for (const threshold of FINE_SCRUB_RATE_THRESHOLDS) {
    if (distance >= threshold.distance) return threshold.rate;
  }
  return 1;
};
