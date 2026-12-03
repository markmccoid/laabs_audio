import type { LibraryItemSummary } from "@/api/library-items-api";
import type { UserBookProgress } from "@/api/me-api";
import { CoverImage } from "@/components/images/cover-image";
import { usePlaybackStore } from "@/player";
import {
  resolveStoredDownloadCoverUri,
  selectHasPlayableBookDownload,
  selectIsBookFullyDownloaded,
  useDeviceBooksStore,
} from "@/store/device-books-store";
import {
  getHomePreviewCoverSize,
  useSettingsStore,
  type BookProgressTimeDisplay,
} from "@/store/settings-store";
import { deriveProgressFillColor } from "@/theme/accent-color";
import { COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER } from "@/theme/text-scaling";
import { useThemeColors } from "@/theme/use-app-theme";
import { prefetchCoverPalette } from "@/cover-palette/cover-palette-store";
import { SymbolView } from "expo-symbols";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useUniwind } from "uniwind";
import { ShelfBookCoverLink } from "./shelf-book-cover-link";

const STACKED_BADGE_TOP_OFFSET = 34;

// The progress pill doubles as the progress bar: a fill grows behind the label,
// so both the fill and the empty track must keep the theme text color readable.
// "Time listened" fills from the left with a muted accent; "time left" fills
// from the RIGHT with amber, sized to the remaining fraction.
const PROGRESS_PILL_COLORS = {
  dark: { track: "#212D26", remainingFill: "#8A6524" },
  light: { track: "#E9E3D4", remainingFill: "#E4D3A9" },
} as const;

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

const formatDurationBadge = (durationSeconds?: number | null) => {
  const seconds = Math.max(0, Math.floor(durationSeconds ?? 0));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);

  if (hours > 0) {
    return `${hours}h ${minutes.toString().padStart(2, "0")}m`;
  }

  return `${minutes}m`;
};

type LoadedBookState = "playing" | "paused" | null;

// Marks the book loaded in the player (this used to be the pill's icon). Sits bottom-right, the
// one corner the cover badges leave free, and the waveform animates only while audio plays.
const NowPlayingCoverBadge = ({ state }: { state: Exclude<LoadedBookState, null> }) => {
  const themeColors = useThemeColors();
  return (
    <View
      pointerEvents="none"
      accessibilityLabel={state === "playing" ? "Now playing" : "Loaded in player"}
      style={{
        position: "absolute",
        right: 6,
        bottom: 6,
        borderRadius: 999,
        borderCurve: "continuous",
        backgroundColor: "rgba(255,255,255,0.82)",
        boxShadow: "0 4px 10px rgba(15, 23, 42, 0.22)",
        padding: 4,
      }}
    >
      <SymbolView
        name="waveform"
        size={16}
        tintColor={themeColors.accent}
        animationSpec={
          state === "playing"
            ? { repeating: true, variableAnimationSpec: { iterative: true, reversing: true } }
            : undefined
        }
      />
    </View>
  );
};

type ProgressDisplayState = {
  bookId: string;
  defaultDisplay: BookProgressTimeDisplay;
  value: BookProgressTimeDisplay;
};

type ShelfBookCardProps = {
  book: LibraryItemSummary;
  isFavorite?: boolean;
  progress?: UserBookProgress;
  isOffline: boolean;
  renderMenu?: boolean;
  sizeMultiplier?: number;
};

