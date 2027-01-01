import { getPlaybackErrorPresentation } from "@/player/playback-error-presentation";
import { useGetItemDetails } from "@/hooks/abs-data-hooks";
import {
  usePlayerDisplayMedia,
  useSleepTimerActions,
  useSleepTimerStatus,
  usePlaybackStore,
} from "@/player";
import { resolveStoredDownloadCoverUri, useDeviceBooksStore } from "@/store/device-books-store";
import { COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER } from "@/theme/text-scaling";
import { useThemeColors } from "@/theme/use-app-theme";
import { UP_NEXT_SYMBOL, useUpNextItems } from "@/player/use-up-next";
import { Link, Stack, router, usePathname, useRoute } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SymbolView } from "expo-symbols";
import { useState } from "react";
import { Pressable, Text, View, useWindowDimensions } from "react-native";
import Animated, { useReducedMotion } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import BookControls from "../bookComponents/book-controls";
import BookImage from "../bookComponents/book-image";
import BookTimeSlider from "../bookComponents/book-time-slider";
import { EpisodeControls } from "../podcast/episode-controls";
import MainPlayerActionsBar, { EpisodeMainPlayerActionsBar } from "./main-player-actions-bar";
import { MainPlayerCoverMenu } from "./main-player-cover-menu";
import MainPlayerAmbientControl, { useAmbientControlState } from "./main-player-ambient-control";
import { usePlayerColors } from "./use-player-colors";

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

const AUTHOR_ROW_HEIGHT = 32;
const GRABBER_STRIP_HEIGHT = 14;
const ESTIMATED_CONTROLS_HEIGHT = 340;
const ESTIMATED_AMBIENT_HEIGHT = 60;

// The status bar style is app-wide. It stays light on the player and behind the sheets
// opened from it, and goes back to the theme's own when a full screen (Read Along) covers it.
const PLAYER_VISIBLE_PATHS = new Set([
  "/main-player",
  "/chapter-viewer",
  "/player-rate",
  "/player-bookmarks",
  "/player-sleep-timer",
  "/player-ambient",
  "/up-next",
  "/book-bookmarks",
  "/book-bookmark-detail",
  "/book-addbookmark",
  "/episode-bookmarks",
  "/episode-bookmark-detail",
  "/episode-bookmark-detail/clip-editor",
  "/episode-addbookmark",
  "/episode-addbookmark/clip-editor",
]);

