import { router, useNavigationContainerRef } from "expo-router";
import { useCallback } from "react";
import { getBookDetailHref } from "./book-links";
import { getRootRoutes, resolveTabsLocation } from "./tabs-location";

/**
 * Opens a book page from something that floats over the app, such as a sheet or a toast.
 * Whatever covers the tabs closes first. A page already showing that book is reused.
 */
export const useOpenBook = () => {
  const navigationRef = useNavigationContainerRef();

  return useCallback(
    (libraryItemId: string) => {
      const rootRoutes = getRootRoutes(navigationRef.getRootState());
      const { routeSource, isBookTab, visibleLibraryItemId } = resolveTabsLocation(rootRoutes);

      // Only when something is on top: in the tabs themselves this would empty the open tab.
      if (rootRoutes.length > 0 && rootRoutes.at(-1)?.name !== "(tabs)") router.dismissAll();
      if (isBookTab && visibleLibraryItemId === libraryItemId) return;

      // A sheet has to be on its way out before the book page can open. `navigate`, not `push`:
      // from Settings, the Home tab may already have this book on top.
      setTimeout(() => router.navigate(getBookDetailHref(libraryItemId, { routeSource })), 0);
    },
    [navigationRef],
  );
};
