import { router, useNavigationContainerRef } from "expo-router";
import { useCallback } from "react";
import { getBookDetailHref } from "./book-links";
import { getRootStack, resolveTabsLocation } from "./tabs-location";

const CLOSE_CHECK_INTERVAL_MS = 50;
const CLOSE_TIMEOUT_MS = 1000;

let closeCheck: ReturnType<typeof setTimeout> | undefined;

/**
 * Opens a book page from outside the tabs: a sheet, a toast, a link or Siri.
 * Whatever covers the tabs closes first. A page already showing that book is reused.
 */
export const useOpenBook = () => {
  const navigationRef = useNavigationContainerRef();

  return useCallback(
    (libraryItemId: string) => {
      clearTimeout(closeCheck);

      const openInTabs = () => {
        const { routes } = getRootStack(navigationRef.getRootState());
        const { routeSource, isBookTab, visibleLibraryItemId } = resolveTabsLocation(routes);
        if (isBookTab && visibleLibraryItemId === libraryItemId) return;
        // `navigate`, not `push`: from Settings, the Home tab may already have this book on top.
        router.navigate(getBookDetailHref(libraryItemId, { routeSource }));
      };
      const isCovered = () => {
        const { routes } = getRootStack(navigationRef.getRootState());
        return routes.length > 1 && routes.at(-1)?.name !== "(tabs)";
      };

      if (!isCovered()) {
        openInTabs();
        return;
      }

      // Aimed at the root stack: some sheets have a stack of their own, which would take a plain
      // `dismissAll` and leave the sheet open.
      navigationRef.dispatch({
        type: "POP_TO_TOP",
        target: getRootStack(navigationRef.getRootState()).key,
      });

      // The page can open once the cover is gone. An unsaved bookmark keeps its sheet open to ask
      // first; then the link is dropped rather than opening a page inside that sheet.
      const giveUpAt = Date.now() + CLOSE_TIMEOUT_MS;
      const openOnceClosed = () => {
        if (!isCovered()) openInTabs();
        else if (Date.now() < giveUpAt)
          closeCheck = setTimeout(openOnceClosed, CLOSE_CHECK_INTERVAL_MS);
      };
      closeCheck = setTimeout(openOnceClosed, 0);
    },
    [navigationRef],
  );
};
