import { resolveClipMarkerColors } from "@/components/bookmarks/clip-marker-colors";
import { buildBackgroundPalette, hexToOklab, type Swatch } from "@/cover-palette/palette";
import { getRelativeLuminance } from "@/theme/accent-color";
import { resolvePlayerSheetColors } from "./main-player-colors";
import { isSheetOverMainPlayer } from "./player-sheet-origin";

const contrast = (a: string, b: string) => {
  const [light, dark] = [getRelativeLuminance(a), getRelativeLuminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
};

const swatch = (hex: string): Swatch => {
  const [l, a, b] = hexToOklab(hex)!;
  return { l, a, b, weight: 1 };
};

// Saturated covers around the hue wheel, plus the grey, white and black extremes.
const COVERS = [
  "#ff0000", "#ff8800", "#ffee00", "#66cc00", "#00aa55", "#00cccc",
  "#0077ff", "#2200ff", "#9900ff", "#ff00aa", "#808080", "#ffffff", "#000000",
];

describe("player sheet colors", () => {
  it.each(COVERS)("keeps every text color readable on a %s cover", (cover) => {
    const colors = resolvePlayerSheetColors(
      buildBackgroundPalette([swatch(cover)], "dark", "#1F6F43").deep,
    );
    const marker = resolveClipMarkerColors(true);

    for (const fill of [colors.bg, colors.surface, colors.border]) {
      expect(contrast(colors.text, fill)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(colors.textMuted, fill)).toBeGreaterThanOrEqual(4.5);
    }
    // The End readout sits on the sheet, and on a card fill while selected.
    for (const fill of [colors.bg, colors.surface]) {
      expect(contrast(marker.end, fill)).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(colors.accentForeground, colors.accent)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(marker.playhead, colors.bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(marker.onEnd, marker.end)).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps the clip markers readable in the app's own light and dark themes", () => {
    const light = resolveClipMarkerColors(false);
    const dark = resolveClipMarkerColors(true);
    for (const color of [light.end, light.playhead]) {
      expect(contrast(color, "#f5f0e6")).toBeGreaterThanOrEqual(4.5);
    }
    for (const color of [dark.end, dark.playhead]) {
      expect(contrast(color, "#0f1713")).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe("isSheetOverMainPlayer", () => {
  const routes = (...names: string[]) => names.map((name) => ({ key: name, name }));

  it("is true for a sheet over the player, also through another sheet", () => {
    expect(isSheetOverMainPlayer(routes("(tabs)", "main-player", "player-rate"), "player-rate")).toBe(true);
    expect(
      isSheetOverMainPlayer(
        routes("(tabs)", "main-player", "book-bookmarks", "book-bookmark-detail"),
        "book-bookmark-detail",
      ),
    ).toBe(true);
  });

  it("is false over a book page, and over Read Along even with the player below it", () => {
    expect(isSheetOverMainPlayer(routes("(tabs)", "chapter-viewer"), "chapter-viewer")).toBe(false);
    expect(
      isSheetOverMainPlayer(
        routes("(tabs)", "main-player", "read-along", "player-rate"),
        "player-rate",
      ),
    ).toBe(false);
  });
});
