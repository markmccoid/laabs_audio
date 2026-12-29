import { GLOW_OPACITY, type CoverBackgroundPalette, type ThemeMode } from "@/cover-palette/palette";
import { getAccentForegroundColor, getRelativeLuminance } from "@/theme/accent-color";
import type { ThemeColors } from "@/theme/use-app-theme";

/** Opaque blend of two #rrggbb colors. */
export const mix = (from: string, to: string, amount: number) => {
  const channel = (hex: string, index: number) => Number.parseInt(hex.slice(index, index + 2), 16);
  return `#${[1, 3, 5]
    .map((index) =>
      Math.round(channel(from, index) + (channel(to, index) - channel(from, index)) * amount)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
};

const contrast = (a: string, b: string) => {
  const [light, dark] = [getRelativeLuminance(a), getRelativeLuminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
};

/** White laid over the gradient to make a card, so it takes on the colors behind it. */
export const surfaceOpacity = (mode: ThemeMode) => (mode === "dark" ? 0.08 : 0.5);

/** Every color the gradient passes through that text can sit on. */
export const gradientFills = (
  { colors: [primary, secondary, accent] }: CoverBackgroundPalette,
  baseColor: string,
) => [
  primary,
  secondary,
  baseColor,
  mix(primary, accent, GLOW_OPACITY),
  mix(secondary, accent, GLOW_OPACITY),
];

/**
 * App theme colors tinted to a book page's gradient, for the sheets opened from it.
 * Unlike the main player's color, that gradient is pale in light mode and deep in
 * dark mode, so the app's text color stays and everything else follows the mode.
 */
export const resolveBookDetailSheetColors = (
  palette: CoverBackgroundPalette,
  mode: ThemeMode,
  baseColor: string,
  appAccent: string,
): Omit<ThemeColors, "absGold" | "text"> => {
  const isDark = mode === "dark";
  const contrastColor = isDark ? "#ffffff" : "#000000";
  const contrastRgb = isDark ? "255, 255, 255" : "0, 0, 0";
  const primary = palette.colors[0];

  // Text has to read wherever the gradient is hardest: its darkest color in light
  // mode, a card over its lightest color in dark mode.
  const fills = gradientFills(palette, baseColor).sort(
    (a, b) => getRelativeLuminance(a) - getRelativeLuminance(b),
  );
  const hardestFill = isDark
    ? mix(fills[fills.length - 1], "#ffffff", surfaceOpacity(mode))
    : fills[0];
  const readable = (color: string) => {
    let result = color;
    for (let step = 1; contrast(result, hardestFill) < 4.5 && step <= 10; step += 1) {
      result = mix(color, contrastColor, step / 10);
    }
    return result;
  };
  const accent = readable(appAccent);

  return {
    bg: primary,
    surface: `rgba(255, 255, 255, ${surfaceOpacity(mode)})`,
    border: `rgba(${contrastRgb}, ${isDark ? 0.24 : 0.14})`,
    textMuted: readable(mix(primary, contrastColor, isDark ? 0.8 : 0.65)),
    accent,
    accentForeground: getAccentForegroundColor(accent),
  };
};
