import { COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER } from "@/theme/text-scaling";
import type { BookDetailRouteSource } from "@/navigation/book-links";
import { useEbookAccentColor, useThemeColors } from "@/theme/use-app-theme";
import { SymbolView } from "expo-symbols";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Svg, { Circle } from "react-native-svg";
import {
  clampPercent,
  formatBookmarkCountSublabel,
  formatShelfCountSublabel,
} from "./book-detail-formatters";
import { useBookActions } from "./use-book-actions";

type Props = {
  libraryItemId: string | undefined;
  bookPaletteKey?: string;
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
  bookPaletteKey,
  sourceTab,
  totalAudioBytes,
}: Props) => {
  const themeColors = useThemeColors();

  const ebookGreen = useEbookAccentColor();
  const {
    bookmarkCount,
    downloadTile,
    isDownloading,
    isFullyDownloaded,
    openBookmarks,
    openBookshelves,
    openDownloads,
    progressPercent,
    shelfMemberCount,
  } = useBookActions({ libraryItemId, bookPaletteKey, sourceTab, totalAudioBytes });

  const downloadColor = isFullyDownloaded ? ebookGreen : themeColors.accent;
  const tools = [
    {
      label: downloadTile.label,
      detail: downloadTile.sublabel,
      icon: isFullyDownloaded ? "checkmark.circle.fill" : "arrow.down.circle",
      color: downloadColor,
      onPress: openDownloads,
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
        const disabled = !libraryItemId;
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
