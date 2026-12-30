import type { LibraryItemSummary } from "@/api/library-items-api";
import type { UserBookProgress } from "@/api/me-api";
import { hasEbookAvailable } from "@/components/bookComponents/ebook-files";
import { BookActionMenu } from "@/components/books/book-action-menu";
import { toBookMenuItems } from "@/components/books/book-menu-items";
import { useBookActionController } from "@/components/books/book-action-controller";
import {
  LIBRARY_BOOK_ACTIONS,
  type BookActionId,
} from "@/components/books/book-action-types";
import { CoverImage } from "@/components/images/cover-image";
import { useBookShelfManagementOptions } from "@/hooks/use-shelf-membership-options";
import {
  resolveStoredDownloadCoverUri,
  selectHasPlayableBookDownload,
  useDeviceBooksStore,
} from "@/store/device-books-store";
import type { BookDetailRouteSource } from "@/navigation/book-links";
import { useEbookAccentColor, useThemeColors } from "@/theme/use-app-theme";
import { formatSeconds } from "@/utils/formatUtils";
import type { Href } from "expo-router";
import { Link } from "expo-router";
import { prefetchCoverPalette } from "@/cover-palette/cover-palette-store";
import { SymbolView } from "expo-symbols";
import { Fragment } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

const STACKED_BADGE_TOP_OFFSET = 34;

export type BookListItemProps = {
  book: LibraryItemSummary;
  isFavorite?: boolean;
  isFinished?: boolean;
  isOffline?: boolean;
  isCurrentAudiobook?: boolean;
  href?: Href;
  onPress?: () => void;
  showSeries?: boolean;
  progress?: UserBookProgress;
  actionIds?: readonly BookActionId[];
  enableLongPressMenu?: boolean;
  /** Adds View Author to the long-press menu; the tab its books open in. */
  authorSheetTab?: BookDetailRouteSource;
  showRowBorders?: boolean;
};

