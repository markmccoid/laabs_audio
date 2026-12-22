import { getRelativeLuminance } from "@/theme/accent-color";
import {
  buildBackgroundPalette,
  extractSwatches,
  hexToOklab,
  oklchToHex,
  parseSwatches,
  rgbToOklab,
  serializeSwatches,
} from "./palette";

const fill = (count: number, rgb: [number, number, number]) =>
  Array.from({ length: count }, () => rgb).flat();

const lightnessOf = (hex: string) => hexToOklab(hex)![0];
const chromaOf = (hex: string) => {
  const [, a, b] = hexToOklab(hex)!;
  return Math.hypot(a, b);
};
const hueOf = (hex: string) => {
  const [, a, b] = hexToOklab(hex)!;
  return Math.atan2(b, a);
};

const ACCENT = "#2F9F84";

describe("OKLab conversion", () => {
  it("round-trips sRGB through OKLab", () => {
    for (const hex of ["#000000", "#ffffff", "#e63946", "#2f9f84", "#1d3557"]) {
      const [l, a, b] = hexToOklab(hex)!;
      expect(oklchToHex(l, Math.hypot(a, b), Math.atan2(b, a))).toBe(hex);
    }
  });

  it("maps white and black to the ends of lightness", () => {
    expect(rgbToOklab(255, 255, 255)[0]).toBeCloseTo(1, 3);
    expect(rgbToOklab(0, 0, 0)[0]).toBeCloseTo(0, 3);
  });

  it("pulls out-of-gamut chroma back into sRGB without changing hue much", () => {
    const hex = oklchToHex(0.9, 0.4, 0.5);
    expect(hex).toMatch(/^#[0-9a-f]{6}$/);
    expect(Math.abs(hueOf(hex) - 0.5)).toBeLessThan(0.15);
  });
});

describe("extractSwatches", () => {
  it("weights clusters by their share of the cover", () => {
    const pixels = [...fill(75, [220, 30, 40]), ...fill(25, [20, 40, 160])];
    const swatches = extractSwatches(pixels, 4);
    expect(swatches[0].weight).toBeCloseTo(0.75, 2);
    expect(swatches[1].weight).toBeCloseTo(0.25, 2);
    expect(swatches.reduce((sum, s) => sum + s.weight, 0)).toBeCloseTo(1, 5);
  });

  it("is deterministic", () => {
    const pixels = Array.from({ length: 1024 * 3 }, (_, i) => (i * 37) % 256);
    expect(extractSwatches(pixels)).toEqual(extractSwatches(pixels));
  });

  it("handles fewer distinct colors than k, and empty input", () => {
    expect(extractSwatches(fill(10, [10, 200, 10]), 6)).toHaveLength(1);
    expect(extractSwatches([])).toEqual([]);
  });
});

describe("buildBackgroundPalette", () => {
  const redCover = extractSwatches([
    ...fill(60, [205, 30, 45]), // red field
    ...fill(30, [245, 240, 230]), // cream title band
    ...fill(10, [250, 210, 30]), // yellow arrow
  ]);

  it("fixes lightness per theme regardless of the cover", () => {
    const light = buildBackgroundPalette(redCover, "light", ACCENT);
    const dark = buildBackgroundPalette(redCover, "dark", ACCENT);
    for (const hex of light.colors) expect(lightnessOf(hex)).toBeGreaterThan(0.8);
    for (const hex of dark.colors) expect(lightnessOf(hex)).toBeLessThan(0.42);
  });

  it("keeps the cover's hue but caps chroma", () => {
    const { colors, isNeutral } = buildBackgroundPalette(redCover, "light", ACCENT);
    expect(isNeutral).toBe(false);
    const redHue = Math.atan2(redCover[0].b, redCover[0].a);
    expect(Math.abs(hueOf(colors[0]) - redHue)).toBeLessThan(0.2);
    for (const hex of colors) expect(chromaOf(hex)).toBeLessThan(0.115);
  });

  it("uses a second hue when it is a real part of the cover", () => {
    const redAndBlue = extractSwatches([...fill(55, [205, 30, 45]), ...fill(45, [30, 90, 200])]);
    const { colors } = buildBackgroundPalette(redAndBlue, "light", ACCENT);
    expect(Math.abs(hueOf(colors[1]) - hueOf(colors[0]))).toBeGreaterThan(1);
  });

  it("keeps a mostly-one-hue cover in neighbouring hues instead of small accents", () => {
    // Shaped like the Instant Influence cover: red field, small yellow and blue details.
    const mostlyRed = extractSwatches([
      ...fill(61, [236, 39, 45]),
      ...fill(10, [232, 204, 18]),
      ...fill(8, [36, 157, 203]),
      ...fill(21, [241, 231, 232]),
    ]);
    const { colors } = buildBackgroundPalette(mostlyRed, "light", ACCENT);
    const redHue = hueOf(colors[0]);
    for (const hex of colors.slice(1, 3)) {
      expect(Math.abs(hueOf(hex) - redHue)).toBeLessThan(0.45);
    }
    // Light reds are gamut-limited near L 0.87, so this is about as saturated as sRGB allows.
    expect(chromaOf(colors[0])).toBeGreaterThan(0.06);
  });

  it("keeps the untamed dominant color for placeholders", () => {
    const { dominant } = buildBackgroundPalette(redCover, "dark", ACCENT);
    expect(chromaOf(dominant)).toBeGreaterThan(0.15);
  });

  it("tints black-and-white covers with the fallback hue", () => {
    const greyCover = extractSwatches([...fill(50, [20, 20, 20]), ...fill(50, [235, 235, 235])]);
    const { colors, isNeutral } = buildBackgroundPalette(greyCover, "light", ACCENT);
    expect(isNeutral).toBe(true);
    const accentHue = hueOf(ACCENT);
    expect(Math.abs(hueOf(colors[0]) - accentHue)).toBeLessThan(0.3);
  });

  it("takes the deep color from the main color, not a small detail", () => {
    const greyWithBadge = extractSwatches([
      ...fill(92, [92, 90, 91]),
      ...fill(8, [250, 240, 150]),
    ]);
    expect(chromaOf(buildBackgroundPalette(greyWithBadge, "light", ACCENT).deep)).toBeLessThan(0.02);
    expect(chromaOf(buildBackgroundPalette(redCover, "light", ACCENT).deep)).toBeGreaterThan(0.06);
  });

  it("gives white text at least 7:1 contrast on the deep color for any cover", () => {
    const covers = [
      [255, 255, 255], [0, 0, 0], [250, 210, 30], [30, 90, 200], [60, 220, 90], [205, 30, 45],
    ].map((rgb) => extractSwatches(fill(10, rgb as [number, number, number])));
    for (const cover of [...covers, []]) {
      for (const mode of ["light", "dark"] as const) {
        const { deep } = buildBackgroundPalette(cover, mode, ACCENT);
        expect(1.05 / (getRelativeLuminance(deep) + 0.05)).toBeGreaterThan(7);
      }
    }
  });

  it("returns a neutral palette when there are no swatches", () => {
    const palette = buildBackgroundPalette([], "dark", ACCENT);
    expect(palette.isNeutral).toBe(true);
    expect(palette.colors).toHaveLength(4);
  });
});

describe("swatch persistence", () => {
  it("round-trips through the compact form", () => {
    const swatches = extractSwatches([...fill(3, [200, 10, 10]), ...fill(1, [10, 10, 200])]);
    const parsed = parseSwatches(serializeSwatches(swatches))!;
    expect(parsed).toHaveLength(swatches.length);
    expect(parsed[0].weight).toBeCloseTo(swatches[0].weight, 3);
    expect(parsed[0].a).toBeCloseTo(swatches[0].a, 3);
  });

  it("rejects malformed entries", () => {
    expect(parseSwatches("nope")).toBeNull();
    expect(parseSwatches("[]")).toBeNull();
    expect(parseSwatches('[[1,2,"x",4]]')).toBeNull();
    expect(parseSwatches(undefined)).toBeNull();
  });
});
