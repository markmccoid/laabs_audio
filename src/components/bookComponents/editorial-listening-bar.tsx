import type { BookProgressTimeDisplay } from "@/store/settings-store";
import { COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER } from "@/theme/text-scaling";
import { useEbookAccentColor, useIsDarkTheme, useThemeColors } from "@/theme/use-app-theme";
import { router } from "expo-router";
import { SymbolView } from "expo-symbols";
import type { Chapter } from "@/types/absTypes";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import {
  formatBookDuration,
  formatProgressPercent,
  resolvePrimaryPlayLabel,
  type PlaybackSourceBadge,
} from "./book-detail-formatters";
import { useBookPlayToggle } from "./use-book-play-toggle";

type Props = {
  libraryItemId: string | undefined;
  bookPaletteKey?: string;
  openPlayerOnPlaybackStart: boolean;
  playbackSourceLabel: PlaybackSourceBadge;
  chapters: Chapter[];
  progressSeconds: number;
  remainingSeconds: number;
  visualProgressPercent: number;
  isInProgress: boolean;
  isFinished: boolean;
  defaultProgressTimeDisplay: BookProgressTimeDisplay;
};

export const EditorialListeningBar = ({
  libraryItemId,
  bookPaletteKey,
  openPlayerOnPlaybackStart,
  playbackSourceLabel,
  chapters,
  progressSeconds,
  remainingSeconds,
  visualProgressPercent,
  isInProgress,
  isFinished,
  defaultProgressTimeDisplay,
}: Props) => {
  const themeColors = useThemeColors();
  const isDarkTheme = useIsDarkTheme();
  const ebookGreen = useEbookAccentColor();
  const { action, canToggle, handleTogglePlay } = useBookPlayToggle({
    libraryItemId,
    openPlayerOnPlaybackStart,
  });

  const [progressDisplayState, setProgressDisplayState] = useState<{
    libraryItemId: string | undefined;
    defaultDisplay: BookProgressTimeDisplay;
    value: BookProgressTimeDisplay;
  }>({
    libraryItemId,
    defaultDisplay: defaultProgressTimeDisplay,
    value: defaultProgressTimeDisplay,
  });

  const progressDisplay =
    progressDisplayState.libraryItemId === libraryItemId &&
    progressDisplayState.defaultDisplay === defaultProgressTimeDisplay
      ? progressDisplayState.value
      : defaultProgressTimeDisplay;

  const handleOpenChapters = () => {
    if (!libraryItemId) return;
    router.push({
      pathname: "/chapter-viewer",
      params: { libraryItemId, bookPaletteKey },
    });
  };

  const primaryLabel = resolvePrimaryPlayLabel({
    action,
    isInProgress,
    isFinished,
  });
  const primaryTextColor = canToggle ? themeColors.accentForeground : "#f8fafc";
  const chapterCount = chapters.length;
  const currentChapter = isInProgress
    ? chapters.find((c) => c.start <= progressSeconds && progressSeconds < c.end)
    : null;
  const percentLabel = formatProgressPercent({
    fraction: visualProgressPercent,
    progressSeconds,
    remainingSeconds,
  });
  const chapterLabel =
    currentChapter?.title?.trim() ||
    (chapterCount ? chapterCount + (chapterCount === 1 ? " chapter" : " chapters") : "Chapters");
  const elapsed = progressDisplay === "elapsed";
  const seconds = elapsed ? progressSeconds : remainingSeconds;
  const timeLabel = seconds > 0 && seconds < 60 ? "<1m" : formatBookDuration(seconds);
  const modeLabel = elapsed ? "listened" : "left";

  const timeColor = elapsed
    ? isDarkTheme
      ? "#92D5FF"
      : "#11517E"
    : isDarkTheme
      ? "#D9BCFF"
      : "#633794";
  return (
    <View style={{ marginTop: 8 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={"Open chapter list, " + chapterLabel}
        onPress={handleOpenChapters}
        disabled={!libraryItemId}
        style={({ pressed }) => ({
          minHeight: 44,
          flexDirection: "row",
          alignItems: "center",
          gap: 6,
          opacity: pressed ? 0.6 : 1,
        })}
      >
        <SymbolView name="list.bullet" size={16} weight="semibold" tintColor={themeColors.accent} />
        <Text
          numberOfLines={2}
          style={{ flex: 1, color: themeColors.text, fontSize: 14, fontWeight: "600" }}
        >
          {chapterLabel}
        </Text>
        <SymbolView
          name="chevron.right"
          size={11}
          weight="semibold"
          tintColor={themeColors.accent}
        />
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${primaryLabel}, ${playbackSourceLabel}, ${isFinished ? "100%" : percentLabel} complete`}
        onPress={() => {
          void handleTogglePlay();
        }}
        disabled={!canToggle}
        style={({ pressed }) => ({
          height: 54,
          overflow: "hidden",
          borderRadius: 30,
          borderCurve: "continuous",
          backgroundColor: canToggle ? themeColors.accent : themeColors.textMuted,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: 9,
          opacity: !canToggle ? 0.55 : pressed ? 0.86 : 1,
        })}
      >
        <View
          pointerEvents="none"
          style={{
            position: "absolute",
            left: 0,
            top: 0,
            bottom: 0,
            width: `${visualProgressPercent * 100}%`,
            backgroundColor: "rgba(0,0,0,0.30)",
          }}
        />
        <SymbolView
          name={action === "pause" ? "pause.fill" : "play.fill"}
          size={18}
          tintColor={primaryTextColor}
        />
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
          style={{
            textAlign: "center",
            fontSize: 16,
            fontWeight: "700",
            color: primaryTextColor,
            flexShrink: 1,
          }}
        >
          {primaryLabel}
        </Text>
      </Pressable>
      {isFinished ? (
        <Text
          style={{
            textAlign: "center",
            color: ebookGreen,
            fontWeight: "600",
            fontSize: 13,
            marginTop: 10,
          }}
        >
          Finished · 100%
        </Text>
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={percentLabel + " complete, " + timeLabel + " " + modeLabel}
          accessibilityHint={elapsed ? "Show time remaining" : "Show time listened"}
          onPress={() =>
            setProgressDisplayState({
              libraryItemId,
              defaultDisplay: defaultProgressTimeDisplay,
              value: elapsed ? "remaining" : "elapsed",
            })
          }
          style={({ pressed }) => ({
            alignSelf: "center",
            minHeight: 44,
            paddingHorizontal: 16,
            flexDirection: "row",
            alignItems: "center",
            gap: 7,
            opacity: pressed ? 0.6 : 1,
          })}
        >
          <Text
            style={{
              fontVariant: ["tabular-nums"],
              fontSize: 14,
              fontWeight: "600",
              color: timeColor,
            }}
          >
            {percentLabel + "  ·  " + timeLabel + " " + modeLabel}
          </Text>
          <SymbolView
            name="arrow.left.arrow.right"
            size={13}
            weight="semibold"
            tintColor={timeColor}
          />
        </Pressable>
      )}
    </View>
  );
};
