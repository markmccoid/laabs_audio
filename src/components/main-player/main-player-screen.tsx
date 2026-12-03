import { getPlaybackErrorPresentation } from "@/player/playback-error-presentation";
import { useCoverImageSource } from "@/components/images/cover-image";
import { DEFAULT_BOOK_COVER } from "@/constants/default-book-cover";
import { CoverPaletteBackground } from "@/cover-palette/cover-palette-background";
import { useCoverPalette } from "@/cover-palette/use-cover-palette";
import { useGetItemDetails } from "@/hooks/abs-data-hooks";
import { usePlayerDisplayMedia, useSleepTimerActions, useSleepTimerStatus, usePlaybackStore } from "@/player";
import { resolveStoredDownloadCoverUri, useDeviceBooksStore } from "@/store/device-books-store";
import { COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER } from "@/theme/text-scaling";
import { useThemeColors } from "@/theme/use-app-theme";
import { BlurView } from "expo-blur";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { Link, Stack, router, useRoute } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useMemo, useState } from "react";
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  useColorScheme,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useUniwind } from "uniwind";
import BookControls from "../bookComponents/book-controls";
import BookImage from "../bookComponents/book-image";
import BookTimeSlider from "../bookComponents/book-time-slider";
import { EpisodeControls } from "../podcast/episode-controls";
import MainPlayerActionsBar, {
  EpisodeMainPlayerActionsBar,
} from "./main-player-actions-bar";
import MainPlayerAmbientControl from "./main-player-ambient-control";

// expo-router marks a screen pushed from a Link.AppleZoom source with this param.
const ZOOM_SOURCE_PARAM = "__internal_expo_router_zoom_transition_source_id";

// When the player zoomed out of the mini player, UIKit's zoom transition owns the
// interactive swipe-down (it follows the finger and shrinks back into the pill).
// The route's `gestureDirection: "vertical"` would also add react-native-screens'
// full-screen pan with a custom slide animation; that pan competes for the same
// touches and, when it wins, closes the player without tracking the finger.
// Dropping the vertical override here leaves the zoom gesture as the only one.
// Opens without a zoom source (Play on a detail page, deep links) keep the
// slide-up animation and its swipe from the layout options.
const ZOOM_PRESENTED_OPTIONS = {
  gestureDirection: "horizontal",
  fullScreenGestureEnabled: false,
  animationMatchesGesture: false,
} as const;

