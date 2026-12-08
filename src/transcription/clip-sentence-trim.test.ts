import { trimClipRangeToSentenceGaps } from "./clip-sentence-trim";

const seg = (startMs: number, endMs: number) => ({ startMs, endMs });

describe("trimClipRangeToSentenceGaps", () => {
  it("cuts the end in the silence before a sentence that only reaches into the last second", () => {
    // Selected sentence 22.10–30.35s; next begins 30.70s; whole-second range 22–31.
    const segments = [seg(22_100, 30_350), seg(30_700, 36_000)];
    expect(trimClipRangeToSentenceGaps(segments, { startSeconds: 22, endSeconds: 31 })).toEqual({
      startSeconds: 22,
      endSeconds: 30.525,
    });
  });

  it("cuts the start in the silence after a sentence that only reaches into the first second", () => {
    // Previous sentence ends 22.30s; selected one starts 22.60s; floored start 22.
    const segments = [seg(15_000, 22_300), seg(22_600, 29_800)];
    expect(trimClipRangeToSentenceGaps(segments, { startSeconds: 22, endSeconds: 30 })).toEqual({
      startSeconds: 22.45,
      endSeconds: 30,
    });
  });

  it("trims both ends at once", () => {
    const segments = [seg(9_000, 10_200), seg(10_500, 19_300), seg(19_600, 25_000)];
    expect(trimClipRangeToSentenceGaps(segments, { startSeconds: 10, endSeconds: 20 })).toEqual({
      startSeconds: 10.35,
      endSeconds: 19.45,
    });
  });

  it("leaves a range whose bounds already fall in silence alone", () => {
    const range = { startSeconds: 10, endSeconds: 20 };
    const segments = [seg(9_000, 9_800), seg(10_200, 19_600), seg(20_100, 25_000)];
    expect(trimClipRangeToSentenceGaps(segments, range)).toBe(range);
  });

  it("does not cut when the neighbouring speech has no gap before it", () => {
    const range = { startSeconds: 22, endSeconds: 31 };
    const segments = [seg(22_100, 30_750), seg(30_700, 36_000)];
    expect(trimClipRangeToSentenceGaps(segments, range)).toBe(range);
  });

  it("does not cut a sentence that reaches more than a second into the clip", () => {
    // Next sentence starts 29.70s: that is the user's range, not rounding.
    const range = { startSeconds: 22, endSeconds: 31 };
    const segments = [seg(22_100, 29_400), seg(29_700, 36_000)];
    expect(trimClipRangeToSentenceGaps(segments, range)).toBe(range);
  });

  it("keeps a short sentence that sits wholly inside the last second", () => {
    const segments = [seg(22_100, 30_100), seg(30_300, 30_900), seg(31_400, 36_000)];
    const range = { startSeconds: 22, endSeconds: 31 };
    expect(trimClipRangeToSentenceGaps(segments, range)).toBe(range);
  });

  it("never moves a bound more than one second inward", () => {
    // Clip speech ended long before; the bleeding sentence starts at 30.70s.
    const segments = [seg(20_500, 25_000), seg(30_700, 36_000)];
    expect(trimClipRangeToSentenceGaps(segments, { startSeconds: 20, endSeconds: 31 })).toEqual({
      startSeconds: 20,
      endSeconds: 30,
    });
  });

  it("skips a trim that would take the clip under the minimum duration", () => {
    const range = { startSeconds: 25, endSeconds: 30 };
    const segments = [seg(25_100, 29_300), seg(29_600, 34_000)];
    expect(trimClipRangeToSentenceGaps(segments, range, { minDurationSeconds: 5 })).toBe(range);
  });

  it("ignores segments far from the range and accepts them in any order", () => {
    const segments = [seg(30_700, 36_000), seg(1_000, 2_000), seg(22_100, 30_350)];
    expect(trimClipRangeToSentenceGaps(segments, { startSeconds: 22, endSeconds: 31 })).toEqual({
      startSeconds: 22,
      endSeconds: 30.525,
    });
  });

  it("returns the range unchanged without transcript segments", () => {
    const range = { startSeconds: 22, endSeconds: 31 };
    expect(trimClipRangeToSentenceGaps([], range)).toBe(range);
  });
});