export const ShelfBookCard = ({
  book,
  isFavorite = false,
  progress,
  isOffline,
  renderMenu = true,
  sizeMultiplier = 1,
}: ShelfBookCardProps) => {
  const themeColors = useThemeColors();
  const { theme } = useUniwind();
  const scheme = theme === "dark" ? "dark" : "light";
  const pillColors = PROGRESS_PILL_COLORS[scheme];
  const elapsedFillColor = deriveProgressFillColor(themeColors.accent, scheme);
  const defaultProgressTimeDisplay = useSettingsStore(
    (state) => state.defaultBookProgressTimeDisplay,
  );
  const homePreviewSize = useSettingsStore((state) => state.homePreviewSize);
  const homeShowTitles = useSettingsStore((state) => state.homeShowTitles);
  // One primitive per card so only the loaded book's card re-renders on play/pause.
  const loadedBookState = usePlaybackStore((state): LoadedBookState => {
    if (state.libraryItemId !== book.id) return null;
    return state.playbackState === "playing" ? "playing" : "paused";
  });
  const [progressDisplayState, setProgressDisplayState] = useState<ProgressDisplayState>(() => ({
    bookId: book.id,
    defaultDisplay: defaultProgressTimeDisplay,
    value: defaultProgressTimeDisplay,
  }));
  const isDownloaded = useDeviceBooksStore((state) =>
    selectHasPlayableBookDownload(state, book.id),
  );
  const isFullyDownloaded = useDeviceBooksStore((state) =>
    selectIsBookFullyDownloaded(state, book.id),
  );
  const coverLocalUri = useDeviceBooksStore((state) =>
    resolveStoredDownloadCoverUri(state.downloadedBookData[book.id]),
  );
  const showOfflineUnavailable = isOffline && !isDownloaded;
  const persistedProgressSeconds = Math.max(0, Math.floor(progress?.currentTime ?? 0));
  const durationSeconds = Math.max(0, Math.floor(progress?.duration ?? book.duration ?? 0));
  const rawProgressSeconds = Math.max(0, persistedProgressSeconds);
  const progressSeconds =
    durationSeconds > 0 ? clamp(rawProgressSeconds, 0, durationSeconds) : rawProgressSeconds;
  const progressPercent = durationSeconds > 0 ? progressSeconds / durationSeconds : 0;
  const visualProgressPercent = progress?.isFinished ? 1 : progressPercent;
  const showProgressLabel = progressSeconds > 0 || Boolean(progress?.isFinished);
  const showProgressFill = showProgressLabel && durationSeconds > 0;
  const progressDisplay =
    progressDisplayState.bookId === book.id &&
    progressDisplayState.defaultDisplay === defaultProgressTimeDisplay
      ? progressDisplayState.value
      : defaultProgressTimeDisplay;
  const elapsedLabel = formatDurationBadge(
    progress?.isFinished ? durationSeconds : progressSeconds,
  );
  const remainingLabel =
    durationSeconds > 0
      ? `${formatDurationBadge(Math.max(durationSeconds - progressSeconds, 0))} left`
      : elapsedLabel;
  const progressLabel =
    progressDisplay === "elapsed" || durationSeconds <= 0 ? elapsedLabel : remainingLabel;
  const isElapsedView = progressDisplay === "elapsed";
  const coverSize = getHomePreviewCoverSize(homePreviewSize) * sizeMultiplier;
  const showFinishedIndicator = Boolean(progress?.isFinished);

  return (
    <View
      style={{
        width: coverSize,
        gap: 7,
      }}
    >
      <View>
        <View style={{ width: coverSize, height: coverSize }}>
          <ShelfBookCoverLink
            book={book}
            isFavorite={isFavorite}
            progress={progress}
            renderMenu={renderMenu}
          >
            <Pressable
              onPressIn={() =>
                prefetchCoverPalette({
                  libraryItemId: book.id,
                  coverUri: book.cover,
                  localCoverUri: coverLocalUri,
                })
              }
              style={({ pressed }) => ({
                width: coverSize,
                height: coverSize,
                opacity: pressed ? 0.96 : 1,
              })}
            >
              <View
                style={{
                  width: coverSize,
                  height: coverSize,
                  borderRadius: 8,
                  borderWidth: StyleSheet.hairlineWidth,
                  borderColor: themeColors.border,
                  borderCurve: "continuous",
                  overflow: "hidden",
                }}
              >
                <CoverImage
                  libraryItemId={book.id}
                  coverUri={book.cover}
                  localCoverUri={coverLocalUri}
                  variant="thumb"
                  showFavoriteIndicator={isFavorite}
                  showFinishedIndicator={showFinishedIndicator}
                  showDownloadedIndicator={isFullyDownloaded}
                  style={{
                    width: coverSize,
                    height: coverSize,
                    borderRadius: 8,
                    backgroundColor: themeColors.surface,
                    opacity: showOfflineUnavailable ? 0.55 : 1,
                  }}
                />
              </View>
              {showOfflineUnavailable ? (
                <View
                  style={{
                    position: "absolute",
                    top: showFinishedIndicator ? STACKED_BADGE_TOP_OFFSET : 6,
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
                  <SymbolView name="wifi.slash" size={12} tintColor={themeColors.textMuted} />
                </View>
              ) : null}
              {loadedBookState ? <NowPlayingCoverBadge state={loadedBookState} /> : null}
            </Pressable>
          </ShelfBookCoverLink>
        </View>
      </View>
      {homeShowTitles ? (
        <Text
          maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
          numberOfLines={2}
          style={{
            color: themeColors.text,
            fontSize: 12,
            fontWeight: "600",
            lineHeight: 15,
            minHeight: 32,
          }}
        >
          {book.title}
        </Text>
      ) : null}
      {showProgressLabel ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Toggle progress display"
          onPress={() =>
            setProgressDisplayState({
              bookId: book.id,
              defaultDisplay: defaultProgressTimeDisplay,
              value: progressDisplay === "elapsed" ? "remaining" : "elapsed",
            })
          }
          style={({ pressed }) => ({
            width: "100%",
            borderRadius: 999,
            borderCurve: "continuous",
            borderWidth: 1,
            borderColor: themeColors.border,
            backgroundColor: pillColors.track,
            paddingHorizontal: 9,
            paddingVertical: 4,
            opacity: pressed ? 0.82 : 1,
            flexDirection: "row",
            alignItems: "center",
            gap: 5,
            overflow: "hidden",
          })}
        >
          {showProgressFill ? (
            <View
              pointerEvents="none"
              style={{
                position: "absolute",
                top: 0,
                bottom: 0,
                ...(isElapsedView ? { left: 0 } : { right: 0 }),
                width: `${(isElapsedView ? visualProgressPercent : 1 - visualProgressPercent) * 100}%`,
                backgroundColor: isElapsedView ? elapsedFillColor : pillColors.remainingFill,
              }}
            />
          ) : null}
          <SymbolView
            name={progressDisplay === "elapsed" ? "gauge.with.needle.fill" : "hourglass"}
            size={11}
            tintColor={themeColors.text}
          />
          <Text
            maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
            selectable
            numberOfLines={1}
            style={{
              fontSize: 10.5,
              fontWeight: "700",
              color: themeColors.text,
              fontVariant: ["tabular-nums"],
            }}
          >
            {progressLabel}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
};
