import type { BookDetailRouteSource } from "./book-links";

type RouteNode = {
  name: string;
  params?: object;
  state?: { index?: number; routes: readonly RouteNode[] };
};

const BOOK_TABS = new Set(["(home)", "library", "search"]);

export type TabsLocation = {
  /** The tab whose stack a book page should open in. Tabs without book pages count as Home. */
  routeSource: BookDetailRouteSource;
  /** False on tabs without book pages, such as Settings. */
  isBookTab: boolean;
  /** The item whose detail page is on top of the open tab, if one is. */
  visibleLibraryItemId?: string;
};

/** The root stack's routes. Expo Router keeps that stack inside a single "__root" route. */
export const getRootRoutes = (rootState: RouteNode["state"]): readonly RouteNode[] => {
  const routes = rootState?.routes ?? [];
  return routes[0]?.name === "__root" ? (routes[0].state?.routes ?? []) : routes;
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
    isBookTab: tab !== undefined && BOOK_TABS.has(tab.name),
    visibleLibraryItemId:
      page?.name === "[libraryItemId]" && typeof libraryItemId === "string"
        ? libraryItemId
        : undefined,
  };
};
