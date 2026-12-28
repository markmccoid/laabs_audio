import type { ThemeMode } from "@/cover-palette/palette";
import { getAccentForegroundColor, getRelativeLuminance } from "@/theme/accent-color";
import type { ThemeColors } from "@/theme/use-app-theme";

/** Opaque blend of two #rrggbb colors. */
const mix = (from: string, to: string, amount: number) => {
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

/**
 * App theme colors tinted to a book page's background, for the sheets opened from it.
 * Unlike the main player's color, that background is pale in light mode and deep in
 * dark mode, so the app's text color stays and everything else follows the mode.
 */
export const resolveBookDetailSheetColors = (
  background: string,
  mode: ThemeMode,
  appAccent: string,
): Omit<ThemeColors, "absGold" | "text"> => {
  const isDark = mode === "dark";
  const contrastColor = isDark ? "#ffffff" : "#000000";
  const surface = mix(background, "#ffffff", isDark ? 0.08 : 0.5);

  // The accent is also used for text, so nudge it until it reads on the harder fill.
  const hardestFill = isDark ? surface : background;
  let accent = appAccent;
  for (let amount = 0.1; contrast(accent, hardestFill) < 4.5 && amount <= 1; amount += 0.1) {
    accent = mix(appAccent, contrastColor, amount);
  }

  return {
    bg: background,
    surface,
    border: mix(background, contrastColor, isDark ? 0.24 : 0.14),
    textMuted: mix(background, contrastColor, isDark ? 0.8 : 0.65),
    accent,
    accentForeground: getAccentForegroundColor(accent),
  };
};
