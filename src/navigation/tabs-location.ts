import type { BookDetailRouteSource } from "./book-links";

type RouteNode = {
  name: string;
  params?: object;
  state?: { index?: number; routes: readonly RouteNode[] };
};

export type TabsLocation = {
  /** The tab whose stack a book page should open in. Tabs without book pages count as Home. */
  routeSource: BookDetailRouteSource;
  /** The item whose detail page is on top of that tab, if one is. */
  visibleLibraryItemId?: string;
};

const activeRoute = (state: RouteNode["state"]) =>
  state ? state.routes[state.index ?? state.routes.length - 1] : undefined;

/** Finds what the tabs show underneath a full-screen root route such as the main player. */
export const resolveTabsLocation = (rootRoutes: readonly RouteNode[]): TabsLocation => {
  const tab = activeRoute(rootRoutes.findLast((route) => route.name === "(tabs)")?.state);
  const page = activeRoute(tab?.state);
  const libraryItemId = (page?.params as { libraryItemId?: unknown } | undefined)?.libraryItemId;

  return {
    routeSource: tab?.name === "library" || tab?.name === "search" ? tab.name : "home",
    visibleLibraryItemId:
      page?.name === "[libraryItemId]" && typeof libraryItemId === "string"
        ? libraryItemId
        : undefined,
  };
};
