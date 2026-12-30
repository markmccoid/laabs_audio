import { Platform } from "react-native";

/** Folio's title face, used here for every heading. */
export const SERIF_BOLD = Platform.select({ ios: "Georgia-Bold", default: "serif" });

/** Horizontal page padding in BookContainer; carousels run past it to the edge. */
export const PAGE_GUTTER = 20;
