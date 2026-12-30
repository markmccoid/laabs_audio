import type { BookProgressTimeDisplay } from "@/store/settings-store";
import { COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER } from "@/theme/text-scaling";
import { useEbookAccentColor, useThemeColors } from "@/theme/use-app-theme";
import type { Chapter } from "@/types/absTypes";
import { router } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import {
  formatBookDuration,
  formatProgressPercent,
  resolvePrimaryPlayLabel,
  type PlaybackSourceBadge,
} from "../book-detail-formatters";
import { useBookPlayToggle } from "../use-book-play-toggle";
import { resolveChapterPosition } from "./chapter-position";
import { Eyebrow, Rule } from "./open-folio-section";
import { SERIF_BOLD } from "./open-folio-type";

const formatShortTime = (seconds: number) =>
  seconds > 0 && seconds < 60 ? "<1m" : formatBookDuration(seconds);

type ChapterLineProps = {
  libraryItemId: string | undefined;
  bookPaletteKey?: string;
  chapters: Chapter[];
  progressSeconds: number;
  isInProgress: boolean;
};

/** Where the listener is, set between two rules. The whole block opens the chapter list. */
const ChapterLine = ({
  libraryItemId,
  bookPaletteKey,
  chapters,
  progressSeconds,
  isInProgress,
}: ChapterLineProps) => {
  const colors = useThemeColors();
  const { eyebrow, title, current } = resolveChapterPosition({
    chapters,
    progressSeconds,
    isInProgress,
  });
  const timeLeft = current ? formatShortTime(current.remainingSeconds) + " left in chapter" : null;

  return (
    <View>
      <Rule />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[eyebrow, title, timeLeft].filter(Boolean).join(", ")}
        accessibilityHint="Opens the chapter list"
        disabled={!libraryItemId}
        onPress={() =>
          router.push({ pathname: "/chapter-viewer", params: { libraryItemId, bookPaletteKey } })
        }
        style={({ pressed }) => ({ paddingVertical: 14, gap: 12, opacity: pressed ? 0.6 : 1 })}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
          <View style={{ flex: 1, gap: 4 }}>
            <Eyebrow>{eyebrow}</Eyebrow>
            <Text
              numberOfLines={2}
              style={{
                fontFamily: SERIF_BOLD,
                fontSize: 19,
                lineHeight: 24,
                letterSpacing: -0.3,
                color: colors.text,
              }}
            >
              {title}
            </Text>
          </View>
          <SymbolView name="list.bullet" size={20} weight="semibold" tintColor={colors.accent} />
        </View>
        {current ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <View style={{ flex: 1, height: 3, borderRadius: 2, overflow: "hidden" }}>
              <View
                style={[
                  StyleSheet.absoluteFill,
                  { backgroundColor: colors.textMuted, opacity: 0.35 },
                ]}
              />
              <View
                style={{
                  height: "100%",
                  width: `${current.fraction * 100}%`,
                  minWidth: 4,
                  borderRadius: 2,
                  backgroundColor: colors.accent,
                }}
              />
            </View>
            <Text style={{ fontSize: 13, fontVariant: ["tabular-nums"], color: colors.textMuted }}>
              {timeLeft}
            </Text>
          </View>
        ) : null}
      </Pressable>
      <Rule />
    </View>
  );
};

type Props = ChapterLineProps & {
  openPlayerOnPlaybackStart: boolean;
  playbackSourceLabel: PlaybackSourceBadge;
  remainingSeconds: number;
  visualProgressPercent: number;
  isFinished: boolean;
  defaultProgressTimeDisplay: BookProgressTimeDisplay;
};

export const OpenFolioListening = ({
  openPlayerOnPlaybackStart,
  playbackSourceLabel,
  remainingSeconds,
  visualProgressPercent,
  isFinished,
  defaultProgressTimeDisplay,
  ...chapterLine
}: Props) => {
  const { libraryItemId, progressSeconds, isInProgress } = chapterLine;
  const colors = useThemeColors();
  const finishedColor = useEbookAccentColor();
  const { action, canToggle, handleTogglePlay } = useBookPlayToggle({
    libraryItemId,
    openPlayerOnPlaybackStart,
  });
  const [pickedDisplay, setPickedDisplay] = useState<BookProgressTimeDisplay | null>(null);
  const elapsed = (pickedDisplay ?? defaultProgressTimeDisplay) === "elapsed";

  const playLabel = resolvePrimaryPlayLabel({ action, isInProgress, isFinished });
  const playColor = canToggle ? colors.accentForeground : "#f8fafc";
  const percentLabel = formatProgressPercent({
    fraction: visualProgressPercent,
    progressSeconds,
    remainingSeconds,
  });
  const timeLabel =
    formatShortTime(elapsed ? progressSeconds : remainingSeconds) +
    (elapsed ? " listened" : " left");

  return (
    <View style={{ marginTop: 18 }}>
      <ChapterLine {...chapterLine} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${playLabel}, ${playbackSourceLabel}, ${isFinished ? "100%" : percentLabel} complete`}
        onPress={() => {
          void handleTogglePlay();
        }}
        disabled={!canToggle}
        style={({ pressed }) => ({
          marginTop: 18,
          height: 54,
          overflow: "hidden",
          borderRadius: 27,
          borderCurve: "continuous",
          backgroundColor: canToggle ? colors.accent : colors.textMuted,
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
          tintColor={playColor}
        />
        <Text
          numberOfLines={1}
          maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
          style={{ flexShrink: 1, fontSize: 16, fontWeight: "700", color: playColor }}
        >
          {playLabel}
        </Text>
      </Pressable>
      {isFinished ? (
        <Text
          style={{
            marginTop: 12,
            textAlign: "center",
            fontSize: 14,
            fontWeight: "600",
            color: finishedColor,
          }}
        >
          Finished
        </Text>
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${percentLabel} complete, ${timeLabel}`}
          accessibilityHint={elapsed ? "Show time remaining" : "Show time listened"}
          onPress={() => setPickedDisplay(elapsed ? "remaining" : "elapsed")}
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
              color: colors.text,
            }}
          >
            {`${percentLabel}  ·  ${timeLabel}`}
          </Text>
          <SymbolView
            name="arrow.left.arrow.right"
            size={12}
            weight="semibold"
            tintColor={colors.textMuted}
          />
        </Pressable>
      )}
    </View>
  );
};
