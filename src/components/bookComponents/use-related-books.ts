import type { LibraryItemSummary } from "@/api/library-items-api";
import { useAuthStore } from "@/auth/auth-store";
import {
  sqliteSearchRepository,
  type SqliteSearchParams,
} from "@/data/sqlite/search-repository";
import { sqliteSeriesRepository } from "@/data/sqlite/series-repository";
import { queryKeys } from "@/query/query-keys";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { selectInlineAuthorBookIds } from "./book-detail-formatters";

const MAX_INLINE_AUTHOR_BOOKS = 12;

type Params = {
  libraryItemId: string | undefined;
  primarySeriesId: string | null;
  author: string | null;
  isLocalOnly: boolean;
  enabled: boolean;
};

export type RelatedBooksResult = {
  seriesBooks: LibraryItemSummary[];
  totalSeriesCount: number;
  authorBooks: LibraryItemSummary[];
  totalAuthorCount: number;
  otherAuthorCount: number;
};

/**
 * Local SQLite discovery for the Book Details screen:
 * - Books in the primary series (in sequence order, including the current book)
 * - Other books by the same author (excluding the current book, capped for inline display)
 */
export const useRelatedBooks = ({
  libraryItemId,
  primarySeriesId,
  author,
  isLocalOnly,
  enabled,
}: Params): RelatedBooksResult => {
  const activeLibraryUserKey = useAuthStore((state) => state.activeLibraryUserKey);
  const activeLibraryId = useAuthStore((state) => state.activeLibraryId);
  const canQuery =
    enabled && !isLocalOnly && Boolean(activeLibraryUserKey) && Boolean(activeLibraryId);

  const normalizedSeriesId = primarySeriesId?.trim() || null;
  const normalizedAuthor = author?.trim() || null;

  const seriesBookIdsQuery = useQuery({
    queryKey: queryKeys.sqliteSeriesBookIds(
      activeLibraryUserKey,
      activeLibraryId,
      normalizedSeriesId,
    ),
    queryFn: () => sqliteSeriesRepository.getSeriesBookIds(normalizedSeriesId as string),
    enabled: canQuery && Boolean(normalizedSeriesId),
    meta: { persist: false },
  });

  const seriesBookIds = useMemo(
    () => seriesBookIdsQuery.data ?? [],
    [seriesBookIdsQuery.data],
  );

  const seriesSummariesQuery = useQuery({
    queryKey: queryKeys.sqliteItemSummaries(
      activeLibraryUserKey,
      activeLibraryId,
      seriesBookIds,
    ),
    queryFn: () => sqliteSearchRepository.getItemSummariesByIds(seriesBookIds),
    enabled: canQuery && seriesBookIds.length > 0,
    meta: { persist: false },
  });

  const seriesBooks = useMemo(() => {
    const summaryById = seriesSummariesQuery.data;
    if (!seriesBookIds.length || !summaryById?.size) return [];
    return seriesBookIds
      .map((id) => summaryById.get(id))
      .filter((book): book is LibraryItemSummary => Boolean(book));
  }, [seriesBookIds, seriesSummariesQuery.data]);

  const authorSearchParams = useMemo<SqliteSearchParams>(
    () =>
      normalizedAuthor
        ? { author: normalizedAuthor, sortBy: "title", sortDirection: "asc" }
        : {},
    [normalizedAuthor],
  );

  const authorResultSetQuery = useQuery({
    queryKey: queryKeys.sqliteSearchResultSet(
      activeLibraryUserKey,
      activeLibraryId,
      authorSearchParams,
    ),
    queryFn: () => sqliteSearchRepository.querySearchResultSet(authorSearchParams),
    enabled: canQuery && Boolean(normalizedAuthor),
    meta: { persist: false },
  });

  const { inlineIds: inlineAuthorBookIds, otherCount: otherAuthorCount } = useMemo(
    () =>
      selectInlineAuthorBookIds(
        authorResultSetQuery.data?.resultIds ?? [],
        libraryItemId,
        MAX_INLINE_AUTHOR_BOOKS,
      ),
    [authorResultSetQuery.data?.resultIds, libraryItemId],
  );

  const authorSummariesQuery = useQuery({
    queryKey: queryKeys.sqliteItemSummaries(
      activeLibraryUserKey,
      activeLibraryId,
      inlineAuthorBookIds,
    ),
    queryFn: () => sqliteSearchRepository.getItemSummariesByIds(inlineAuthorBookIds),
    enabled: canQuery && inlineAuthorBookIds.length > 0,
    meta: { persist: false },
  });

  const authorBooks = useMemo(() => {
    const summaryById = authorSummariesQuery.data;
    if (!inlineAuthorBookIds.length || !summaryById?.size) return [];
    return inlineAuthorBookIds
      .map((id) => summaryById.get(id))
      .filter((book): book is LibraryItemSummary => Boolean(book));
  }, [authorSummariesQuery.data, inlineAuthorBookIds]);

  return {
    seriesBooks,
    totalSeriesCount: Math.max(seriesBookIds.length, seriesBooks.length),
    authorBooks,
    totalAuthorCount: authorResultSetQuery.data?.totalCount ?? otherAuthorCount,
    otherAuthorCount,
  };
};