export const BookListItem = ({
  book,
  isFavorite = false,
  isFinished = false,
  isOffline = false,
  isCurrentAudiobook = false,
  href,
  onPress,
  showSeries = true,
  progress,
  actionIds = LIBRARY_BOOK_ACTIONS,
  enableLongPressMenu = true,
  authorSheetTab,
  showRowBorders = true,
}: BookListItemProps) => {
  const themeColors = useThemeColors();
  const ebookGreen = useEbookAccentColor();
  const hasEbook = hasEbookAvailable(book);
  const isDownloaded = useDeviceBooksStore((state) =>
    selectHasPlayableBookDownload(state, book.id),
  );
  const localCoverUri = useDeviceBooksStore((state) =>
    resolveStoredDownloadCoverUri(state.downloadedBookData[book.id]),
  );
  const shelfMembershipOptions = useBookShelfManagementOptions(
    enableLongPressMenu && actionIds.includes("bookshelves") ? book.id : null,
  );
  const { resolvedActions } = useBookActionController({
    book,
    progress,
    isFavorite,
    isFinished,
    actionIds: enableLongPressMenu ? actionIds : [],
    authorSheetTab,
    shelfMembershipOptions,
  });
  const showOfflineUnavailable = isOffline && !isDownloaded;
  const resolvedSeriesName = (book.seriesName ?? book.series ?? "").trim();
  const hasSeries = showSeries && resolvedSeriesName.length > 0;
  const narratorName = book.narratedBy?.trim();
  const hasNarrator = Boolean(narratorName);
  // Rows that navigate by href zoom the detail screen out of their cover; onPress-only
  // rows (sheets) have no Link to host a zoom source.
  const CoverZoom = href ? Link.AppleZoom : Fragment;
  const content = (
    <Pressable
      onPress={onPress}
      onPressIn={() =>
        prefetchCoverPalette({
          libraryItemId: book.id,
          coverUri: book.cover,
          localCoverUri,
        })
      }
      disabled={!onPress && !href}
      accessibilityRole={onPress || href ? "button" : undefined}
      accessibilityState={isCurrentAudiobook ? { selected: true } : undefined}
      style={({ pressed }) => ({
        width: "100%",
        opacity: pressed ? 0.86 : 1,
      })}
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          paddingVertical: 8,
          paddingHorizontal: 10,
          marginVertical: 4,
          width: "100%",
          maxWidth: "100%",
          overflow: "hidden",
          backgroundColor: isCurrentAudiobook
            ? themeColors.bg
            : themeColors.surface,
          borderTopWidth: showRowBorders ? StyleSheet.hairlineWidth : 0,
          borderBottomWidth: showRowBorders ? StyleSheet.hairlineWidth : 0,
          borderColor: themeColors.accent,
        }}
      >
        <CoverZoom>
          <View style={{ width: 100, height: 100 }}>
            <CoverImage
              libraryItemId={book.id}
              coverUri={book.cover}
              localCoverUri={localCoverUri}
              variant="thumb"
              showFavoriteIndicator={isFavorite}
              showFinishedIndicator={isFinished}
              showDownloadStatus
              style={{
                width: 100,
                height: 100,
                borderRadius: 15,
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: themeColors.accent,
                backgroundColor: themeColors.bg,
                opacity: showOfflineUnavailable ? 0.55 : 1,
              }}
            />
            {showOfflineUnavailable ? (
              <View
                style={{
                  position: "absolute",
                  top: isFinished ? STACKED_BADGE_TOP_OFFSET : 6,
                  right: 6,
                  borderRadius: 999,
                  borderCurve: "continuous",
                  borderWidth: 1,
                  borderColor: themeColors.border,
                  backgroundColor: themeColors.surface,
                  width: 22,
                  height: 22,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <SymbolView
                  name="wifi.slash"
                  size={12}
                  tintColor={themeColors.textMuted}
                />
              </View>
            ) : null}
          </View>
        </CoverZoom>
        <View
          style={{
            flex: 1,
            flexShrink: 1,
            minWidth: 0,
            justifyContent: "space-between",
            alignItems: "flex-start",
          }}
        >
          <View
            style={{
              width: "100%",
              minWidth: 0,
              flexDirection: "row",
              alignItems: "flex-start",
              gap: 8,
            }}
          >
            <Text
              selectable
              numberOfLines={2}
              lineBreakMode="tail"
              style={{
                flex: 1,
                flexShrink: 1,
                minWidth: 0,
                color: themeColors.text,
                fontSize: 16,
                fontWeight: "600",
              }}
            >
              {book.title}
            </Text>
            {isCurrentAudiobook ? (
              <View
                style={{
                  borderRadius: 999,
                  borderCurve: "continuous",
                  backgroundColor: themeColors.accent,
                  paddingHorizontal: 8,
                  paddingVertical: 3,
                }}
              >
                <Text
                  selectable
                  numberOfLines={1}
                  style={{
                    color: themeColors.accentForeground,
                    fontSize: 11,
                    fontWeight: "700",
                  }}
                >
                  Current
                </Text>
              </View>
            ) : null}
          </View>
          <View
            style={{
              marginTop: 2,
              width: "100%",
              minWidth: 0,
              flexDirection: "row",
              alignItems: "center",
              gap: 4,
            }}
          >
            <SymbolView
              name="person.fill"
              tintColor={themeColors.textMuted}
              size={14}
            />
            <Text
              selectable
              numberOfLines={1}
              lineBreakMode="tail"
              style={{
                flex: 1,
                flexShrink: 1,
                minWidth: 0,
                color: themeColors.textMuted,
                fontSize: 15,
              }}
            >
              {book.author || "Unknown author"}
            </Text>
          </View>
          {hasNarrator ? (
            <View
              style={{
                marginTop: 1,
                width: "100%",
                minWidth: 0,
                flexDirection: "row",
                alignItems: "center",
                gap: 4,
              }}
            >
              <SymbolView
                name="person.wave.2.fill"
                tintColor={themeColors.textMuted}
                size={14}
              />
              <Text
                selectable
                numberOfLines={1}
                lineBreakMode="tail"
                style={{
                  flex: 1,
                  flexShrink: 1,
                  minWidth: 0,
                  color: themeColors.textMuted,
                  fontSize: 13,
                }}
              >
                {narratorName}
              </Text>
            </View>
          ) : null}
          {hasSeries ? (
            <Text
              selectable
              numberOfLines={1}
              lineBreakMode="tail"
              style={{
                maxWidth: "100%",
                flexShrink: 1,
                color: themeColors.textMuted,
                fontSize: 13,
                marginTop: 1,
              }}
            >
              {resolvedSeriesName}
            </Text>
          ) : null}
          <View
            style={{
              marginTop: hasSeries || hasNarrator ? 2 : 4,
              width: "100%",
              flexDirection: "row",
              gap: 16,
            }}
          >
            <View
              style={{ flexDirection: "row", gap: 4, alignItems: "center" }}
            >
              <SymbolView
                name="hourglass"
                tintColor={themeColors.textMuted}
                size={16}
              />
              <Text
                selectable
                numberOfLines={1}
                style={{ color: themeColors.textMuted, fontSize: 13 }}
              >
                {formatSeconds(book.duration)}
              </Text>
            </View>
            <View
              style={{ flexDirection: "row", gap: 4, alignItems: "center" }}
            >
              <SymbolView
                name="calendar"
                tintColor={themeColors.textMuted}
                size={16}
              />
              <Text
                selectable
                style={{ color: themeColors.textMuted, fontSize: 13 }}
              >
                {book.publishedYear ?? "-"}
              </Text>
            </View>
            {hasEbook ? (
              <View
                accessible
                accessibilityLabel="Ebook available"
                style={{ flexDirection: "row", gap: 4, alignItems: "center" }}
              >
                <SymbolView
                  name="book.badge.plus.fill"
                  tintColor={ebookGreen}
                  size={16}
                />
                <Text
                  selectable
                  style={{ color: ebookGreen, fontSize: 13, fontWeight: "600" }}
                >
                  EBook
                </Text>
              </View>
            ) : null}
          </View>
        </View>
      </View>
    </Pressable>
  );
  const linkedContent = href ? (
    <Link href={href} asChild>
      {content}
    </Link>
  ) : (
    <View>{content}</View>
  );

  if (!enableLongPressMenu) {
    return linkedContent;
  }

  return (
    <BookActionMenu
      title={book.title}
      items={toBookMenuItems(resolvedActions, { isFavorite, isFinished })}
      style={{ width: "100%" }}
    >
      {linkedContent}
    </BookActionMenu>
  );
};

// Skeleton matching BookListItem geometry for rows whose summary has not
// resolved yet (windowed Search Result Set resolution).
export const BookListItemPlaceholder = ({
  showRowBorders = true,
}: {
  showRowBorders?: boolean;
}) => {
  const themeColors = useThemeColors();
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        paddingVertical: 8,
        paddingHorizontal: 10,
        marginVertical: 4,
        backgroundColor: themeColors.surface,
        borderTopWidth: showRowBorders ? StyleSheet.hairlineWidth : 0,
        borderBottomWidth: showRowBorders ? StyleSheet.hairlineWidth : 0,
        borderColor: themeColors.accent,
      }}
    >
      <View
        style={{
          width: 100,
          height: 100,
          borderRadius: 15,
          backgroundColor: themeColors.bg,
        }}
      />
      <View style={{ flex: 1, gap: 8 }}>
        <View
          style={{
            height: 16,
            width: "70%",
            borderRadius: 4,
            backgroundColor: themeColors.bg,
          }}
        />
        <View
          style={{
            height: 14,
            width: "45%",
            borderRadius: 4,
            backgroundColor: themeColors.bg,
          }}
        />
      </View>
    </View>
  );
};
