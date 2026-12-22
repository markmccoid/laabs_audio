import { usePlaybackRateGesture } from "@/hooks/use-playback-rate-gesture";
import { useGetUserServerState } from "@/hooks/abs-data-hooks";
import { useResolvedListeningOwnerKey } from "@/auth/listening-owner";
import {
  useEpisodeBookmarks,
  useResolvedEpisodeListeningOwnerKey,
} from "@/podcast/episode-bookmarks-store";
import { useSleepTimerStatus } from "@/player";
import { selectLocalBookmarksForBook, useDeviceBooksStore } from "@/store/device-books-store";
import { COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER } from "@/theme/text-scaling";
import { router } from "expo-router";
import { useAmbientControlState } from "./main-player-ambient-control";
import type { PlayerColors } from "./main-player-colors";
import { SymbolView } from "expo-symbols";
import type { ComponentProps, ReactNode } from "react";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { Pressable, Text, View, useWindowDimensions } from "react-native";
import { GestureDetector } from "react-native-gesture-handler";
import Animated, { interpolate, useAnimatedStyle } from "react-native-reanimated";

const ACTION_ICON_CIRCLE = 40;
const ACTION_ICON_SIZE = 26;

const PlayerColorsContext = createContext<PlayerColors | null>(null);

const usePlayerColors = () => {
  const colors = useContext(PlayerColorsContext);
  if (!colors) throw new Error("Player actions must be rendered inside PlayerActionsFrame");
  return colors;
};

type MainPlayerActionsBarProps = {
  libraryItemId?: string;
  playerColors: PlayerColors;
};

type EpisodeMainPlayerActionsBarProps = MainPlayerActionsBarProps & {
  episodeId?: string | null;
  episodeTitle?: string | null;
  podcastTitle?: string | null;
  durationSeconds?: number;
};

type ActionIconButtonProps = {
  icon: ComponentProps<typeof SymbolView>["name"];
  label: string;
  disabled?: boolean;
  onPress: () => void;
  badgeCount?: number;
  isActive?: boolean;
};

const ActionIconButton = ({
  icon,
  label,
  disabled = false,
  onPress,
  badgeCount,
  isActive = false,
}: ActionIconButtonProps) => {
  const colors = usePlayerColors();
  const showBadge = typeof badgeCount === "number" && badgeCount > 0;
  const badgeLabel = badgeCount && badgeCount > 99 ? "99+" : String(badgeCount ?? 0);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        alignItems: "center",
        justifyContent: "center",
        // Flex, not a fixed minWidth: the book bar carries five buttons and a
        // fixed 70pt each overflows the frame at iPhone-SE width. Sharing the
        // row means the bar fits any width and any button count.
        flex: 1,
        paddingVertical: 2,
        opacity: disabled ? 0.45 : pressed ? 0.72 : 1,
      })}
    >
      <View style={{ position: "relative" }}>
        <View
          style={{
            width: ACTION_ICON_CIRCLE,
            height: ACTION_ICON_CIRCLE,
            borderRadius: ACTION_ICON_CIRCLE / 2,
            borderCurve: "continuous",
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: isActive ? colors.solid : "transparent",
          }}
        >
          <SymbolView
            name={icon}
            size={ACTION_ICON_SIZE}
            tintColor={isActive ? colors.onSolid : colors.text}
          />
        </View>
        {showBadge ? (
          <View
            style={{
              position: "absolute",
              top: -2,
              right: -1,
              minWidth: 18,
              paddingHorizontal: 5,
              height: 18,
              borderRadius: 9,
              borderCurve: "continuous",
              backgroundColor: colors.solid,
              alignItems: "center",
              justifyContent: "center",
              borderWidth: 1,
              borderColor: colors.background,
            }}
          >
            <Text
              maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
              selectable
              style={{
                color: colors.onSolid,
                fontSize: 10,
                fontWeight: "700",
                fontVariant: ["tabular-nums"],
              }}
            >
              {badgeLabel}
            </Text>
          </View>
        ) : null}
      </View>
    </Pressable>
  );
};

// BookTimeSlider sits above this bar with zIndex 10 so its scrub bubble can follow the
// finger down over the controls. While the rate gesture runs, the bar must win instead,
// or the dragged rate bubble slides under the progress/chapter card.
const ACTIONS_BAR_RAISED_Z_INDEX = 20;
// Long enough for the bubble to fade and return after release.
const ACTIONS_BAR_LOWER_DELAY_MS = 450;

// Furthest the rate bubble's center gets to the left screen edge when dragged there.
const RATE_BUBBLE_EDGE_MARGIN = 64;
// How far the bubble's layout box extends past each side of the rate button's cell.
const RATE_BUBBLE_OVERHANG = 60;

const RaiseActionsBarContext = createContext<(raised: boolean) => void>(() => undefined);

type RateActionButtonProps = {
  libraryItemId?: string;
  onPress: () => void;
};