const MainPlayerScreen = () => {
  const route = useRoute();
  const openedWithZoom = Boolean(
    (route.params as Record<string, unknown> | undefined)?.[ZOOM_SOURCE_PARAM],
  );
  const themeColors = useThemeColors();
  const { theme } = useUniwind();
  const colorScheme = useColorScheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const playerDisplayMedia = usePlayerDisplayMedia();
  const currentLibraryItemId = playerDisplayMedia.displayLibraryItemId;
  const loadedActionLibraryItemId = playerDisplayMedia.canUseLoadedPlayerActions
    ? playerDisplayMedia.activeLibraryItemId
    : undefined;
  const hasLoadedMedia = playerDisplayMedia.hasLoadedMedia;
  const localCoverUri = useDeviceBooksStore((state) =>
    currentLibraryItemId
      ? resolveStoredDownloadCoverUri(state.downloadedBookData[currentLibraryItemId])
      : null,
  );
  const sleepTimerStatus = useSleepTimerStatus();
  const sleepTimeActions = useSleepTimerActions();
  const { data: bookData, isLoading } = useGetItemDetails(
    playerDisplayMedia.isEpisodePlayback ? undefined : currentLibraryItemId,
  );
  const playbackError = usePlaybackStore((state) => state.error);
  const errorPresentation = playbackError ? getPlaybackErrorPresentation(playbackError) : null;
  const storeTitle = usePlaybackStore((state) => state.bookTitle);
  const storeSecondaryTitle = usePlaybackStore((state) => state.secondaryTitle);
  const storeDurationMs = usePlaybackStore((state) => state.durationMs);

  const metadata = bookData?.media?.metadata;
  const authorFromList = metadata?.authors
    ?.map((author) => author.name)
    .filter(Boolean)
    .join(", ");
  const resolvedAuthorName = metadata?.authorName ?? authorFromList ?? bookData?.author ?? "";
  const authorName = playerDisplayMedia.isEpisodePlayback
    ? (storeSecondaryTitle?.trim() || "Podcast")
    : resolvedAuthorName.trim().length > 0
      ? resolvedAuthorName
      : "Unknown author";
  const title = playerDisplayMedia.isEpisodePlayback
    ? (storeTitle?.trim() || "Episode")
    : (bookData?.title ?? storeTitle ?? "No book selected");
  const coverURL = bookData?.coverUri;
  const backgroundImage = useCoverImageSource({
    libraryItemId: currentLibraryItemId,
    coverUri: coverURL,
    localCoverUri,
    variant: "full",
  });
  const backgroundSource = currentLibraryItemId ? backgroundImage.source : DEFAULT_BOOK_COVER;
  const isPlaying = usePlaybackStore((state) => state.playbackState === "playing");
  const coverPalette = useCoverPalette({
    libraryItemId: currentLibraryItemId,
    coverUri: coverURL,
    localCoverUri,
  });
  // Same fallback rule as the book detail screen: the blurred cover stays until a
  // palette exists, and underneath if the palette arrives after the player opened.
  const [paletteReadyOnMount] = useState(() => coverPalette != null);
  const showBlurredCoverBackground = !coverPalette || !paletteReadyOnMount;
  const chapters = playerDisplayMedia.isEpisodePlayback
    ? []
    : (bookData?.media?.chapters ?? []);
  const fallbackDurationMs = playerDisplayMedia.isEpisodePlayback
    ? 0
    : Math.max(
        0,
        Math.round((bookData?.media?.duration ?? bookData?.duration ?? 0) * 1000),
      );
  const isDarkTheme = useMemo(() => {
    if (theme === "dark") return true;
    if (theme === "light") return false;
    return colorScheme === "dark";
  }, [colorScheme, theme]);

  const artworkSize = useMemo(() => {
    const usableHeight = height - insets.top - insets.bottom;
    const maxByHeight = Math.floor(usableHeight * 0.32);
    return Math.min(width - 72, Math.max(170, Math.min(300, maxByHeight)));
  }, [height, insets.bottom, insets.top, width]);

  const gradientColors = useMemo(
    () =>
      isDarkTheme
        ? ([
            "rgba(6, 10, 11, 0.18)",
            "rgba(6, 10, 11, 0.52)",
            "rgba(6, 10, 11, 0.82)",
          ] as const)
        : ([
            "rgba(248, 250, 252, 0.14)",
            "rgba(248, 250, 252, 0.62)",
            "rgba(248, 250, 252, 0.86)",
          ] as const),
    [isDarkTheme],
  );
  return (
    <View style={{ flex: 1, backgroundColor: themeColors.bg }}>
      {openedWithZoom ? <Stack.Screen options={ZOOM_PRESENTED_OPTIONS} /> : null}
      {showBlurredCoverBackground ? (
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <Image
            source={backgroundSource}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            transition={300}
          />
          <BlurView
            tint={isDarkTheme ? "dark" : "light"}
            intensity={100}
            experimentalBlurMethod="dimezisBlurView"
            style={StyleSheet.absoluteFill}
          />
          <LinearGradient
            colors={gradientColors}
            locations={[0, 0.5, 1]}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
        </View>
      ) : null}
      {/* Drifts only while audio plays; the native view also pauses off-screen. */}
      <CoverPaletteBackground
        palette={coverPalette}
        baseColor={themeColors.bg}
        variant="mesh"
        animated={isPlaying}
      />
      <View
        style={{
          flex: 1,
          paddingHorizontal: 20,
          paddingTop: 16,
          paddingBottom: Math.max(14, insets.bottom + 8),
          gap: 12,
        }}
      >
        <View
          style={{ flex: 1, minHeight: 0, justifyContent: "center", alignItems: "center", gap: 10 }}
        >
          <BookImage
            libraryItemId={currentLibraryItemId}
            coverURL={coverURL}
            localCoverUri={localCoverUri}
            maxSize={artworkSize}
          />
          <View style={{ paddingHorizontal: 10, alignItems: "center", gap: 4 }}>
            <Text
              maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
              numberOfLines={2}
              selectable
              style={{
                fontSize: 20,
                fontWeight: "700",
                color: themeColors.text,
                textAlign: "center",
              }}
            >
              {title}
            </Text>
            <Text
              maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
              numberOfLines={1}
              selectable
              style={{ fontSize: 15, color: themeColors.textMuted, textAlign: "center" }}
            >
              by {authorName}
            </Text>
            <MainPlayerAmbientControl libraryItemId={loadedActionLibraryItemId} />
            {sleepTimerStatus.isActive ? (
              <Link href="/player-sleep-timer">
                <Link.Trigger>
                  <View className="py-[10] self-start border-hairline border-accent mt-[6] px-[10] rounded-full bg-surface flex-row items-center gap-[6]">
                    <SymbolView name="powersleep" size={15} tintColor={themeColors.accent} />
                    <Text
                      maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
                      style={{
                        height: "100%",
                        fontSize: 13,
                        fontWeight: "700",
                        color: themeColors.text,
                        fontVariant: ["tabular-nums"],
                      }}
                    >
                      {sleepTimerStatus.title}
                    </Text>
                  </View>
                </Link.Trigger>

                <Link.Menu>
                  <Link.MenuAction icon="stop.circle" onPress={() => sleepTimeActions.stopTimer()}>
                    Stop Timer
                  </Link.MenuAction>
                  <Link.MenuAction
                    icon="gauge.with.dots.needle.bottom.50percent.badge.plus"
                    onPress={() => sleepTimeActions.adjustMinutesBy(5)}
                  >
                    5
                  </Link.MenuAction>
                  <Link.MenuAction
                    icon="gauge.with.dots.needle.bottom.50percent.badge.plus"
                    onPress={() => sleepTimeActions.adjustMinutesBy(10)}
                  >
                    10
                  </Link.MenuAction>
                  <Link.MenuAction
                    icon="gauge.with.dots.needle.bottom.50percent.badge.plus"
                    onPress={() => sleepTimeActions.adjustMinutesBy(15)}
                  >
                    15
                  </Link.MenuAction>
                </Link.Menu>
              </Link>
            ) : null}
            {isLoading ? (
              <Text selectable style={{ fontSize: 12, color: themeColors.textMuted }}>
                Loading details...
              </Text>
            ) : null}
            {playerDisplayMedia.isPlaybackStartAttempt ? (
              <Text selectable style={{ fontSize: 12, color: themeColors.textMuted }}>
                Starting playback...
              </Text>
            ) : !hasLoadedMedia && !errorPresentation ? (
              <Text selectable style={{ fontSize: 12, color: themeColors.textMuted }}>
                Start playback from Home to load a book.
              </Text>
            ) : null}
          </View>
        </View>

        <View style={{ gap: 10 }}>
          {errorPresentation ? (
            <View
              accessibilityLiveRegion="polite"
              style={{ padding: 12, borderRadius: 14, backgroundColor: themeColors.surface,
                borderWidth: 1, borderColor: themeColors.border, gap: 4 }}
            >
              <Text style={{ color: themeColors.text, fontWeight: "700" }}>
                {errorPresentation.title}
              </Text>
              <Text style={{ color: themeColors.textMuted }}>
                {errorPresentation.description}
              </Text>
            </View>
          ) : null}
          <BookTimeSlider
            libraryItemId={currentLibraryItemId}
            fallbackDurationMs={fallbackDurationMs}
            chapters={chapters}
          />
          {playerDisplayMedia.isEpisodePlayback && playerDisplayMedia.displayEpisodeId ? (
            <EpisodeControls
              identity={{
                libraryItemId: currentLibraryItemId ?? "",
                episodeId: playerDisplayMedia.displayEpisodeId,
              }}
              episodeTitle={title}
              podcastTitle={authorName}
              variant="full"
            />
          ) : (
            <BookControls libraryItemId={currentLibraryItemId} />
          )}
        </View>

        {playerDisplayMedia.isEpisodePlayback ? (
          <EpisodeMainPlayerActionsBar
            libraryItemId={loadedActionLibraryItemId}
            episodeId={playerDisplayMedia.displayEpisodeId}
            episodeTitle={title}
            podcastTitle={authorName}
            durationSeconds={storeDurationMs / 1000}
          />
        ) : (
          <MainPlayerActionsBar libraryItemId={loadedActionLibraryItemId} />
        )}
      </View>
      {/* Dismissal affordances. The route is a `card` with only a swipe-down gesture, so
          the grabber teaches that gesture (matching every player sheet, which sets
          `sheetGrabberVisible`) and the chevron gives a tap target to users who never
          try the drag. Absolutely positioned so the artwork and controls never shift. */}
      <View
        pointerEvents="box-none"
        style={{
          position: "absolute",
          top: insets.top + 8,
          left: 20,
          right: 20,
          height: 34,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <View
          style={{
            width: 36,
            height: 5,
            borderRadius: 999,
            backgroundColor: themeColors.textMuted,
            opacity: 0.35,
          }}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close player"
          hitSlop={10}
          onPress={() => router.back()}
          style={({ pressed }) => ({
            position: "absolute",
            left: 0,
            width: 34,
            height: 34,
            borderRadius: 17,
            borderCurve: "continuous",
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: themeColors.border,
            backgroundColor: themeColors.surface,
            alignItems: "center",
            justifyContent: "center",
            opacity: pressed ? 0.7 : 1,
          })}
        >
          <SymbolView name="chevron.down" size={17} tintColor={themeColors.textMuted} />
        </Pressable>
      </View>
    </View>
  );
};

export default MainPlayerScreen;
