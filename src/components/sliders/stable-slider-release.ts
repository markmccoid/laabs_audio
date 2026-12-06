/**
 * Lifting a finger off a slider shifts its contact point by a point or two. On a long
 * track (e.g. a 30-minute chapter, ~5s per point) that drift turns into a visible jump
 * between the value the user was reading and the value that gets committed.
 *
 * To undo it, we keep a short history of value changes and, on release, prefer the value
 * the finger had settled on just before lift-off, as long as the finger was nearly still
 * at that point. A deliberate flick (still moving before release) keeps the release value.
 */

export type SliderSample = { t: number; value: number };

export type StableReleaseOptions = {
  /** Changes in this window before release are treated as lift-off drift. */
  liftWindowMs?: number;
  /** Window before the lift window used to decide whether the finger had settled. */
  settleWindowMs?: number;
  /** Max movement in the settle window, as a fraction of the slider range, to count as still. */
  settleTolerance?: number;
};

const DEFAULT_LIFT_WINDOW_MS = 90;
const DEFAULT_SETTLE_WINDOW_MS = 150;
const DEFAULT_SETTLE_TOLERANCE = 0.006;

export const resolveStableReleaseValue = (
  samples: readonly SliderSample[],
  releaseValue: number,
  releaseAt: number,
  range: number,
  options: StableReleaseOptions = {},
): number => {
  const liftWindowMs = options.liftWindowMs ?? DEFAULT_LIFT_WINDOW_MS;
  const settleWindowMs = options.settleWindowMs ?? DEFAULT_SETTLE_WINDOW_MS;
  const tolerance =
    Math.max(0, range) * (options.settleTolerance ?? DEFAULT_SETTLE_TOLERANCE);

  const liftCutoff = releaseAt - liftWindowMs;
  let settledIndex = -1;
  for (let i = samples.length - 1; i >= 0; i -= 1) {
    if (samples[i].t <= liftCutoff) {
      settledIndex = i;
      break;
    }
  }
  if (settledIndex < 0) return releaseValue;

  const settledValue = samples[settledIndex].value;
  const settleStart = liftCutoff - settleWindowMs;
  for (
    let i = settledIndex - 1;
    i >= 0 && samples[i].t >= settleStart;
    i -= 1
  ) {
    if (Math.abs(samples[i].value - settledValue) > tolerance) {
      // Still moving right before lift-off: a deliberate drag/flick, trust the release.
      return releaseValue;
    }
  }
  return settledValue;
};

const decimalPlaces = (value: number) => {
  if (!Number.isFinite(value)) return 0;
  const [, fraction = ""] = String(value).split(".");
  return fraction.length;
};

/**
 * Rounds to the nearest `step` counted from `min` (like a native slider), then clamps.
 * The result is trimmed to the precision of `step` and `min`, so a 0.01 step gives 0.29
 * rather than 0.29000000000000004.
 */
export const roundToStep = (
  value: number,
  step: number,
  min: number,
  max: number,
) => {
  const rounded =
    step > 0 ? min + Math.round((value - min) / step) * step : value;
  const clamped = Math.min(Math.max(rounded, min), max);
  if (step <= 0) return clamped;
  const precision = Math.max(decimalPlaces(step), decimalPlaces(min));
  return Number(clamped.toFixed(precision));
};