const MainPlayerScreen = () => {
  const route = useRoute();
  const openedWithZoom = Boolean(
    (route.params as Record<string, unknown> | undefined)?.[ZOOM_SOURCE_PARAM],
  );
  const themeColors = useThemeColors();
  const reduceMotion = useReducedMotion();
  const pathname = usePathname();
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
  const upNextItems = useUpNextItems();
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
    ? storeSecondaryTitle?.trim() || "Podcast"
    : resolvedAuthorName.trim().length > 0
      ? resolvedAuthorName
      : "Unknown author";
  const title = playerDisplayMedia.isEpisodePlayback
    ? storeTitle?.trim() || "Episode"
    : (bookData?.title ?? storeTitle ?? "No book selected");
  const coverURL = bookData?.coverUri;
  const playerColors = usePlayerColors();
  const chapters = playerDisplayMedia.isEpisodePlayback ? [] : (bookData?.media?.chapters ?? []);
  const fallbackDurationMs = playerDisplayMedia.isEpisodePlayback
    ? 0
    : Math.max(0, Math.round((bookData?.media?.duration ?? bookData?.duration ?? 0) * 1000));

  // Shown in place of the author so a passing status never resizes the cover.
  const statusText = playerDisplayMedia.isPlaybackStartAttempt
    ? "Starting playback..."
    : isLoading
      ? "Loading details..."
      : !hasLoadedMedia && !errorPresentation
        ? "Start playback from Home to load a book."
        : null;

  // The grabber sits just above the cover: inside the safe area where there is room under
  // the Dynamic Island or notch, otherwise in a strip of its own.
  const topPadding = insets.top >= 44 ? insets.top : insets.top + GRABBER_STRIP_HEIGHT;
  const bottomPadding = Math.max(10, insets.bottom);

  // The artwork area gets whatever the controls leave, so the cover shrinks when the
  // ambient track or an error appears. With enough room it spans the full width.
  // Before the first layout pass an estimate of the controls' height stands in.
  const { hasTrack: hasAmbientTrack } = useAmbientControlState(loadedActionLibraryItemId);
  const [measuredArtworkHeight, setMeasuredArtworkHeight] = useState(0);
  const artworkHeight =
    measuredArtworkHeight > 0
      ? measuredArtworkHeight
      : height -
        topPadding -
        bottomPadding -
        ESTIMATED_CONTROLS_HEIGHT -
        (hasAmbientTrack ? ESTIMATED_AMBIENT_HEIGHT : 0);
  const isEdgeToEdge = artworkHeight >= width - 1;
  const artworkSize = isEdgeToEdge
    ? width
    : Math.max(120, Math.min(width - 48, Math.floor(artworkHeight)));

  const cover = (
    <BookImage
      libraryItemId={currentLibraryItemId}
      coverURL={coverURL}
      localCoverUri={localCoverUri}
      maxSize={artworkSize}
      edgeToEdge={isEdgeToEdge}
      borderColor={playerColors.controlStrong}
    />
  );

  return (
    <Animated.View
      style={{
        flex: 1,
        backgroundColor: playerColors.background,
        transitionProperty: "backgroundColor",
        transitionDuration: reduceMotion ? 0 : 450,
      }}
    >
      {openedWithZoom ? <Stack.Screen options={ZOOM_PRESENTED_OPTIONS} /> : null}
      {PLAYER_VISIBLE_PATHS.has(pathname) || pathname.startsWith("/up-next/") ? <StatusBar style="light" animated /> : null}
      <View style={{ flex: 1, paddingTop: topPadding, paddingBottom: bottomPadding }}>
        <View
          onLayout={(event) => setMeasuredArtworkHeight(event.nativeEvent.layout.height)}
          style={{
            // Takes all free height up to a full-width square; the rest spaces the controls.
            flexGrow: 1000,
            flexShrink: 1,
            flexBasis: 0,
            maxHeight: width,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          {currentLibraryItemId && !playerDisplayMedia.isEpisodePlayback ? (
            <MainPlayerCoverMenu
              libraryItemId={currentLibraryItemId}
              title={title}
              author={resolvedAuthorName}
              bookData={bookData}
              localCoverUri={localCoverUri}
              size={artworkSize}
            >
              {cover}
            </MainPlayerCoverMenu>
          ) : (
            cover
          )}
        </View>

        <View
          style={{
            flexGrow: 1,
            flexShrink: 0,
            justifyContent: "space-between",
            gap: 12,
            paddingTop: 14,
            paddingHorizontal: 24,
          }}
        >
          <View>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
              <Text
                maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
                numberOfLines={1}
                ellipsizeMode="tail"
                selectable
                style={{ flex: 1, fontSize: 24, fontWeight: "700", color: playerColors.text }}
              >
                {title}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close player"
                hitSlop={10}
                onPress={() => router.back()}
                style={({ pressed }) => ({
                  width: 36,
                  height: 36,
                  borderRadius: 18,
                  borderCurve: "continuous",
                  backgroundColor: playerColors.control,
                  alignItems: "center",
                  justifyContent: "center",
                  opacity: pressed ? 0.7 : 1,
                })}
              >
                <SymbolView name="chevron.down" size={17} tintColor={playerColors.text} />
              </Pressable>
            </View>
            <View
              style={{
                minHeight: AUTHOR_ROW_HEIGHT,
                marginTop: 4,
                flexDirection: "row",
                alignItems: "center",
                gap: 12,
              }}
            >
              <Text
                maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
                numberOfLines={1}
                ellipsizeMode="tail"
                selectable
                style={{ flex: 1, fontSize: 16, color: playerColors.textMuted }}
              >
                {statusText ?? authorName}
              </Text>
              {upNextItems.length > 0 && !playerDisplayMedia.isEpisodePlayback ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Up Next: ${upNextItems[0].title ?? "Audiobook"}, ${upNextItems.length} ${upNextItems.length === 1 ? "book" : "books"}`}
                  accessibilityHint="Opens the list"
                  hitSlop={6}
                  onPress={() => router.push("/up-next")}
                  style={({ pressed }) => ({
                    height: AUTHOR_ROW_HEIGHT,
                    borderRadius: 999,
                    borderCurve: "continuous",
                    paddingHorizontal: 10,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 6,
                    backgroundColor: playerColors.controlStrong,
                    opacity: pressed ? 0.7 : 1,
                  })}
                >
                  <SymbolView name={UP_NEXT_SYMBOL} size={15} tintColor={playerColors.text} />
                  <Text
                    maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
                    style={{
                      fontSize: 13,
                      fontWeight: "700",
                      color: playerColors.text,
                      fontVariant: ["tabular-nums"],
                    }}
                  >
                    Up Next {upNextItems.length}
                  </Text>
                </Pressable>
              ) : null}
              {sleepTimerStatus.isActive ? (
                // The View keeps Link's menu element out of this row's gaps; asChild keeps the
                // pill out of Link's default Text, which clips it to the line height.
                <View>
                  <Link href="/player-sleep-timer" asChild>
                    <Link.Trigger>
                      <Pressable
                        accessibilityRole="button"
                        hitSlop={6}
                        style={{
                          height: AUTHOR_ROW_HEIGHT,
                          borderRadius: 999,
                          borderCurve: "continuous",
                          paddingHorizontal: 10,
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 6,
                          backgroundColor: playerColors.controlStrong,
                        }}
                      >
                        <SymbolView name="powersleep" size={15} tintColor={playerColors.text} />
                        <Text
                          maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
                          style={{
                            fontSize: 13,
                            fontWeight: "700",
                            color: playerColors.text,
                            fontVariant: ["tabular-nums"],
                          }}
                        >
                          {sleepTimerStatus.title}
                        </Text>
                      </Pressable>
                    </Link.Trigger>

                    <Link.Menu>
                      <Link.MenuAction
                        icon="stop.circle"
                        onPress={() => sleepTimeActions.stopTimer()}
                      >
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
                </View>
              ) : null}
            </View>
          </View>
          {hasAmbientTrack ? (
            <MainPlayerAmbientControl
              libraryItemId={loadedActionLibraryItemId}
              playerColors={playerColors}
            />
          ) : null}
          {errorPresentation ? (
            <View
              accessibilityLiveRegion="polite"
              style={{
                padding: 12,
                borderRadius: 14,
                backgroundColor: themeColors.surface,
                borderWidth: 1,
                borderColor: themeColors.border,
                gap: 4,
              }}
            >
              <Text style={{ color: themeColors.text, fontWeight: "700" }}>
                {errorPresentation.title}
              </Text>
              <Text style={{ color: themeColors.textMuted }}>{errorPresentation.description}</Text>
            </View>
          ) : null}
          <BookTimeSlider
            libraryItemId={currentLibraryItemId}
            fallbackDurationMs={fallbackDurationMs}
            chapters={chapters}
            playerColors={playerColors}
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
              playerColors={playerColors}
            />
          ) : (
            <BookControls libraryItemId={currentLibraryItemId} playerColors={playerColors} />
          )}
          {playerDisplayMedia.isEpisodePlayback ? (
            <EpisodeMainPlayerActionsBar
              libraryItemId={loadedActionLibraryItemId}
              episodeId={playerDisplayMedia.displayEpisodeId}
              episodeTitle={title}
              podcastTitle={authorName}
              durationSeconds={storeDurationMs / 1000}
              playerColors={playerColors}
            />
          ) : (
            <MainPlayerActionsBar
              libraryItemId={loadedActionLibraryItemId}
              playerColors={playerColors}
            />
          )}
        </View>
      </View>
      {/* Teaches the swipe-down dismissal, matching every player sheet's grabber. */}
      <View
        pointerEvents="none"
        style={{
          position: "absolute",
          top: topPadding - 9,
          alignSelf: "center",
          width: 36,
          height: 5,
          borderRadius: 999,
          backgroundColor: playerColors.text,
          opacity: 0.45,
        }}
      />
    </Animated.View>
  );
};

export default MainPlayerScreen;
