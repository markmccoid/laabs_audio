import type { BookDetailRouteSource } from "@/navigation/book-links";
import { COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER } from "@/theme/text-scaling";
import {
  useDangerColor,
  useEbookAccentColor,
  useIsDarkTheme,
  useThemeColors,
} from "@/theme/use-app-theme";
import { SymbolView, type SFSymbol } from "expo-symbols";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Svg, { Circle } from "react-native-svg";
import {
  clampPercent,
  formatBookmarkCountSublabel,
  formatShelfCountSublabel,
} from "../book-detail-formatters";
import { useBookActions } from "../use-book-actions";

const BUTTON_SIZE = 54;
const RING_WIDTH = 3;
const RING_RADIUS = (BUTTON_SIZE - RING_WIDTH) / 2;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

type ActionProps = {
  label: string;
  detail: string;
  detailColor?: string;
  icon: SFSymbol;
  color: string;
  /** Draws a ring around the button, 0 to 100. */
  percent?: number;
  disabled: boolean;
  onPress: () => void;
};

const Action = ({
  label,
  detail,
  detailColor,
  icon,
  color,
  percent,
  disabled,
  onPress,
}: ActionProps) => {
  const colors = useThemeColors();
  const isDark = useIsDarkTheme();
  return (
    <Pressable
      disabled={disabled}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${detail}`}
      style={({ pressed }) => ({
        flex: 1,
        alignItems: "center",
        opacity: disabled ? 0.5 : pressed ? 0.6 : 1,
      })}
    >
      <View
        style={{
          width: BUTTON_SIZE,
          height: BUTTON_SIZE,
          borderRadius: BUTTON_SIZE / 2,
          overflow: "hidden",
          alignItems: "center",
          justifyContent: "center",
          marginBottom: 7,
        }}
      >
        <View
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: color, opacity: isDark ? 0.24 : 0.13 },
          ]}
        />
        {percent !== undefined ? (
          <Svg width={BUTTON_SIZE} height={BUTTON_SIZE} style={StyleSheet.absoluteFill}>
            <Circle
              cx={BUTTON_SIZE / 2}
              cy={BUTTON_SIZE / 2}
              r={RING_RADIUS}
              stroke={color}
              strokeWidth={RING_WIDTH}
              strokeLinecap="round"
              strokeDasharray={RING_LENGTH}
              strokeDashoffset={RING_LENGTH * (1 - clampPercent(percent) / 100)}
              fill="none"
              rotation={-90}
              originX={BUTTON_SIZE / 2}
              originY={BUTTON_SIZE / 2}
            />
          </Svg>
        ) : null}
        <SymbolView name={icon} size={22} weight="medium" tintColor={color} />
      </View>
      <Text
        numberOfLines={1}
        maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
        style={{ fontSize: 13, fontWeight: "600", color: colors.text }}
      >
        {label}
      </Text>
      <Text
        numberOfLines={1}
        maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
        style={{
          marginTop: 1,
          fontSize: 12,
          fontVariant: ["tabular-nums"],
          color: detailColor ?? colors.textMuted,
        }}
      >
        {detail}
      </Text>
    </Pressable>
  );
};

type Props = {
  libraryItemId: string | undefined;
  bookPaletteKey?: string;
  sourceTab: BookDetailRouteSource;
  totalAudioBytes: number | null;
};

export const OpenFolioActions = (props: Props) => {
  const colors = useThemeColors();
  const downloadedColor = useEbookAccentColor();
  const dangerColor = useDangerColor();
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
  } = useBookActions(props);
  const disabled = !props.libraryItemId;

  return (
    <View style={{ flexDirection: "row", marginTop: 6 }}>
      <Action
        label={downloadTile.label}
        detail={downloadTile.sublabel}
        detailColor={downloadTile.tone === "failed" ? dangerColor : undefined}
        icon={isFullyDownloaded ? "checkmark" : "arrow.down"}
        color={isFullyDownloaded ? downloadedColor : colors.accent}
        percent={isDownloading ? progressPercent : undefined}
        disabled={disabled}
        onPress={openDownloads}
      />
      <Action
        label="Bookmarks"
        detail={formatBookmarkCountSublabel(bookmarkCount)}
        icon={bookmarkCount > 0 ? "bookmark.fill" : "bookmark"}
        color={colors.accent}
        disabled={disabled}
        onPress={openBookmarks}
      />
      <Action
        label="Shelves"
        detail={formatShelfCountSublabel(shelfMemberCount)}
        icon={shelfMemberCount > 0 ? "books.vertical.fill" : "books.vertical"}
        color={colors.accent}
        disabled={disabled}
        onPress={openBookshelves}
      />
    </View>
  );
};
