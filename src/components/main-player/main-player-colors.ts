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
