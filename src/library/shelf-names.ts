import type { HomeDerivedShelfId } from "../store/device-books-store";

export const BUILT_IN_BOOK_SHELF_TITLES: Record<HomeDerivedShelfId, string> = {
  continueListening: "Continue Listening",
  recentlyAdded: "Recently Added",
  discover: "Discover",
  downloaded: "Downloaded",
  imported: "Imported",
};

const toNameKey = (name: string) => name.trim().replace(/\s+/g, " ").normalize("NFC").toLowerCase();

/** Shelf names have to differ by more than capitals and spacing. */
export const isSameShelfName = (left: string, right: string) =>
  toNameKey(left) === toNameKey(right);
