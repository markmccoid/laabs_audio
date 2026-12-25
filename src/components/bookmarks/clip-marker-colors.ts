/**
 * The clip editor's fixed marker colors. The start edge uses the theme accent; the end
 * edge and the playhead need hues of their own that stay apart from it and each other,
 * and that read as small text on the sheet as well as thin lines on the Tape.
 */
export type ClipMarkerColors = {
  /** End edge: bracket, label and Set End icon. */
  end: string;
  /** Grip lines drawn on the end bracket. */
  onEnd: string;
  playhead: string;
};

const LIGHT: ClipMarkerColors = { end: "#995a12", onEnd: "#ffffff", playhead: "#c62828" };
const DARK: ClipMarkerColors = { end: "#ffc04d", onEnd: "#2a1a00", playhead: "#ff8a7d" };

export const resolveClipMarkerColors = (isDark: boolean) => (isDark ? DARK : LIGHT);
