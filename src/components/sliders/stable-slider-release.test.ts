import { resolveStableReleaseValue, roundToStep } from "./stable-slider-release";

const RANGE = 1_800_000; // 30-minute chapter in ms

describe("resolveStableReleaseValue", () => {
  it("discards lift-off drift after the finger settled", () => {
    const samples = [
      { t: 0, value: 90_000 },
      { t: 100, value: 93_000 },
      { t: 200, value: 94_000 }, // settled at 1:34
      { t: 960, value: 99_000 }, // lift-off drift
    ];
    expect(resolveStableReleaseValue(samples, 99_000, 1_000, RANGE)).toBe(94_000);
  });

  it("uses the settled value when the release event itself carries the drift", () => {
    const samples = [
      { t: 0, value: 80_000 },
      { t: 500, value: 94_000 },
    ];
    expect(resolveStableReleaseValue(samples, 88_000, 2_000, RANGE)).toBe(94_000);
  });

  it("keeps the release value when the finger was still moving before release", () => {
    const samples = [
      { t: 700, value: 60_000 },
      { t: 800, value: 120_000 },
      { t: 900, value: 180_000 },
      { t: 980, value: 200_000 },
    ];
    expect(resolveStableReleaseValue(samples, 200_000, 1_000, RANGE)).toBe(200_000);
  });

  it("keeps the release value when there is no sample old enough", () => {
    const samples = [{ t: 950, value: 10_000 }];
    expect(resolveStableReleaseValue(samples, 12_000, 1_000, RANGE)).toBe(12_000);
  });

  it("tolerates tiny jitter while settled", () => {
    const samples = [
      { t: 750, value: 94_000 },
      { t: 820, value: 94_500 }, // within 0.6% of range
      { t: 960, value: 101_000 },
    ];
    expect(resolveStableReleaseValue(samples, 101_000, 1_000, RANGE)).toBe(94_500);
  });
});

describe("roundToStep", () => {
  it("rounds to whole seconds and clamps", () => {
    expect(roundToStep(94_499, 1000, 0, RANGE)).toBe(94_000);
    expect(roundToStep(94_500, 1000, 0, RANGE)).toBe(95_000);
    expect(roundToStep(RANGE + 400, 1000, 0, RANGE)).toBe(RANGE);
    expect(roundToStep(-300, 1000, 0, RANGE)).toBe(0);
  });
});
