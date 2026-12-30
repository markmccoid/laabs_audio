import { useSheetBackgroundColor } from "@/components/bookComponents/book-detail-sheet-theme";
import type { LibraryItemSummary } from "@/api/library-items-api";
import {
  normalizeUserProgressByLibraryItemId,
  type UserBookProgress,
} from "@/api/me-api";
import { useAuthStore } from "@/auth/auth-store";
import { LIBRARY_BOOK_ACTIONS } from "@/components/books/book-action-types";
import { BookListItem } from "@/components/books/book-list-item";
import { sqliteSearchRepository } from "@/data/sqlite/search-repository";
import {
  useGetSeriesWithProgress,
  useGetUserServerState,
} from "@/hooks/abs-data-hooks";
import { useBookListIndicators } from "@/hooks/use-book-list-indicators";
import {
  getBookDetailHref,
  type BookDetailRouteSource,
} from "@/navigation/book-links";
import { queryKeys } from "@/query/query-keys";
import { useThemeColors } from "@/theme/use-app-theme";
import { FlashList } from "@shopify/flash-list";
import { useQuery } from "@tanstack/react-query";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useCallback, useMemo } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

const resolveParam = (value: string | string[] | undefined) =>
  Array.isArray(value) ? value[0] : value;

export const BookSeriesSheet = () => {
  const themeColors = useThemeColors();
  const sheetBackground = useSheetBackgroundColor();
  const insets = useSafeAreaInsets();
  const activeLibraryId = useAuthStore((state) => state.activeLibraryId);
  const activeLibraryUserKey = useAuthStore(
    (state) => state.activeLibraryUserKey,
  );
  const isOffline = useAuthStore((state) => state.isOnline === false);
  const { data: userServerState } = useGetUserServerState();
  const {
    seriesId: seriesIdParam,
    seriesName: seriesNameParam,
    currentAudiobookId: currentAudiobookIdParam,
    sourceTab: sourceTabParam,
  } = useLocalSearchParams<{
    seriesId?: string | string[];
    seriesName?: string | string[];
    currentAudiobookId?: string | string[];
    sourceTab?: string | string[];
  }>();
  const seriesId = resolveParam(seriesIdParam);
  const seriesName = resolveParam(seriesNameParam) ?? "Series";
  const currentAudiobookId = resolveParam(currentAudiobookIdParam);
  const sourceTabParamResolved = resolveParam(sourceTabParam);
  const sourceTab: BookDetailRouteSource =
    sourceTabParamResolved === "search"
      ? "search"
      : sourceTabParamResolved === "library"
        ? "library"
        : "home";
  const {
    data: seriesWithProgress,
    isLoading,
    isError,
    refetch,
  } = useGetSeriesWithProgress(seriesId);

  const progressByBookId = useMemo(
    () =>
      normalizeUserProgressByLibraryItemId(
        userServerState as
          | (typeof userServerState & {
              progressByBookId?: Record<string, UserBookProgress>;
            })
          | undefined,
      ),
    [userServerState],
  );
  const seriesLibraryItemIds = useMemo(
    () => seriesWithProgress?.progress?.libraryItemIds ?? [],
    [seriesWithProgress?.progress?.libraryItemIds],
  );
  const { data: seriesItemById } = useQuery({
    queryKey: queryKeys.sqliteItemSummaries(
      activeLibraryUserKey,
      activeLibraryId,
      seriesLibraryItemIds,
    ),
    queryFn: () =>
      sqliteSearchRepository.getItemSummariesByIds(seriesLibraryItemIds),
    enabled:
      Boolean(activeLibraryUserKey) &&
      Boolean(activeLibraryId) &&
      seriesLibraryItemIds.length > 0,
  });
  const seriesBooks = useMemo(() => {
    if (!seriesLibraryItemIds.length || !seriesItemById?.size) return [];
    return seriesLibraryItemIds
      .map((libraryItemId) => seriesItemById.get(libraryItemId))
      .filter((book): book is LibraryItemSummary => Boolean(book));
  }, [seriesItemById, seriesLibraryItemIds]);

  const missingBooksCount = Math.max(
    0,
    seriesLibraryItemIds.length - seriesBooks.length,
  );

  const { favoriteIds } = useBookListIndicators();

  const handleBookPress = useCallback(
    (libraryItemId: string) => {
      if (currentAudiobookId && libraryItemId === currentAudiobookId) {
        router.back();
        return;
      }

      const destination = getBookDetailHref(libraryItemId, {
        routeSource: sourceTab,
      });

      router.back();
      setTimeout(() => {
        router.push(destination);
      }, 0);
    },
    [currentAudiobookId, sourceTab],
  );

  const renderSeriesBook = useCallback(
    ({ item }: { item: LibraryItemSummary }) => {
      const progress = progressByBookId[item.id];

      return (
        <BookListItem
          book={item}
          actionIds={LIBRARY_BOOK_ACTIONS}
          isOffline={isOffline}
          isFavorite={favoriteIds.has(item.id)}
          isFinished={Boolean(progress?.isFinished)}
          isCurrentAudiobook={currentAudiobookId === item.id}
          progress={progress}
          onPress={() => handleBookPress(item.id)}
        />
      );
    },
    [currentAudiobookId, favoriteIds, handleBookPress, isOffline, progressByBookId],
  );

  return (
    <View style={{ flex: 1, backgroundColor: sheetBackground }}>
      <Stack.Screen options={{ headerTitle: seriesName }} />

      {!seriesId ? (
        <View
          style={{
            flex: 1,
            alignItems: "center",
            justifyContent: "center",
            paddingHorizontal: 24,
          }}
        >
          <Text
            selectable
            style={{
              color: themeColors.textMuted,
              fontSize: 14,
              textAlign: "center",
            }}
          >
            Series ID is missing. Close and reopen the series list.
          </Text>
        </View>
      ) : isLoading ? (
        <View
          style={{
            flex: 1,
            alignItems: "center",
            justifyContent: "center",
            gap: 10,
          }}
        >
          <ActivityIndicator size="small" color={themeColors.accent} />
          <Text
            selectable
            style={{ color: themeColors.textMuted, fontSize: 13 }}
          >
            Loading series books...
          </Text>
        </View>
      ) : isError ? (
        <View
          style={{
            flex: 1,
            alignItems: "center",
            justifyContent: "center",
            paddingHorizontal: 24,
            gap: 10,
          }}
        >
          <Text
            selectable
            style={{
              color: themeColors.textMuted,
              fontSize: 14,
              textAlign: "center",
            }}
          >
            Could not load this series right now.
          </Text>
          <Pressable
            onPress={() => {
              void refetch();
            }}
            style={({ pressed }) => ({
              borderRadius: 12,
              borderCurve: "continuous",
              borderWidth: 1,
              borderColor: themeColors.accent,
              backgroundColor: themeColors.accent,
              paddingHorizontal: 14,
              paddingVertical: 9,
              opacity: pressed ? 0.85 : 1,
            })}
          >
            <Text
              selectable
              style={{
                color: themeColors.accentForeground,
                fontWeight: "700",
                fontSize: 13,
              }}
            >
              Retry
            </Text>
          </Pressable>
        </View>
      ) : (
        <FlashList
          data={seriesBooks}
          keyExtractor={(item) => item.id}
          // estimatedItemSize={116}
          renderItem={renderSeriesBook}
          // ItemSeparatorComponent={() => <View style={{ height: 10 }} />}
          ListHeaderComponent={
            <View className="p-2 gap-1">
              <Text
                selectable
                style={{
                  color: themeColors.text,
                  fontSize: 15,
                  fontWeight: "600",
                }}
              >
                {seriesWithProgress?.name ?? seriesName}
              </Text>
              <Text
                selectable
                style={{ color: themeColors.textMuted, fontSize: 12 }}
              >
                {seriesBooks.length} cached{" "}
                {seriesBooks.length === 1 ? "book" : "books"}
                {missingBooksCount > 0
                  ? ` (${missingBooksCount} unavailable offline)`
                  : ""}
              </Text>
            </View>
          }
          ListEmptyComponent={
            <Text
              selectable
              style={{ color: themeColors.textMuted, fontSize: 14 }}
            >
              {seriesLibraryItemIds.length === 0
                ? "No books found in this series."
                : "Series books are not available in the current catalog cache."}
            </Text>
          }
          contentInsetAdjustmentBehavior="automatic"
          contentContainerStyle={{
            // paddingHorizontal: 16,
            paddingTop: 12,
            paddingBottom: Math.max(24, insets.bottom + 12),
          }}
          showsVerticalScrollIndicator={false}
        />
      )}
    </View>
  );
};
