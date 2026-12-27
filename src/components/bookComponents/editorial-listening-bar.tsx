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
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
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
  chapterCount: number;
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
  chapterCount,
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

  const canUseServer = canUseAudiobookshelfServer({ isOnline, serverConnectionStatus });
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

  const primaryLabel = resolvePrimaryPlayLabel({ action, isInProgress, isFinished });
  const primaryTextColor = canToggle ? themeColors.accentForeground : "#f8fafc";
  const showProgressStrip = isInProgress || isFinished;
  const percentNumber = clampPercent(visualProgressPercent * 100);
  const elapsedLabel = `${formatBookDuration(progressSeconds)} listened`;
  const remainingLabel = `${formatBookDuration(remainingSeconds)} left`;
  const progressToggleLabel = progressDisplay === "elapsed" ? elapsedLabel : remainingLabel;
  const durationLabel =
    resolvedDurationSeconds > 0 ? formatBookDuration(resolvedDurationSeconds) : null;

  return (
    <View style={{ marginTop: 20, gap: 12 }}>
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
            borderRadius: 16,
            borderCurve: "continuous",
            backgroundColor: canToggle ? themeColors.accent : themeColors.textMuted,
            paddingHorizontal: 16,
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
            numberOfLines={1}
            style={{
              fontSize: 16,
              fontWeight: "700",
              color: primaryTextColor,
              flexShrink: 1,
            }}
          >
            {primaryLabel}
          </Text>
          <View
            style={{
              borderRadius: 999,
              borderCurve: "continuous",
              paddingHorizontal: 8,
              paddingVertical: 3,
              overflow: "hidden",
            }}
          >
            <View
              pointerEvents="none"
              style={[
                StyleSheet.absoluteFill,
                { backgroundColor: primaryTextColor, opacity: 0.16 },
              ]}
            />
            <Text
              maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
              numberOfLines={1}
              style={{
                fontSize: 11,
                fontWeight: "600",
                color: primaryTextColor,
              }}
            >
              {playbackSourceLabel}
            </Text>
          </View>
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
            borderRadius: 16,
            borderCurve: "continuous",
            backgroundColor: themeColors.surface,
            borderWidth: 1,
            borderColor: themeColors.border,
            paddingHorizontal: 15,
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

      {/* Unified Progress Strip */}
      {showProgressStrip ? (
        <View style={{ gap: 7, paddingHorizontal: 2 }}>
          <View
            accessibilityRole="progressbar"
            accessibilityValue={{ min: 0, max: 100, now: percentNumber }}
            style={{
              height: 5,
              borderRadius: 999,
              borderCurve: "continuous",
              overflow: "hidden",
              backgroundColor: isDarkTheme
                ? "rgba(255, 255, 255, 0.14)"
                : "rgba(15, 23, 42, 0.12)",
            }}
          >
            <View
              style={{
                width: `${percentNumber}%`,
                height: "100%",
                borderRadius: 999,
                backgroundColor: isFinished ? ebookGreen : themeColors.accent,
              }}
            />
          </View>

          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
            }}
          >
            {isFinished ? (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                <SymbolView name="checkmark.circle.fill" size={13} tintColor={ebookGreen} />
                <Text
                  maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
                  style={{ fontSize: 12, fontWeight: "600", color: ebookGreen }}
                >
                  Finished
                </Text>
              </View>
            ) : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${progressToggleLabel}. Double tap to switch between elapsed and remaining time`}
                hitSlop={8}
                onPress={() =>
                  setProgressDisplayState({
                    libraryItemId,
                    defaultDisplay: defaultProgressTimeDisplay,
                    value: progressDisplay === "elapsed" ? "remaining" : "elapsed",
                  })
                }
                style={({ pressed }) => ({
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 5,
                  opacity: pressed ? 0.65 : 1,
                })}
              >
                <Text
                  maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
                  style={{
                    fontSize: 12,
                    fontWeight: "600",
                    color: themeColors.text,
                    fontVariant: ["tabular-nums"],
                  }}
                >
                  {progressToggleLabel}
                </Text>
                <SymbolView
                  name="arrow.left.arrow.right"
                  size={10}
                  tintColor={themeColors.textMuted}
                />
              </Pressable>
            )}

            <Text
              maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
              style={{
                fontSize: 12,
                fontWeight: "600",
                color: themeColors.textMuted,
                fontVariant: ["tabular-nums"],
              }}
            >
              {isFinished ? (durationLabel ?? "100%") : `${percentNumber}%`}
            </Text>
          </View>
        </View>
      ) : null}
    </View>
  );
};
