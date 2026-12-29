import {
  buildBackgroundPalette,
  hexToOklab,
  linearBackgroundStyle,
  type Swatch,
} from "@/cover-palette/palette";
import { getRelativeLuminance } from "@/theme/accent-color";
import {
  gradientFills,
  mix,
  resolveBookDetailSheetColors,
  surfaceOpacity,
} from "./book-detail-sheet-colors";

const contrast = (a: string, b: string) => {
  const [light, dark] = [getRelativeLuminance(a), getRelativeLuminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
};

const swatch = (hex: string, weight = 1): Swatch => {
  const [l, a, b] = hexToOklab(hex)!;
  return { l, a, b, weight };
};

const COVERS = [
  "#ff0000", "#ff8800", "#ffee00", "#66cc00", "#00aa55", "#00cccc",
  "#0077ff", "#2200ff", "#9900ff", "#ff00aa", "#808080", "#ffffff", "#000000",
];
const THEMES = [
  { mode: "light", accent: "#1F6F43", text: "#122017", base: "#f5f0e6" },
  { mode: "dark", accent: "#3EA56D", text: "#e9f3ec", base: "#0f1713" },
] as const;

describe.each(THEMES)("book detail sheet colors in $mode mode", ({ mode, accent, text, base }) => {
  const expectReadable = (swatches: Swatch[]) => {
    const palette = buildBackgroundPalette(swatches, mode, accent);
    const colors = resolveBookDetailSheetColors(palette, mode, base, accent);

    for (const fill of gradientFills(palette, base)) {
      for (const behind of [fill, mix(fill, "#ffffff", surfaceOpacity(mode))]) {
        for (const color of [text, colors.textMuted, colors.accent]) {
          expect(contrast(color, behind)).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
    expect(contrast(colors.accentForeground, colors.accent)).toBeGreaterThanOrEqual(4.5);
  };

  it.each(COVERS)("keeps text readable all along the gradient of a %s cover", (cover) => {
    expectReadable([swatch(cover)]);
  });

  it("keeps text readable on covers with two different hues", () => {
    for (const first of COVERS) {
      for (const second of COVERS) expectReadable([swatch(first, 0.6), swatch(second, 0.4)]);
    }
  });
});

it("draws the page's gradient at full-screen size", () => {
  const palette = buildBackgroundPalette([swatch("#0077ff")], "light", "#1F6F43");
  const [primary, secondary] = palette.colors;
  const { backgroundImage: image, backgroundSize } = linearBackgroundStyle(palette, "#f5f0e6", { width: 400, height: 1000 });

  expect(image).toContain(
    `linear-gradient(180deg, ${primary} 0px, ${secondary} 380px, #f5f0e6 800px)`,
  );
  expect(backgroundSize).toBe("100% 1000px");
  // Down and to the left, from the top-right corner.
  expect(image).toMatch(/^linear-gradient\(210\.0deg/);
});