const RateActionButton = ({ libraryItemId, onPress }: RateActionButtonProps) => {
  const colors = usePlayerColors();
  const lastGestureStartAtRef = useRef(0);
  const lastGestureFinalizeAtRef = useRef(0);
  const setActionsBarRaised = useContext(RaiseActionsBarContext);
  const {
    bubbleOffsetX,
    bubbleOffsetY,
    bubblePop,
    bubbleProgress,
    displayRate,
    gesture,
    targetLibraryItemId,
  } = usePlaybackRateGesture({
    libraryItemId,
    onGestureStart: () => {
      lastGestureStartAtRef.current = Date.now();
      setActionsBarRaised(true);
    },
    onGestureFinalize: () => {
      lastGestureFinalizeAtRef.current = Date.now();
      setActionsBarRaised(false);
    },
  });

  // The rate label stays put; only the bubble follows the finger (up or left).
  const { width: windowWidth } = useWindowDimensions();
  const maxBubbleTravelX = windowWidth - 2 * RATE_BUBBLE_EDGE_MARGIN;
  const bubbleAnimatedStyle = useAnimatedStyle(() => ({
    opacity: bubbleProgress.value,
    transform: [
      { translateX: Math.max(bubbleOffsetX.value, -maxBubbleTravelX) },
      { translateY: interpolate(bubblePop.value, [0, 1], [8, -26]) + bubbleOffsetY.value },
      { scale: interpolate(bubblePop.value, [0, 1], [0.82, 1]) },
    ],
  }));

  const handlePress = () => {
    const now = Date.now();
    const isGestureStillActive = lastGestureStartAtRef.current > lastGestureFinalizeAtRef.current;
    const justFinishedGesture = now - lastGestureFinalizeAtRef.current < 250;

    if (isGestureStillActive || justFinishedGesture) {
      return;
    }

    onPress();
  };

  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center", paddingVertical: 2 }}>
      {/* Yoga caps an absolute child's width at its parent's, and this bar cell is narrower
          than the bubble, so the label wrapped. Give the bubble a wider box to center in. */}
      <View
        pointerEvents="none"
        style={{
          position: "absolute",
          top: -32,
          left: -RATE_BUBBLE_OVERHANG,
          right: -RATE_BUBBLE_OVERHANG,
          alignItems: "center",
        }}
      >
        <Animated.View
          pointerEvents="none"
          style={[
            {
              minWidth: 92,
              borderRadius: 18,
              borderCurve: "continuous",
              paddingHorizontal: 10,
              paddingVertical: 7,
              backgroundColor: colors.solid,
              alignItems: "center",
              justifyContent: "center",
              boxShadow: "0 10px 18px rgba(15, 23, 42, 0.18)",
            },
            bubbleAnimatedStyle,
          ]}
        >
          <Text
            maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
            numberOfLines={1}
            style={{
              color: colors.onSolid,
              fontSize: 22,
              fontWeight: "700",
              fontVariant: ["tabular-nums"],
            }}
          >
            {displayRate.toFixed(2)}x
          </Text>
        </Animated.View>
      </View>

      <GestureDetector gesture={gesture}>
        <View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Rate"
            accessibilityValue={{ text: `${displayRate.toFixed(2)}x` }}
            accessibilityHint="Tap to open playback rate controls. Long press and drag up to increase or left to decrease."
            disabled={!targetLibraryItemId}
            onPress={handlePress}
            style={({ pressed }) => ({
              alignItems: "center",
              justifyContent: "center",
              opacity: !targetLibraryItemId ? 0.45 : pressed ? 0.72 : 1,
            })}
          >
            <View
              style={{
                minWidth: 52,
                height: ACTION_ICON_CIRCLE,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text
                maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
                numberOfLines={1}
                style={{
                  color: colors.text,
                  fontSize: 16,
                  fontWeight: "700",
                  fontVariant: ["tabular-nums"],
                }}
              >
                {displayRate.toFixed(2)}x
              </Text>
            </View>
          </Pressable>
        </View>
      </GestureDetector>
    </View>
  );
};

const PlayerActionsFrame = ({
  children,
  colors,
}: {
  children: ReactNode;
  colors: PlayerColors;
}) => {
  const [isRaised, setIsRaised] = useState(false);
  const lowerTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const setRaised = useCallback((raised: boolean) => {
    if (lowerTimeoutRef.current) {
      clearTimeout(lowerTimeoutRef.current);
      lowerTimeoutRef.current = null;
    }
    if (raised) {
      setIsRaised(true);
      return;
    }
    lowerTimeoutRef.current = setTimeout(() => {
      lowerTimeoutRef.current = null;
      setIsRaised(false);
    }, ACTIONS_BAR_LOWER_DELAY_MS);
  }, []);

  useEffect(
    () => () => {
      if (lowerTimeoutRef.current) clearTimeout(lowerTimeoutRef.current);
    },
    [],
  );

  return (
    <PlayerColorsContext.Provider value={colors}>
      <RaiseActionsBarContext.Provider value={setRaised}>
        <View
          style={{
            zIndex: isRaised ? ACTIONS_BAR_RAISED_Z_INDEX : 0,
          }}
        >
          <View
            style={{ flexDirection: "row", justifyContent: "space-around", alignItems: "center" }}
          >
            {children}
          </View>
        </View>
      </RaiseActionsBarContext.Provider>
    </PlayerColorsContext.Provider>
  );
};

const SleepTimerAction = () => {
  const sleepTimerStatus = useSleepTimerStatus();
  return (
    <ActionIconButton
      icon="powersleep"
      label={sleepTimerStatus.isActive ? "Sleep timer active" : "Sleep timer"}
      onPress={() => {
        router.push("/player-sleep-timer");
      }}
      isActive={sleepTimerStatus.isActive}
    />
  );
};

const AmbientAction = ({ libraryItemId }: { libraryItemId?: string }) => {
  const { isAvailable, hasTrack } = useAmbientControlState(libraryItemId);
  if (!isAvailable) return null;
  return (
    <ActionIconButton
      icon="speaker.wave.2.fill"
      label={hasTrack ? "Change ambient track" : "Add ambient track"}
      onPress={() => router.push("/player-ambient")}
      isActive={hasTrack}
    />
  );
};

export const EpisodeMainPlayerActionsBar = ({
  libraryItemId,
  episodeId,
  episodeTitle,
  podcastTitle,
  durationSeconds = 0,
  playerColors,
}: EpisodeMainPlayerActionsBarProps) => {
  const identity = {
    libraryItemId: libraryItemId ?? "",
    episodeId: episodeId ?? "",
  };
  const ownerUserId = useResolvedEpisodeListeningOwnerKey(identity);
  const bookmarkCount = useEpisodeBookmarks(ownerUserId, identity).length;
  const params = {
    ...identity,
    episodeTitle: episodeTitle ?? "Episode",
    podcastTitle: podcastTitle ?? "Podcast",
    durationSeconds: String(Math.max(0, Math.round(durationSeconds))),
  };
  const disabled = !libraryItemId || !episodeId;

  return (
    <PlayerActionsFrame colors={playerColors}>
      <SleepTimerAction />
      <AmbientAction libraryItemId={libraryItemId} />
      <ActionIconButton
        icon="bookmark.fill"
        label={
          bookmarkCount > 0
            ? `Open episode bookmarks, ${bookmarkCount} available`
            : "Open episode bookmarks"
        }
        badgeCount={bookmarkCount}
        disabled={disabled}
        onPress={() => {
          if (!disabled) router.push({ pathname: "/episode-bookmarks", params });
        }}
      />
      <ActionIconButton
        icon="book.badge.plus.fill"
        label="Add episode bookmark"
        disabled={disabled}
        onPress={() => {
          if (!disabled) router.push({ pathname: "/episode-addbookmark", params });
        }}
      />
      <RateActionButton
        libraryItemId={libraryItemId}
        onPress={() => {
          router.push("/player-rate");
        }}
      />
    </PlayerActionsFrame>
  );
};

const MainPlayerActionsBar = ({ libraryItemId, playerColors }: MainPlayerActionsBarProps) => {
  useGetUserServerState();
  const resolvedUserKey = useResolvedListeningOwnerKey(libraryItemId);
  const bookmarkCount = useDeviceBooksStore((state) => {
    if (!libraryItemId) return 0;
    return selectLocalBookmarksForBook(state, libraryItemId, resolvedUserKey).length;
  });

  const openRate = () => {
    router.push("/player-rate");
  };

  const openBookmarks = () => {
    if (!libraryItemId) return;
    router.push({
      pathname: "/book-bookmarks",
      params: { libraryItemId },
    });
  };

  const openAddBookmark = () => {
    if (!libraryItemId) return;
    router.push({
      pathname: "/book-addbookmark",
      params: { libraryItemId },
    });
  };

  // Always open — the Read-Along route decides what a book without a readable
  // transcript sees (pitch, progress, resume), so nothing is gated here.
  const openReadAlong = () => {
    if (!libraryItemId) return;
    router.push({
      pathname: "/read-along",
      params: { libraryItemId },
    });
  };

  return (
    <PlayerActionsFrame colors={playerColors}>
      <SleepTimerAction />
      <AmbientAction libraryItemId={libraryItemId} />
      <ActionIconButton
        icon="bookmark.fill"
        label={bookmarkCount > 0 ? `Open bookmarks, ${bookmarkCount} available` : "Open bookmarks"}
        onPress={openBookmarks}
        disabled={!libraryItemId}
        badgeCount={bookmarkCount}
      />
      <ActionIconButton
        icon="book.badge.plus.fill"
        label="Add bookmark"
        onPress={openAddBookmark}
        disabled={!libraryItemId}
      />
      <ActionIconButton
        icon="text.book.closed"
        label="Read Along"
        onPress={openReadAlong}
        disabled={!libraryItemId}
      />
      <RateActionButton libraryItemId={libraryItemId} onPress={openRate} />
    </PlayerActionsFrame>
  );
};

export default MainPlayerActionsBar;
