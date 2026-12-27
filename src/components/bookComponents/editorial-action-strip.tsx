import { useResolvedListeningOwnerKey } from "@/auth/listening-owner";
import { useBookShelfManagementOptions } from "@/hooks/use-shelf-membership-options";
import { isImportedAudiobookId } from "@/imported/imported-audiobook-identity";
import type { BookDetailRouteSource } from "@/navigation/book-links";
import {
  selectIsAnotherDownloadActive,
  selectIsBookActivelyDownloading,
  selectIsBookFullyDownloaded,
  selectLocalBookmarksForBook,
  useDeviceBooksStore,
} from "@/store/device-books-store";
import { COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER } from "@/theme/text-scaling";
import { useEbookAccentColor, useIsDarkTheme, useThemeColors } from "@/theme/use-app-theme";
import { router } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useMemo } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Svg, { Circle } from "react-native-svg";
import {
  clampPercent,
  formatBookmarkCountSublabel,
  formatShelfCountSublabel,
  resolveDownloadTilePresentation,
} from "./book-detail-formatters";

type Props = {
  libraryItemId: string | undefined;
  sourceTab: BookDetailRouteSource;
  totalAudioBytes: number | null;
};

const DownloadRing = ({
  percent,
  trackColor,
  accentColor,
}: {
  percent: number;
  trackColor: string;
  accentColor: string;
}) => {
  const clamped = clampPercent(percent);
  const size = 24;
  const strokeWidth = 2.6;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (clamped / 100) * circumference;

  return (
    <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      <Svg width={size} height={size}>
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke={trackColor}
          strokeOpacity={0.35}
          strokeWidth={strokeWidth}
          fill="none"
        />
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke={accentColor}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          fill="none"
          rotation={-90}
          originX={size / 2}
          originY={size / 2}
        />
      </Svg>
      <View
        pointerEvents="none"
        style={{
          position: "absolute",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <SymbolView name="arrow.down" size={10} weight="bold" tintColor={accentColor} />
      </View>
    </View>
  );
};

export const EditorialActionStrip = ({ libraryItemId, sourceTab, totalAudioBytes }: Props) => {
  const themeColors = useThemeColors();
  const isDarkTheme = useIsDarkTheme();
  const ebookGreen = useEbookAccentColor();
  const resolvedUserKey = useResolvedListeningOwnerKey(libraryItemId);

  const downloadProgress = useDeviceBooksStore((state) => state.downloadProgress);
  const isFullyDownloaded = useDeviceBooksStore((state) =>
    libraryItemId ? selectIsBookFullyDownloaded(state, libraryItemId) : false,
  );
  const isDownloadingRaw = useDeviceBooksStore((state) =>
    selectIsBookActivelyDownloading(state, libraryItemId),
  );
  const isAnotherDownloadActive = useDeviceBooksStore((state) =>
    selectIsAnotherDownloadActive(state, libraryItemId),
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

  const isDownloading = isDownloadingRaw && !isFullyDownloaded;
  const progressPercent = isDownloading ? clampPercent(downloadProgress?.progress ?? 0) : 0;

  const downloadTile = resolveDownloadTilePresentation({
    isFullyDownloaded,
    isDownloading,
    isAnotherDownloadActive,
    progressPercent,
    totalBytes: totalAudioBytes,
  });

  const downloadBorderColor =
    downloadTile.tone === "downloaded"
      ? ebookGreen
      : downloadTile.tone === "downloading"
        ? themeColors.accent
        : themeColors.border;

  const downloadTintColor =
    downloadTile.tone === "downloaded"
      ? ebookGreen
      : downloadTile.tone === "downloading"
        ? themeColors.accent
        : null;

  const openDownloads = () => {
    if (!libraryItemId || isAnotherDownloadActive) return;
    router.push({
      pathname: "/book-downloads",
      params: { libraryItemId, sourceBookRoute: sourceTab },
    });
  };

  const openBookmarks = () => {
    if (!libraryItemId) return;
    router.push({
      pathname: "/book-bookmarks",
      params: { libraryItemId },
    });
  };

  const openBookshelves = () => {
    if (!libraryItemId) return;
    router.push({
      pathname: "/book-bookshelves",
      params: { libraryItemId },
    });
  };

  const bookmarkSublabel = formatBookmarkCountSublabel(bookmarkCount);
  const shelfSublabel = formatShelfCountSublabel(shelfMemberCount);

  return (
    <View style={{ marginTop: 12, flexDirection: "row", gap: 10 }}>
      {/* Tile 1: Download */}
      <Pressable
        onPress={openDownloads}
        disabled={!libraryItemId || isAnotherDownloadActive}
        accessibilityRole="button"
        accessibilityLabel={`${downloadTile.label}, ${downloadTile.sublabel}`}
        style={({ pressed }) => ({
          flex: 1,
          borderRadius: 16,
          borderCurve: "continuous",
          backgroundColor: themeColors.surface,
          borderWidth: 1,
          borderColor: downloadBorderColor,
          paddingVertical: 11,
          paddingHorizontal: 8,
          alignItems: "center",
          justifyContent: "center",
          gap: 3,
          overflow: "hidden",
          opacity:
            !libraryItemId || isAnotherDownloadActive ? 0.45 : pressed ? 0.82 : 1,
        })}
      >
        {downloadTintColor ? (
          <View
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFill,
              {
                backgroundColor: downloadTintColor,
                opacity: isDarkTheme ? 0.13 : 0.08,
              },
            ]}
          />
        ) : null}

        <View style={{ height: 24, justifyContent: "center", alignItems: "center" }}>
          {downloadTile.tone === "downloading" ? (
            <DownloadRing
              percent={progressPercent}
              trackColor={themeColors.border}
              accentColor={themeColors.accent}
            />
          ) : downloadTile.tone === "downloaded" ? (
            <SymbolView name="checkmark.circle.fill" size={21} tintColor={ebookGreen} />
          ) : (
            <SymbolView name="arrow.down.circle" size={21} tintColor={themeColors.text} />
          )}
        </View>

        <Text
          maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
          numberOfLines={1}
          style={{
            fontSize: 12,
            fontWeight: "600",
            color:
              downloadTile.tone === "downloaded"
                ? ebookGreen
                : downloadTile.tone === "downloading"
                  ? themeColors.accent
                  : themeColors.text,
          }}
        >
          {downloadTile.label}
        </Text>
        <Text
          maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
          numberOfLines={1}
          style={{
            fontSize: 11,
            color:
              downloadTile.tone === "downloading"
                ? themeColors.accent
                : themeColors.textMuted,
            fontVariant: ["tabular-nums"],
          }}
        >
          {downloadTile.sublabel}
        </Text>

        {downloadTile.tone === "downloading" ? (
          <View
            pointerEvents="none"
            style={{
              position: "absolute",
              left: 0,
              right: 0,
              bottom: 0,
              height: 3,
              backgroundColor: isDarkTheme
                ? "rgba(255, 255, 255, 0.12)"
                : "rgba(15, 23, 42, 0.1)",
            }}
          >
            <View
              style={{
                width: `${progressPercent}%`,
                height: "100%",
                backgroundColor: themeColors.accent,
              }}
            />
          </View>
        ) : null}
      </Pressable>

      {/* Tile 2: Bookmarks */}
      <Pressable
        onPress={openBookmarks}
        disabled={!libraryItemId}
        accessibilityRole="button"
        accessibilityLabel={`Bookmarks, ${bookmarkSublabel}`}
        style={({ pressed }) => ({
          flex: 1,
          borderRadius: 16,
          borderCurve: "continuous",
          backgroundColor: themeColors.surface,
          borderWidth: 1,
          borderColor: themeColors.border,
          paddingVertical: 11,
          paddingHorizontal: 8,
          alignItems: "center",
          justifyContent: "center",
          gap: 3,
          opacity: !libraryItemId ? 0.45 : pressed ? 0.82 : 1,
        })}
      >
        <View style={{ height: 24, justifyContent: "center", alignItems: "center" }}>
          <SymbolView
            name={bookmarkCount > 0 ? "bookmark.fill" : "bookmark"}
            size={20}
            tintColor={bookmarkCount > 0 ? themeColors.accent : themeColors.text}
          />
        </View>
        <Text
          maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
          numberOfLines={1}
          style={{
            fontSize: 12,
            fontWeight: "600",
            color: themeColors.text,
          }}
        >
          Bookmarks
        </Text>
        <Text
          maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
          numberOfLines={1}
          style={{
            fontSize: 11,
            color: bookmarkCount > 0 ? themeColors.accent : themeColors.textMuted,
            fontVariant: ["tabular-nums"],
          }}
        >
          {bookmarkSublabel}
        </Text>
      </Pressable>

      {/* Tile 3: Bookshelves */}
      <Pressable
        onPress={openBookshelves}
        disabled={!libraryItemId}
        accessibilityRole="button"
        accessibilityLabel={`Bookshelves, ${shelfSublabel}`}
        style={({ pressed }) => ({
          flex: 1,
          borderRadius: 16,
          borderCurve: "continuous",
          backgroundColor: themeColors.surface,
          borderWidth: 1,
          borderColor: themeColors.border,
          paddingVertical: 11,
          paddingHorizontal: 8,
          alignItems: "center",
          justifyContent: "center",
          gap: 3,
          opacity: !libraryItemId ? 0.45 : pressed ? 0.82 : 1,
        })}
      >
        <View style={{ height: 24, justifyContent: "center", alignItems: "center" }}>
          <SymbolView
            name={shelfMemberCount > 0 ? "books.vertical.fill" : "books.vertical"}
            size={20}
            tintColor={shelfMemberCount > 0 ? themeColors.accent : themeColors.text}
          />
        </View>
        <Text
          maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
          numberOfLines={1}
          style={{
            fontSize: 12,
            fontWeight: "600",
            color: themeColors.text,
          }}
        >
          Shelves
        </Text>
        <Text
          maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
          numberOfLines={1}
          style={{
            fontSize: 11,
            color: shelfMemberCount > 0 ? themeColors.accent : themeColors.textMuted,
            fontVariant: ["tabular-nums"],
          }}
        >
          {shelfSublabel}
        </Text>
      </Pressable>
    </View>
  );
};
