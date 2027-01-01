import * as Linking from "expo-linking";
import type { Href } from "expo-router";

/** Where a book page is shown: in a tab, or inside the Up Next sheet. */
export type BookDetailRouteSource = "home" | "search" | "library" | "up-next";

/** Reads a route source passed between sheets as a param. */
export const parseBookDetailRouteSource = (value: string | undefined): BookDetailRouteSource =>
  value === "search" || value === "library" || value === "up-next" ? value : "home";

export const getBookDetailRouteSource = (segments: readonly string[]): BookDetailRouteSource =>
  segments[0] === "up-next" ? "up-next" : parseBookDetailRouteSource(segments[1]);

type BookDetailHrefOptions = {
  openDownloadSheet?: boolean | string;
  routeSource?: BookDetailRouteSource | null;
};

export const OPEN_DOWNLOAD_SHEET_PARAM = "openDownloadSheet";

// Returns the internal Expo Router href object for navigation to the Home book detail screen.
export const getBookDetailHref = (
  libraryItemId: string,
  options?: BookDetailHrefOptions,
): Href => ({
  pathname:
    options?.routeSource === "search"
      ? "/(tabs)/search/[libraryItemId]"
      : options?.routeSource === "library"
        ? "/(tabs)/library/[libraryItemId]"
        : options?.routeSource === "up-next"
          ? "/up-next/[libraryItemId]"
          : "/(tabs)/(home)/[libraryItemId]",
  params: {
    libraryItemId,
    ...(options?.openDownloadSheet
      ? {
          [OPEN_DOWNLOAD_SHEET_PARAM]:
            options.openDownloadSheet === true ? "1" : options.openDownloadSheet,
        }
      : null),
  },
});

// Returns the public deep link that can be shared outside the app.
// Route groups like `(tabs)` and `(home)` are omitted from the URL, so the shared path is `/${libraryItemId}`.
export const createSharedBookLink = (libraryItemId: string) =>
  Linking.createURL(`/${libraryItemId}`);

const WIDGET_LINK_QUERY = "from=widget";

// The widget's own link, so a widget tap can be told apart from a shared link.
export const createWidgetBookLink = (libraryItemId: string) =>
  `${createSharedBookLink(libraryItemId)}?${WIDGET_LINK_QUERY}`;

export const isWidgetBookLink = (url: string) => url.endsWith(`?${WIDGET_LINK_QUERY}`);

const RESERVED_ROOT_SEGMENTS = new Set([
  "(tabs)",
  "login",
  "library-picker",
  "chapter-viewer",
  "main-player",
  "read-along",
  "player-rate",
  "player-bookmarks",
  "player-sleep-timer",
  "up-next",
  "book-bookshelves",
  "book-downloads",
  "download-queue",
  "book-transcribe",
  "book-bookmarks",
  "book-addbookmark",
  "book-series",
  "book-filter-results",
  "episode-detail",
]);
// Matches the internal Expo Router path form used during navigation state, e.g.
// `/(tabs)/(home)/12345`, and captures the trailing `libraryItemId`.
const NESTED_BOOK_ROUTE_PATTERN = /(?:^|\/)\(tabs\)\/\(home\)\/([^/?#]+)/;
const ASSISTANT_BOOK_LINK_PATTERN = /(?:^|\/)book\/([^/?#]+)/;
// Matches the public shared-link path form, e.g. `/12345`, after leading/trailing
// slashes are stripped. The capture excludes `/`, `?`, `#`, and route-group parens.
const ROOT_BOOK_ROUTE_PATTERN = /^([^/?#()]+)$/;

// Extracts a `libraryItemId` from either the internal Expo Router path form or the
// public shared-link form so cold-start deep-link handling can recover the book destination.
export const extractBookDetailIdFromUrl = (url?: string | null) => {
  if (!url) return undefined;

  const pathCandidates: Array<string | null | undefined> = [url];

  try {
    const parsed = Linking.parse(url);
    pathCandidates.push(parsed.path, parsed.hostname);
  } catch {
    // Expo's parser needs a host URI; native assistant URLs still parse via URL.
  }

  try {
    const nativeURL = new URL(url);
    pathCandidates.push(nativeURL.pathname, nativeURL.hostname);
  } catch {
    // Keep any Expo parser results when the URL constructor rejects the string.
  }

  for (const candidate of pathCandidates) {
    if (!candidate) continue;

    const nestedMatched = candidate.match(NESTED_BOOK_ROUTE_PATTERN);
    if (nestedMatched?.[1]) {
      return decodeURIComponent(nestedMatched[1]);
    }

    const assistantBookMatched = candidate.match(ASSISTANT_BOOK_LINK_PATTERN);
    if (assistantBookMatched?.[1] && assistantBookMatched[1] !== "book") {
      return decodeURIComponent(assistantBookMatched[1]);
    }

    const normalizedCandidate = candidate.replace(/^\/+|\/+$/g, "");
    const rootMatched = normalizedCandidate.match(ROOT_BOOK_ROUTE_PATTERN);
    if (rootMatched?.[1] && !RESERVED_ROOT_SEGMENTS.has(rootMatched[1])) {
      return decodeURIComponent(rootMatched[1]);
    }
  }

  return undefined;
};
