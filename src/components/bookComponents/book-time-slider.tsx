import { normalizeUserProgressByLibraryItemId } from "@/api/me-api";
import { useGetUserServerState } from "@/hooks/abs-data-hooks";
import type { PlayerColors } from "@/components/main-player/main-player-colors";
import Scrubber from "@/components/sliders/scrubber";
import { playerService, usePlaybackStore } from "@/player";
import { useDisplayedListeningPositionRecord } from "@/progress/displayed-listening-position";
import { useSettingsStore } from "@/store/settings-store";
import { useIsDarkTheme, useThemeColors } from "@/theme/use-app-theme";
import type { Chapter } from "@/types/absTypes";
import { formatSeconds } from "@/utils/formatUtils";
import { router } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import Animated, {
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";

type Props = {
  libraryItemId?: string;
  fallbackDurationMs?: number;
  chapters?: Chapter[];
  playerColors: PlayerColors;
};

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max);
const secondsToMs = (value: number) => Math.max(0, Math.round(value * 1000));

type ChapterWindow = {
  id?: number;
  title?: string;
  startMs: number;
  endMs: number;
};

const findChapterForPosition = (
  chapterWindows: ChapterWindow[],
  positionMs: number,
) => {
  if (!chapterWindows.length) return null;
  const found = chapterWindows.find(
    (chapter) => positionMs >= chapter.startMs && positionMs < chapter.endMs,
  );
  if (found) return found;
  if (positionMs < chapterWindows[0].startMs) return chapterWindows[0];
  return chapterWindows[chapterWindows.length - 1];
};

