import { getCoverPaletteKey } from "@/cover-palette/cover-palette-store";
import type { BookDetailRouteSource } from "@/navigation/book-links";
import { router } from "expo-router";

type OpenAuthorSheetOptions = {
  authorName: string;
  /** The tab the sheet's books open in. */
  sourceTab: BookDetailRouteSource;
  /** The book whose cover colors the sheet uses, as when it opens from book details. */
  book: Parameters<typeof getCoverPaletteKey>[0];
};

/** Opens the sheet that lists an author's books. */
export const openAuthorSheet = ({ authorName, sourceTab, book }: OpenAuthorSheetOptions) => {
  router.push({
    pathname: "/book-filter-results",
    params: {
      filterType: "author",
      filterValue: authorName,
      bookPaletteKey: getCoverPaletteKey(book),
      sourceTab,
    },
  });
};
