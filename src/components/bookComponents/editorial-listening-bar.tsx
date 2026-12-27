import { useAuthStore } from "@/auth/auth-store";
import { canUseAudiobookshelfServer } from "@/auth/server-connection";
import { isImportedAudiobookId } from "@/imported/imported-audiobook-identity";
import { playbackStore, usePlaybackStore } from "@/player";
import { watchBookPlaybackStart } from "@/player/book-playback-start-watcher";
import {
  isPlaybackControlTarget,
  resolvePlaybackControls,
} from "@/player/playback-controls-policy";
import { requestPlaybackToggleForIdentity } from "@/player/request-playback-toggle";
import { showPlaybackError } from "@/player/show-playback-error";
import { usePlaybackControls } from "@/player/use-playback-controls";
import { selectHasPlayableBookDownload, useDeviceBooksStore } from "@/store/device-books-store";
import { useImportedBooksStore } from "@/store/imported-books-store";
import type { BookProgressTimeDisplay } from "@/store/settings-store";
import { COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER } from "@/theme/text-scaling";
import { useEbookAccentColor, useIsDarkTheme, useThemeColors } from "@/theme/use-app-theme";
import { router } from "expo-router";
import { SymbolView } from "expo-symbols";
import type { Chapter } from "@/types/absTypes";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import {
  clampPercent,
  formatBookDuration,
  resolvePrimaryPlayLabel,
  type PlaybackSourceBadge,
} from "./book-detail-formatters";

type Props = {
  libraryItemId: string | undefined;
  openPlayerOnPlaybackStart: boolean;
  playbackSourceLabel: PlaybackSourceBadge;
  chapters: Chapter[];
  progressSeconds: number;
  remainingSeconds: number;
  resolvedDurationSeconds: number;
  visualProgressPercent: number;
  isInProgress: boolean;
  isFinished: boolean;
  defaultProgressTimeDisplay: BookProgressTimeDisplay;
};