const BookTimeSlider = ({
  libraryItemId,
  fallbackDurationMs = 0,
  chapters = [],
  playerColors,
}: Props) => {
  const { data: userServerState } = useGetUserServerState();
  const themeColors = useThemeColors();
  const isDarkTheme = useIsDarkTheme();
  const currentLibraryItemId = usePlaybackStore((state) => state.libraryItemId);
  const durationMs = usePlaybackStore((state) => state.durationMs);
  const queueLength = usePlaybackStore((state) => state.queue.length);
  const chapterIndex = usePlaybackStore((state) => state.chapterIndex);
  const displayedListeningPosition = useDisplayedListeningPositionRecord(
    libraryItemId,
    "player",
  );

  const localProgressMs = useMemo(() => {
    if (!libraryItemId) return 0;
    const progressByBookId = normalizeUserProgressByLibraryItemId(
      userServerState as
        | (typeof userServerState & {
            progressByBookId?: Record<
              string,
              {
                libraryItemId?: string;
                mediaItemId?: string;
                currentTime: number;
                lastUpdate?: number;
              }
            >;
          })
        | undefined,
    );
    const currentTimeSeconds =
      progressByBookId[libraryItemId]?.currentTime ?? 0;
    return secondsToMs(currentTimeSeconds);
  }, [libraryItemId, userServerState]);
  const [isSliding, setIsSliding] = useState(false);
  const [draftChapterPositionMs, setDraftChapterPositionMs] = useState(0);
  const [scrubStartMs, setScrubStartMs] = useState(0);
  const scrubActiveProgress = useSharedValue(0);
  const seekBackwardSeconds = useSettingsStore(
    (state) => state.seekBackwardSeconds,
  );
  const seekForwardSeconds = useSettingsStore(
    (state) => state.seekForwardSeconds,
  );

  const fallbackChapterWindows = useMemo<ChapterWindow[]>(
    () =>
      [...chapters]
        .map((chapter) => ({
          id: chapter.id,
          title: chapter.title,
          startMs: secondsToMs(chapter.start),
          endMs: secondsToMs(chapter.end),
        }))
        .sort((a, b) => a.startMs - b.startMs),
    [chapters],
  );

  const isViewedBookActive =
    Boolean(libraryItemId) && currentLibraryItemId === libraryItemId;
  const isViewedBookLoaded = isViewedBookActive && queueLength > 0;
  const resolvedBookDurationMs = isViewedBookActive
    ? Math.max(
        durationMs,
        fallbackDurationMs,
        displayedListeningPosition?.durationMs ?? 0,
        0,
      )
    : Math.max(
        fallbackDurationMs,
        displayedListeningPosition?.durationMs ?? 0,
        0,
      );
  const sourceBookPositionMs =
    displayedListeningPosition?.positionMs ?? localProgressMs;
  const resolvedBookPositionMs =
    resolvedBookDurationMs > 0
      ? clamp(sourceBookPositionMs, 0, resolvedBookDurationMs)
      : Math.max(sourceBookPositionMs, 0);

  const displayedBookPositionMs = resolvedBookPositionMs;

  const activeChapterWindow = useMemo(() => {
    if (isViewedBookActive && isViewedBookLoaded && chapterIndex.length) {
      const byPosition = findChapterForPosition(
        chapterIndex,
        displayedBookPositionMs,
      );
      if (byPosition) return byPosition;
    }
    return findChapterForPosition(
      fallbackChapterWindows,
      displayedBookPositionMs,
    );
  }, [
    isViewedBookActive,
    isViewedBookLoaded,
    chapterIndex,
    fallbackChapterWindows,
    displayedBookPositionMs,
  ]);

  const chapterWindows: ChapterWindow[] =
    isViewedBookLoaded && chapterIndex.length
      ? chapterIndex
      : fallbackChapterWindows;
  const activeChapterNumber =
    chapterWindows.findIndex(
      (chapter) => chapter.startMs === activeChapterWindow?.startMs,
    ) + 1;

  const chapterStartMs = activeChapterWindow?.startMs ?? 0;
  const rawChapterEndMs = activeChapterWindow?.endMs ?? resolvedBookDurationMs;
  const chapterEndMs = Math.max(chapterStartMs, rawChapterEndMs);
  const activeChapterTitle = activeChapterWindow?.title?.trim() || "Chapter";
  const chapterDurationMs = Math.max(0, chapterEndMs - chapterStartMs);
  const resolvedChapterPositionMs =
    chapterDurationMs > 0
      ? clamp(displayedBookPositionMs - chapterStartMs, 0, chapterDurationMs)
      : Math.max(0, displayedBookPositionMs - chapterStartMs);

  const sliderValue = isSliding
    ? draftChapterPositionMs
    : resolvedChapterPositionMs;
  const canSeek = isViewedBookLoaded && resolvedBookDurationMs > 0;
  const chapterDisplayHours = chapterDurationMs >= 60 * 60 * 1000;
  const bookDisplayHours = resolvedBookDurationMs >= 60 * 60 * 1000;

  const chapterElapsedLabel = useMemo(
    () =>
      formatSeconds(
        Math.floor(sliderValue / 1000),
        "compact",
        chapterDisplayHours,
        true,
      ) ?? "00:00",
    [sliderValue, chapterDisplayHours],
  );
  const chapterEndLabel = useMemo(
    () =>
      formatSeconds(
        Math.floor(chapterDurationMs / 1000),
        "compact",
        chapterDisplayHours,
        true,
      ) ?? "00:00",
    [chapterDurationMs, chapterDisplayHours],
  );
  const scrubDeltaLabel = useMemo(() => {
    const deltaSeconds = Math.round((sliderValue - scrubStartMs) / 1000);
    const formatted =
      formatSeconds(
        Math.abs(deltaSeconds),
        "compact",
        chapterDisplayHours,
        true,
      ) ?? "00:00";
    return `${deltaSeconds < 0 ? "−" : "+"}${formatted}`;
  }, [sliderValue, scrubStartMs, chapterDisplayHours]);
  const bookPositionLabel = useMemo(
    () =>
      formatSeconds(
        Math.floor(displayedBookPositionMs / 1000),
        "compact",
        bookDisplayHours,
        true,
      ) ?? "00:00",
    [displayedBookPositionMs, bookDisplayHours],
  );
  const bookDurationLabel = useMemo(
    () =>
      formatSeconds(
        Math.floor(resolvedBookDurationMs / 1000),
        "compact",
        bookDisplayHours,
        true,
      ) ?? "00:00",
    [resolvedBookDurationMs, bookDisplayHours],
  );
  const commitChapterPosition = (chapterPositionMs: number) => {
    if (!canSeek) return;
    const nextBookPositionMs = chapterStartMs + chapterPositionMs;
    const boundedBookPositionMs =
      resolvedBookDurationMs > 0
        ? clamp(nextBookPositionMs, 0, resolvedBookDurationMs)
        : Math.max(0, nextBookPositionMs);
    void playerService.seekTo(boundedBookPositionMs);
  };

  const scrubLabelStyle = useAnimatedStyle(() => ({
    color: interpolateColor(
      scrubActiveProgress.value,
      [0, 1],
      [playerColors.textMuted, playerColors.text],
    ),
    transform: [{ scale: 1 + 0.12 * scrubActiveProgress.value }],
  }));

  const handleOpenChapterViewer = () => {
    if (!libraryItemId) return;
    router.push({
      pathname: "/chapter-viewer",
      params: { libraryItemId },
    });
  };

  return (
    <View
      style={{
        width: "100%",
        // Keep the scrub bubble above the controls below when it follows the finger down.
        zIndex: 10,
      }}
    >
      <Scrubber
        value={sliderValue}
        maximumValue={chapterDurationMs > 0 ? chapterDurationMs : 1}
        disabled={!canSeek}
        step={1000}
        activeColor={themeColors.accent}
        // The dark theme's border color is as dark as the player background.
        inactiveColor={isDarkTheme ? playerColors.controlStrong : themeColors.border}
        disabledColor={themeColors.textMuted}
        activeProgress={scrubActiveProgress}
        bubbleLabel={chapterElapsedLabel}
        bubbleBackgroundColor={themeColors.surface}
        bubbleTextColor={themeColors.text}
        bubbleBorderColor={themeColors.border}
        accessibilityLabel={`${activeChapterTitle} position`}
        accessibilityValueText={`${chapterElapsedLabel} of ${chapterEndLabel}`}
        accessibilityStepBackward={seekBackwardSeconds * 1000}
        accessibilityStepForward={seekForwardSeconds * 1000}
        onScrubStart={(value) => {
          setScrubStartMs(value);
          setDraftChapterPositionMs(value);
          setIsSliding(true);
        }}
        onScrubChange={(value) => setDraftChapterPositionMs(value)}
        onScrubCommit={(value) => {
          setDraftChapterPositionMs(value);
          setIsSliding(false);
          commitChapterPosition(value);
        }}
        onScrubCancel={() => setIsSliding(false)}
      />
      <View
        style={{
          flexDirection: "row",
          justifyContent: "space-between",
          alignItems: "center",
        }}
      >
        <Animated.Text
          selectable
          style={[
            {
              fontSize: 12,
              fontVariant: ["tabular-nums"],
              transformOrigin: "left center",
            },
            scrubLabelStyle,
          ]}
        >
          {chapterElapsedLabel}
        </Animated.Text>
        {isSliding ? (
          <View
            style={{ alignItems: "center" }}
            accessibilityLiveRegion="polite"
          >
            <Text
              style={{
                fontSize: 12,
                lineHeight: 16,
                color: playerColors.text,
                fontWeight: "700",
                fontVariant: ["tabular-nums"],
              }}
            >
              {chapterElapsedLabel} ({scrubDeltaLabel})
            </Text>
          </View>
        ) : (
          <Text
            selectable
            style={{
              fontSize: 12,
              lineHeight: 16,
              color: playerColors.text,
              fontWeight: "600",
              fontVariant: ["tabular-nums"],
            }}
          >
            {bookPositionLabel} of {bookDurationLabel}
          </Text>
        )}
        <Animated.Text
          selectable
          style={[
            {
              fontSize: 12,
              fontVariant: ["tabular-nums"],
              transformOrigin: "right center",
            },
            scrubLabelStyle,
          ]}
        >
          {chapterEndLabel}
        </Animated.Text>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Open chapter list"
        onPress={handleOpenChapterViewer}
        disabled={!libraryItemId}
        className="flex-row gap-2 items-center"
        style={({ pressed }) => ({
          borderRadius: 10,
          borderCurve: "continuous",
          minHeight: 40,
          opacity: !libraryItemId ? 0.5 : pressed ? 0.7 : 1,
        })}
      >
        <SymbolView name="list.bullet" tintColor={playerColors.text} size={24} />
        <Text
          numberOfLines={1}
          ellipsizeMode="tail"
          selectable
          className="flex-1"
          style={{ fontSize: 15, color: playerColors.text, fontWeight: "600" }}
        >
          {activeChapterTitle}
        </Text>
        {activeChapterNumber > 0 ? (
          <Text
            style={{
              fontSize: 13,
              color: playerColors.textMuted,
              fontVariant: ["tabular-nums"],
            }}
          >
            {activeChapterNumber} of {chapterWindows.length}
          </Text>
        ) : null}
      </Pressable>
    </View>
  );
};

export default BookTimeSlider;
