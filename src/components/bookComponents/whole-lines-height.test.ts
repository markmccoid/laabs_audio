import { resolveWholeLinesHeight } from "./whole-lines-height";

describe("resolveWholeLinesHeight", () => {
  it("stops at the last line that fits", () => {
    expect(resolveWholeLinesHeight([30, 50, 70, 90], 84)).toBe(70);
  });

  it("handles lines reported out of order, across paragraphs", () => {
    expect(resolveWholeLinesHeight([84, 104, 124, 30, 50], 104)).toBe(104);
  });

  it("forgives rounding without growing past the limit", () => {
    expect(resolveWholeLinesHeight([30, 104.3], 104)).toBe(104);
  });

  it("keeps the limit when nothing fits or nothing is measured yet", () => {
    expect(resolveWholeLinesHeight([120], 84)).toBe(84);
    expect(resolveWholeLinesHeight([], 84)).toBe(84);
  });
});
