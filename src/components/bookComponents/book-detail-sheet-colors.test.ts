import {
  buildBackgroundPalette,
  hexToOklab,
  primaryColorForMode,
  type Swatch,
} from "@/cover-palette/palette";
import { getRelativeLuminance } from "@/theme/accent-color";
import { resolveBookDetailSheetColors } from "./book-detail-sheet-colors";

const contrast = (a: string, b: string) => {
  const [light, dark] = [getRelativeLuminance(a), getRelativeLuminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
};

const swatch = (hex: string): Swatch => {
  const [l, a, b] = hexToOklab(hex)!;
  return { l, a, b, weight: 1 };
};

const COVERS = [
  "#ff0000", "#ff8800", "#ffee00", "#66cc00", "#00aa55", "#00cccc",
  "#0077ff", "#2200ff", "#9900ff", "#ff00aa", "#808080", "#ffffff", "#000000",
];
const THEMES = [
  { mode: "light", accent: "#1F6F43", text: "#122017" },
  { mode: "dark", accent: "#3EA56D", text: "#e9f3ec" },
] as const;

describe.each(THEMES)("book detail sheet colors in $mode mode", ({ mode, accent, text }) => {
  it.each(COVERS)("keeps text readable on a %s cover", (cover) => {
    const background = buildBackgroundPalette([swatch(cover)], mode, accent).colors[0];
    const colors = resolveBookDetailSheetColors(background, mode, accent);

    expect(colors.bg).toBe(background);
    for (const fill of [colors.bg, colors.surface]) {
      for (const color of [text, colors.textMuted, colors.accent]) {
        expect(contrast(color, fill)).toBeGreaterThanOrEqual(4.5);
      }
    }
    expect(contrast(colors.accentForeground, colors.accent)).toBeGreaterThanOrEqual(4.5);
  });

  it("follows a theme change while the sheet is open", () => {
    const other = mode === "light" ? "dark" : "light";
    const opened = buildBackgroundPalette([swatch("#0077ff")], other, accent).colors[0];
    const background = primaryColorForMode(opened, mode);

    expect(getRelativeLuminance(background) > 0.3).toBe(mode === "light");
    expect(primaryColorForMode(background, mode)).toBe(background);
  });
});