export const EditorialListeningBar = ({
  libraryItemId,
  openPlayerOnPlaybackStart,
  playbackSourceLabel,
  chapters,
  progressSeconds,
  remainingSeconds,
  resolvedDurationSeconds,
  visualProgressPercent,
  isInProgress,
  isFinished,
  defaultProgressTimeDisplay,
}: Props) => {
  const themeColors = useThemeColors();
  const isDarkTheme = useIsDarkTheme();
  const ebookGreen = useEbookAccentColor();
  const isOnline = useAuthStore((state) => state.isOnline);
  const serverConnectionStatus = useAuthStore((state) => state.serverConnectionStatus);
  const playbackError = usePlaybackStore((state) => state.error);
  const currentLibraryItemId = usePlaybackStore((state) => state.libraryItemId);
  const currentEpisodeId = usePlaybackStore((state) => state.episodeId);
  const isDownloaded = useDeviceBooksStore((state) => {
    if (!libraryItemId) return false;
    return selectHasPlayableBookDownload(state, libraryItemId);
  });
  const isImportedPlayable = useImportedBooksStore((state) =>
    isImportedAudiobookId(libraryItemId)
      ? Boolean(state.importedBooksById[libraryItemId]?.audioPresent)
      : false,
  );

  const canUseServer = canUseAudiobookshelfServer({
    isOnline,
    serverConnectionStatus,
  });
  const isBookActive =
    Boolean(libraryItemId) && currentLibraryItemId === libraryItemId && !currentEpisodeId;
  const canStart = isImportedAudiobookId(libraryItemId)
    ? isImportedPlayable
    : canUseServer || isDownloaded || Boolean(isBookActive && playbackError);
  const { canToggle, action } = usePlaybackControls({ libraryItemId }, canStart);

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

  const handleTogglePlay = async () => {
    if (!libraryItemId) return;
    const state = playbackStore.getState();
    const isTarget = isPlaybackControlTarget(state, { libraryItemId });
    const tappedAction = resolvePlaybackControls({
      hasIdentity: true,
      isTarget,
      requestedPlaybackState: state.requestedPlaybackState,
      isPlaying: isTarget && state.playbackState === "playing",
    }).action;
    const stopWatchingStart =
      openPlayerOnPlaybackStart && tappedAction === "play"
        ? watchBookPlaybackStart(libraryItemId, () => router.push("/main-player"))
        : null;
    try {
      await requestPlaybackToggleForIdentity({ libraryItemId }, canStart);
    } catch (error) {
      showPlaybackError(error);
    } finally {
      stopWatchingStart?.();
    }
  };

  const handleOpenChapters = () => {
    if (!libraryItemId) return;
    router.push({
      pathname: "/chapter-viewer",
      params: { libraryItemId },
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
  const percentNumber = clampPercent(visualProgressPercent * 100);
  const percentLabel =
    percentNumber === 0 && progressSeconds > 0
      ? "<1%"
      : percentNumber === 100 && remainingSeconds > 0
        ? ">99%"
        : percentNumber + "%";
  const elapsedLabel = `${progressSeconds < 60 ? "<1m" : formatBookDuration(progressSeconds)} listened`;
  const remainingLabel = `${remainingSeconds > 0 && remainingSeconds < 60 ? "<1m" : formatBookDuration(remainingSeconds)} left`;
  const progressToggleLabel = progressDisplay === "elapsed" ? elapsedLabel : remainingLabel;
  const caption = isFinished ? "Finished" : currentChapter?.title?.trim() || "Listening progress";
  const progressColor = isFinished ? ebookGreen : themeColors.accent;

  return (
    <View style={{ marginTop: 18, gap: 10 }}>
      {(isInProgress || isFinished) && (
        <Pressable
          disabled={isFinished}
          accessibilityRole={isFinished ? "text" : "button"}
          accessibilityHint={isFinished ? undefined : "Switch between elapsed and remaining time"}
          onPress={() =>
            setProgressDisplayState({
              libraryItemId,
              defaultDisplay: defaultProgressTimeDisplay,
              value: progressDisplay === "elapsed" ? "remaining" : "elapsed",
            })
          }
          style={({ pressed }) => ({
            gap: 8,
            minHeight: 44,
            justifyContent: "center",
            opacity: pressed ? 0.65 : 1,
          })}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text
              numberOfLines={1}
              style={{
                flex: 1,
                color: themeColors.text,
                fontWeight: "600",
                fontSize: 13,
              }}
            >
              {caption}
            </Text>
            <Text
              style={{
                fontSize: 12,
                fontVariant: ["tabular-nums"],
                color: themeColors.textMuted,
              }}
            >
              {isFinished ? "100%" : percentLabel + "  ·  " + progressToggleLabel}
            </Text>
            {!isFinished && (
              <SymbolView
                name="arrow.left.arrow.right"
                size={11}
                tintColor={themeColors.textMuted}
              />
            )}
          </View>
          <View
            style={{
              height: 6,
              borderRadius: 3,
              overflow: "hidden",
              backgroundColor: isDarkTheme ? "#ffffff40" : "#00000030",
            }}
          >
            <View
              style={{
                width: `${visualProgressPercent * 100}%`,
                height: 6,
                backgroundColor: progressColor,
              }}
            />
            {resolvedDurationSeconds > 0 &&
              chapterCount <= 48 &&
              chapters.map((chapter, i) =>
                chapter.start > 0 && chapter.start < resolvedDurationSeconds ? (
                  <View
                    key={i}
                    style={{
                      position: "absolute",
                      left: `${(chapter.start / resolvedDurationSeconds) * 100}%`,
                      width: 2,
                      height: 6,
                      backgroundColor: themeColors.bg,
                    }}
                  />
                ) : null,
              )}
          </View>
        </Pressable>
      )}
      {/* Primary Play + Chapters Row */}
      <View style={{ flexDirection: "row", alignItems: "stretch", gap: 10 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${primaryLabel}, ${playbackSourceLabel}`}
          onPress={() => {
            void handleTogglePlay();
          }}
          disabled={!canToggle}
          style={({ pressed }) => ({
            flex: 1,
            minHeight: 52,
            borderRadius: 30,
            borderCurve: "continuous",
            backgroundColor: canToggle ? themeColors.accent : themeColors.textMuted,
            paddingHorizontal: 9,
            paddingVertical: 10,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            gap: 9,
            opacity: !canToggle ? 0.55 : pressed ? 0.86 : 1,
            transform: [{ scale: pressed && canToggle ? 0.99 : 1 }],
            boxShadow: canToggle
              ? isDarkTheme
                ? "0 10px 24px rgba(0, 0, 0, 0.35)"
                : "0 10px 22px rgba(15, 23, 42, 0.16)"
              : undefined,
          })}
        >
          <SymbolView
            name={action === "pause" ? "pause.fill" : "play.fill"}
            size={18}
            tintColor={primaryTextColor}
          />
          <Text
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

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            chapterCount > 0 ? `Open chapters, ${chapterCount} chapters` : "Open chapters"
          }
          onPress={handleOpenChapters}
          disabled={!libraryItemId}
          style={({ pressed }) => ({
            minHeight: 52,
            borderRadius: 30,
            borderCurve: "continuous",
            backgroundColor: themeColors.surface,
            borderWidth: 1,
            borderColor: themeColors.border,
            paddingHorizontal: 12,
            paddingVertical: 8,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            gap: 8,
            opacity: !libraryItemId ? 0.45 : pressed ? 0.82 : 1,
          })}
        >
          <SymbolView name="list.bullet" size={17} weight="semibold" tintColor={themeColors.text} />
          <View style={{ alignItems: "flex-start" }}>
            <Text
              maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
              numberOfLines={1}
              style={{
                fontSize: 14,
                fontWeight: "600",
                color: themeColors.text,
              }}
            >
              Chapters
            </Text>
            {chapterCount > 0 ? (
              <Text
                maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
                numberOfLines={1}
                style={{
                  fontSize: 11,
                  fontWeight: "500",
                  color: themeColors.textMuted,
                  fontVariant: ["tabular-nums"],
                }}
              >
                {chapterCount}
              </Text>
            ) : null}
          </View>
        </Pressable>
      </View>
    </View>
  );
};
