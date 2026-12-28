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
import { useEbookAccentColor, useThemeColors } from "@/theme/use-app-theme";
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
  bookDetailBackground?: string;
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
  const size = 17;
  const strokeWidth = 2;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (clamped / 100) * circumference;

  return (
    <View
      style={{
        width: size,
        height: size,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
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

export const EditorialActionStrip = ({
  libraryItemId,
  bookDetailBackground,
  sourceTab,
  totalAudioBytes,
}: Props) => {
  const themeColors = useThemeColors();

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

  const downloadColor = isFullyDownloaded ? ebookGreen : themeColors.accent;
  const openDownloads = () => {
    if (!libraryItemId || isAnotherDownloadActive) return;
    router.push({
      pathname: "/book-downloads",
      params: { libraryItemId, bookDetailBackground, sourceBookRoute: sourceTab },
    });
  };

  const openBookmarks = () => {
    if (!libraryItemId) return;
    router.push({
      pathname: "/book-bookmarks",
      params: { libraryItemId, bookDetailBackground },
    });
  };

  const openBookshelves = () => {
    if (!libraryItemId) return;
    router.push({
      pathname: "/book-bookshelves",
      params: { libraryItemId, bookDetailBackground },
    });
  };

  const tools = [
    {
      label: downloadTile.label,
      detail: downloadTile.sublabel,
      icon: isFullyDownloaded ? "checkmark.circle.fill" : "arrow.down.circle",
      color: downloadColor,
      onPress: openDownloads,
      disabled: isAnotherDownloadActive,
    },
    {
      label: "Bookmarks",
      detail: formatBookmarkCountSublabel(bookmarkCount),
      icon: "bookmark",
      color: themeColors.text,
      onPress: openBookmarks,
    },
    {
      label: "Shelves",
      detail: formatShelfCountSublabel(shelfMemberCount),
      icon: "books.vertical",
      color: themeColors.text,
      onPress: openBookshelves,
    },
  ] as const;
  return (
    <View
      style={{
        flexDirection: "row",
        marginTop: 12,
        backgroundColor: themeColors.surface,
        borderRadius: 16,
        paddingVertical: 5,
      }}
    >
      {tools.map((tool, index) => {
        const disabled = !libraryItemId || ("disabled" in tool && tool.disabled);
        return (
          <Pressable
            key={tool.label}
            disabled={disabled}
            onPress={tool.onPress}
            accessibilityRole="button"
            accessibilityLabel={tool.label + ", " + tool.detail}
            style={({ pressed }) => ({
              flex: index === 0 ? 1.16 : 1,
              alignItems: "center",
              minHeight: 44,
              justifyContent: "center",
              paddingHorizontal: 3,
              gap: 3,
              borderLeftWidth: index === 0 ? 0 : StyleSheet.hairlineWidth,
              borderColor: themeColors.border,
              opacity: disabled ? 0.5 : pressed ? 0.65 : 1,
            })}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
              {index === 0 && isDownloading ? (
                <DownloadRing
                  percent={progressPercent}
                  trackColor={themeColors.border}
                  accentColor={downloadColor}
                />
              ) : (
                <SymbolView name={tool.icon} size={17} tintColor={tool.color} />
              )}
              <Text
                maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
                adjustsFontSizeToFit
                numberOfLines={1}
                style={{ flexShrink: 1, fontSize: 13, fontWeight: "600", color: tool.color }}
              >
                {tool.label}
              </Text>
            </View>
            <Text
              maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
              style={{
                textAlign: "center",
                fontSize: 12,
                color: themeColors.textMuted,
              }}
            >
              {tool.detail}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
};
