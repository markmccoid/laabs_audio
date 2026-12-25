import type { ThemeColors } from "@/theme/use-app-theme";

/**
 * Colors for content sitting directly on the main player's cover-colored background.
 * The background is always deep (see `deep` in cover-palette/palette.ts), so these do
 * not follow the app's light/dark theme.
 */
export type PlayerColors = {
  background: string;
  text: string;
  textMuted: string;
  /** Translucent fill for pills and secondary buttons. */
  control: string;
  controlStrong: string;
  /** Primary button fill, and the icon color on top of it. */
  solid: string;
  onSolid: string;
};

export const resolvePlayerColors = (background: string): PlayerColors => ({
  background,
  text: "#ffffff",
  textMuted: "rgba(255, 255, 255, 0.8)",
  control: "rgba(255, 255, 255, 0.12)",
  controlStrong: "rgba(255, 255, 255, 0.2)",
  solid: "#ffffff",
  onSolid: background,
});

const mixChannel = (from: number, to: number, amount: number) =>
  Math.round(from + (to - from) * amount)
    .toString(16)
    .padStart(2, "0");

/** Opaque blend of a #rrggbb color toward white. */
const towardWhite = (hex: string, amount: number) => {
  const channel = (index: number) => Number.parseInt(hex.slice(index, index + 2), 16);
  return `#${[1, 3, 5].map((index) => mixChannel(channel(index), 255, amount)).join("")}`;
};

/**
 * The player's look expressed as app theme colors, for sheets opened over it. Opaque,
 * unlike the player's translucent pills: sheets also use `surface` as a text color.
 * The accent is the player's white primary button. Contrast is covered by the tests.
 */
export const resolvePlayerSheetColors = (background: string): Omit<ThemeColors, "absGold"> => ({
  bg: background,
  surface: towardWhite(background, 0.08),
  border: towardWhite(background, 0.24),
  text: "#ffffff",
  textMuted: towardWhite(background, 0.84),
  accent: "#ffffff",
  accentForeground: background,
});
