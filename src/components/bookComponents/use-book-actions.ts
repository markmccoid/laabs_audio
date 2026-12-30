import { useBookDownloadItem, useDownloadPercent } from "@/downloads/use-book-download";
import { useResolvedListeningOwnerKey } from "@/auth/listening-owner";
import { useBookShelfManagementOptions } from "@/hooks/use-shelf-membership-options";
import { isImportedAudiobookId } from "@/imported/imported-audiobook-identity";
import type { BookDetailRouteSource } from "@/navigation/book-links";
import {
  selectIsBookFullyDownloaded,
  selectLocalBookmarksForBook,
  useDeviceBooksStore,
} from "@/store/device-books-store";
import { router } from "expo-router";
import { useMemo } from "react";
import { resolveDownloadTilePresentation } from "./book-detail-formatters";

/** Download, bookmark and shelf state for one book page, and the sheets they open. */
export const useBookActions = ({
  libraryItemId,
  bookPaletteKey,
  sourceTab,
  totalAudioBytes,
}: {
  libraryItemId: string | undefined;
  bookPaletteKey?: string;
  sourceTab: BookDetailRouteSource;
  totalAudioBytes: number | null;
}) => {
  const resolvedUserKey = useResolvedListeningOwnerKey(libraryItemId);

  const downloadItem = useBookDownloadItem(libraryItemId);
  const downloadPercent = useDownloadPercent(downloadItem?.id);
  const isFullyDownloaded = useDeviceBooksStore((state) =>
    libraryItemId ? selectIsBookFullyDownloaded(state, libraryItemId) : false,
  );
  const bookmarkCount = useDeviceBooksStore((state) =>
    libraryItemId ? selectLocalBookmarksForBook(state, libraryItemId, resolvedUserKey).length : 0,
  );

  const shelfOptions = useBookShelfManagementOptions(libraryItemId);
  const shelfMemberCount = useMemo(() => {
    const eligible = isImportedAudiobookId(libraryItemId)
      ? shelfOptions.filter((option) => option.kind === "custom")
      : shelfOptions;
    return eligible.filter((option) => option.isMember).length;
  }, [libraryItemId, shelfOptions]);

  const isDownloading = downloadItem?.status === "downloading" && !isFullyDownloaded;
  const progressPercent = isDownloading ? downloadPercent : 0;

  const downloadTile = resolveDownloadTilePresentation({
    isFullyDownloaded,
    isDownloading,
    isQueued: downloadItem?.status === "queued",
    hasFailed: downloadItem?.status === "failed",
    progressPercent,
    totalBytes: totalAudioBytes,
  });

  const openDownloads = () => {
    if (!libraryItemId) return;
    router.push({
      pathname: "/book-downloads",
      params: { libraryItemId, bookPaletteKey, sourceBookRoute: sourceTab },
    });
  };

  const openBookmarks = () => {
    if (!libraryItemId) return;
    router.push({
      pathname: "/book-bookmarks",
      params: { libraryItemId, bookPaletteKey },
    });
  };

  const openBookshelves = () => {
    if (!libraryItemId) return;
    router.push({
      pathname: "/book-bookshelves",
      params: { libraryItemId, bookPaletteKey },
    });
  };

  return {
    bookmarkCount,
    downloadTile,
    isDownloading,
    isFullyDownloaded,
    openBookmarks,
    openBookshelves,
    openDownloads,
    progressPercent,
    shelfMemberCount,
  };
};
