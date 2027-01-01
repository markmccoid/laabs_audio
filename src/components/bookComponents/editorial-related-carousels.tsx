import type { LibraryItemSummary } from "@/api/library-items-api";
import { CoverImage } from "@/components/images/cover-image";
import { prefetchCoverPalette } from "@/cover-palette/cover-palette-store";
import { getBookDetailHref, type BookDetailRouteSource } from "@/navigation/book-links";
import { resolveStoredDownloadCoverUri, useDeviceBooksStore } from "@/store/device-books-store";
import { COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER } from "@/theme/text-scaling";
import { useIsDarkTheme, useThemeColors } from "@/theme/use-app-theme";
import { Link } from "expo-router";
import { SymbolView } from "expo-symbols";
import { Fragment } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { formatBookDuration } from "./book-detail-formatters";
import type { EditorialSeriesEntry } from "./folio-hero";
import type { RelatedBooksResult } from "./use-related-books";

const COVER_SIZE = 96;
const CARD_WIDTH = 100;

type CoverCardProps = {
  book: LibraryItemSummary;
  sourceTab: BookDetailRouteSource;
  isCurrentBook?: boolean;
  titleLines?: 1 | 2;
};

export const RelatedBookCard = ({
  book,
  sourceTab,
  isCurrentBook = false,
  titleLines = 2,
}: CoverCardProps) => {
  const themeColors = useThemeColors();
  const isDarkTheme = useIsDarkTheme();
  const localCoverUri = useDeviceBooksStore((state) =>
    resolveStoredDownloadCoverUri(state.downloadedBookData[book.id]),
  );

  const borderColor = isCurrentBook
    ? themeColors.accent
    : isDarkTheme
      ? "rgba(255, 255, 255, 0.14)"
      : "rgba(15, 23, 42, 0.1)";

  const coverElement = (
    <CoverImage
      libraryItemId={book.id}
      coverUri={book.cover}
      localCoverUri={localCoverUri}
      variant="thumb"
      showFavoriteIndicator={false}
      showFinishedIndicator={false}
      showDownloadStatus
      style={{
        width: COVER_SIZE,
        height: COVER_SIZE,
        borderRadius: 12,
        borderCurve: "continuous",
        borderWidth: isCurrentBook ? 2 : StyleSheet.hairlineWidth,
        borderColor,
        backgroundColor: themeColors.surface,
      }}
      contentFit="cover"
    />
  );

  const durationCaption = book.duration > 0 ? formatBookDuration(book.duration) : null;

  if (isCurrentBook) {
    return (
      <View
        accessible
        accessibilityLabel={`${book.title}, current book`}
        style={{ width: CARD_WIDTH, alignItems: "flex-start" }}
      >
        <View style={{ position: "relative" }}>
          {coverElement}
          <View
            style={{
              position: "absolute",
              left: 6,
              bottom: 6,
              borderRadius: 999,
              borderCurve: "continuous",
              backgroundColor: themeColors.accent,
              paddingHorizontal: 7,
              paddingVertical: 2,
              boxShadow: "0 2px 8px rgba(15, 23, 42, 0.25)",
            }}
          >
            <Text
              maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
              numberOfLines={1}
              style={{
                fontSize: 10,
                fontWeight: "700",
                color: themeColors.accentForeground,
              }}
            >
              This book
            </Text>
          </View>
        </View>

        <Text
          maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
          numberOfLines={2}
          style={{
            marginTop: 7,
            fontSize: 12,
            lineHeight: 15,
            fontWeight: "600",
            color: themeColors.accent,
          }}
        >
          {book.title}
        </Text>
        {durationCaption ? (
          <Text
            maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
            numberOfLines={1}
            style={{
              marginTop: 2,
              fontSize: 11,
              color: themeColors.textMuted,
              fontVariant: ["tabular-nums"],
            }}
          >
            {durationCaption}
          </Text>
        ) : null}
      </View>
    );
  }

  // A zoom inside the Up Next sheet hides the whole sheet while it runs.
  const CoverZoom = sourceTab === "up-next" ? Fragment : Link.AppleZoom;
  return (
    <Link href={getBookDetailHref(book.id, { routeSource: sourceTab })} asChild>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Open ${book.title}`}
        onPressIn={() =>
          prefetchCoverPalette({
            libraryItemId: book.id,
            coverUri: book.coverFull || book.cover,
            localCoverUri,
          })
        }
        style={({ pressed }) => ({
          width: CARD_WIDTH,
          alignItems: "flex-start",
          opacity: pressed ? 0.8 : 1,
        })}
      >
        <CoverZoom>{coverElement}</CoverZoom>
        <Text
          maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
          numberOfLines={titleLines}
          ellipsizeMode="tail"
          style={{
            maxWidth: COVER_SIZE,
            marginTop: 7,
            fontSize: 12,
            lineHeight: 15,
            fontWeight: "600",
            color: themeColors.text,
          }}
        >
          {book.title}
        </Text>
        {durationCaption ? (
          <Text
            maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
            numberOfLines={1}
            style={{
              marginTop: 2,
              fontSize: 11,
              color: themeColors.textMuted,
              fontVariant: ["tabular-nums"],
            }}
          >
            {durationCaption}
          </Text>
        ) : null}
      </Pressable>
    </Link>
  );
};

type Props = {
  related: RelatedBooksResult;
  libraryItemId: string | undefined;
  seriesEntries: EditorialSeriesEntry[];
  author: string | null;
  isLocalOnly: boolean;
  sourceTab: BookDetailRouteSource;
  onSeriesPress: (seriesId: string, seriesName: string) => void;
  onAuthorPress: (authorName: string) => void;
};

export const EditorialRelatedCarousels = ({
  related,
  libraryItemId,
  seriesEntries,
  author,
  isLocalOnly,
  sourceTab,
  onSeriesPress,
  onAuthorPress,
}: Props) => {
  const themeColors = useThemeColors();
  const primarySeries = seriesEntries[0] ?? null;

  const { seriesBooks, authorBooks, totalAuthorCount } = related;
  if (isLocalOnly) return null;

  const showSeriesSection = Boolean(primarySeries);
  const trimmedAuthor = author?.trim() || null;
  const showAuthorSection = Boolean(trimmedAuthor && authorBooks.length > 0);

  if (!showSeriesSection && !showAuthorSection) return null;

  return (
    <View style={{ marginTop: 24, gap: 22 }}>
      {/* In This Series */}
      {showSeriesSection && primarySeries ? (
        <View style={{ gap: 12 }}>
          <View
            style={{
              flexDirection: "row",
              alignItems: "flex-end",
              justifyContent: "space-between",
              gap: 12,
            }}
          >
            <View style={{ flex: 1, gap: 2 }}>
              <Text
                maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
                style={{
                  fontSize: 11,
                  fontWeight: "700",
                  letterSpacing: 0.6,
                  textTransform: "uppercase",
                  color: themeColors.textMuted,
                }}
              >
                In This Series
              </Text>
              <Text
                accessibilityRole="header"
                numberOfLines={1}
                style={{
                  fontSize: 17,
                  fontWeight: "700",
                  color: themeColors.text,
                }}
              >
                {primarySeries.name}
              </Text>
            </View>

            <Pressable
              onPress={() => onSeriesPress(primarySeries.id, primarySeries.name)}
              accessibilityRole="button"
              accessibilityLabel={`See all books in ${primarySeries.name}`}
              hitSlop={8}
              style={({ pressed }) => ({
                flexDirection: "row",
                alignItems: "center",
                gap: 3,
                paddingVertical: 2,
                opacity: pressed ? 0.7 : 1,
              })}
            >
              <Text
                maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
                style={{
                  fontSize: 13,
                  fontWeight: "600",
                  color: themeColors.accent,
                }}
              >
                See All
              </Text>
              <SymbolView
                name="chevron.right"
                size={11}
                weight="semibold"
                tintColor={themeColors.accent}
              />
            </Pressable>
          </View>

          {seriesBooks.length > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={{ marginHorizontal: -20 }}
              contentContainerStyle={{ paddingHorizontal: 20, gap: 12 }}
            >
              {seriesBooks.map((book) => (
                <RelatedBookCard
                  key={book.id}
                  book={book}
                  sourceTab={sourceTab}
                  isCurrentBook={book.id === libraryItemId}
                />
              ))}
            </ScrollView>
          ) : (
            <Pressable
              onPress={() => onSeriesPress(primarySeries.id, primarySeries.name)}
              accessibilityRole="button"
              accessibilityLabel={`Browse ${primarySeries.name} series`}
              style={({ pressed }) => ({
                flexDirection: "row",
                alignItems: "center",
                gap: 12,
                borderRadius: 16,
                borderCurve: "continuous",
                backgroundColor: themeColors.surface,
                borderWidth: 1,
                borderColor: themeColors.border,
                paddingHorizontal: 14,
                paddingVertical: 12,
                opacity: pressed ? 0.84 : 1,
              })}
            >
              <View
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 10,
                  borderCurve: "continuous",
                  backgroundColor: themeColors.bg,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <SymbolView name="books.vertical.fill" size={17} tintColor={themeColors.accent} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text
                  numberOfLines={1}
                  style={{
                    fontSize: 14,
                    fontWeight: "600",
                    color: themeColors.text,
                  }}
                >
                  {primarySeries.name}
                </Text>
                <Text numberOfLines={1} style={{ fontSize: 12, color: themeColors.textMuted }}>
                  Browse all books in this series
                </Text>
              </View>
              <SymbolView
                name="chevron.right"
                size={13}
                weight="semibold"
                tintColor={themeColors.textMuted}
              />
            </Pressable>
          )}
        </View>
      ) : null}

      {/* More by [Author] */}
      {showAuthorSection && trimmedAuthor ? (
        <View style={{ gap: 12 }}>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
            }}
          >
            <Text
              accessibilityRole="header"
              numberOfLines={1}
              style={{
                flex: 1,
                fontSize: 17,
                fontWeight: "700",
                color: themeColors.text,
              }}
            >
              More by {trimmedAuthor}
            </Text>

            <Pressable
              onPress={() => onAuthorPress(trimmedAuthor)}
              accessibilityRole="button"
              accessibilityLabel={`See all ${totalAuthorCount} books by ${trimmedAuthor}`}
              hitSlop={8}
              style={({ pressed }) => ({
                flexDirection: "row",
                alignItems: "center",
                gap: 3,
                paddingVertical: 2,
                opacity: pressed ? 0.7 : 1,
              })}
            >
              <Text
                maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
                style={{
                  fontSize: 13,
                  fontWeight: "600",
                  color: themeColors.accent,
                  fontVariant: ["tabular-nums"],
                }}
              >
                See All ({totalAuthorCount})
              </Text>
              <SymbolView
                name="chevron.right"
                size={11}
                weight="semibold"
                tintColor={themeColors.accent}
              />
            </Pressable>
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={{ marginHorizontal: -20 }}
            contentContainerStyle={{ paddingHorizontal: 20, gap: 12 }}
          >
            {authorBooks.map((book) => (
              <RelatedBookCard key={book.id} book={book} sourceTab={sourceTab} titleLines={1} />
            ))}
          </ScrollView>
        </View>
      ) : null}
    </View>
  );
};
