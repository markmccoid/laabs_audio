/** Root routes that can be presented as a sheet over the main player. */
const PLAYER_SHEET_ROUTES = new Set([
  "chapter-viewer",
  "player-rate",
  "player-sleep-timer",
  "player-ambient",
  "up-next",
  "book-bookmarks",
  "book-bookmark-detail",
  "book-addbookmark",
  "episode-bookmarks",
  "episode-bookmark-detail",
  "episode-addbookmark",
]);

/**
 * True when the main player is the screen behind this sheet, looking past other sheets
 * (Bookmarks opens Bookmark Details). Several of these sheets also open from book pages
 * and Read Along, where they keep the app theme.
 */
export const isSheetOverMainPlayer = (
  routes: readonly { key: string; name: string }[],
  sheetKey: string,
) => {
  const sheetIndex = routes.findIndex((route) => route.key === sheetKey);
  const behind = (sheetIndex < 0 ? routes : routes.slice(0, sheetIndex)).findLast(
    (route) => !PLAYER_SHEET_ROUTES.has(route.name),
  );
  return behind?.name === "main-player";
};
