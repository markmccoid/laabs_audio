import { PlayerSheetTheme } from "@/components/main-player/player-sheet-theme";
import Scrubber from "@/components/sliders/scrubber";
import { playerService, usePlaybackStore } from "@/player";
import { useBookPlaybackRate, useDeviceBooksActions } from "@/store/device-books-store";
import { useSettingsStore } from "@/store/settings-store";
import { useThemeColors } from "@/theme/use-app-theme";
import { router, useLocalSearchParams } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useCallback, useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import Animated, { useAnimatedStyle, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

const RATE_STEP = 0.05;

const clampRate = (value: number, minRate: number, maxRate: number) =>
  Math.max(minRate, Math.min(maxRate, value));
const normalizeRate = (value: number, minRate: number, maxRate: number) =>
  Number(clampRate(value, minRate, maxRate).toFixed(2));

const PlayerRateSheet = () => {
  const params = useLocalSearchParams<{ libraryItemId?: string | string[] }>();
  const themeColors = useThemeColors();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const deviceBookActions = useDeviceBooksActions();
  const playbackRateRangeMin = useSettingsStore((state) => state.playbackRateRangeMin);
  const playbackRateRangeMax = useSettingsStore((state) => state.playbackRateRangeMax);

  const routeLibraryItemId = Array.isArray(params.libraryItemId)
    ? params.libraryItemId[0]
    : params.libraryItemId;
  const activeLibraryItemId = usePlaybackStore((state) => state.libraryItemId ?? undefined);
  const queueLength = usePlaybackStore((state) => state.queue.length);
  const playbackRate = usePlaybackStore((state) => state.rate);
  const targetLibraryItemId = routeLibraryItemId ?? activeLibraryItemId;
  const storedRate = useBookPlaybackRate(targetLibraryItemId);
  const isTargetLoaded =
    Boolean(targetLibraryItemId) && targetLibraryItemId === activeLibraryItemId && queueLength > 0;

  const currentRate = useMemo(
    () =>
      normalizeRate(
        isTargetLoaded ? playbackRate : storedRate,
        playbackRateRangeMin,
        playbackRateRangeMax,
      ),
    [isTargetLoaded, playbackRate, playbackRateRangeMax, playbackRateRangeMin, storedRate],
  );

  const [draftRate, setDraftRate] = useState<number | null>(null);
  const [isSliding, setIsSliding] = useState(false);
  const rate = draftRate ?? currentRate;

  const fixedRates = useMemo(
    () =>
      [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3, 3.5, 4].filter(
        (fixedRate) =>
          fixedRate >= playbackRateRangeMin && fixedRate <= playbackRateRangeMax,
      ),
    [playbackRateRangeMax, playbackRateRangeMin],
  );
  const sliderWidth = Math.max(220, width - 96);

  const commitRate = useCallback(
    async (nextRate: number) => {
      if (!targetLibraryItemId) return;
      const resolvedRate = normalizeRate(nextRate, playbackRateRangeMin, playbackRateRangeMax);
      setDraftRate(resolvedRate);

      try {
        if (isTargetLoaded) {
          await playerService.setRate(resolvedRate);
          return;
        }

        deviceBookActions.setBookPlaybackRate(targetLibraryItemId, resolvedRate);
      } finally {
        setDraftRate(null);
      }
    },
    [
      deviceBookActions,
      isTargetLoaded,
      playbackRateRangeMax,
      playbackRateRangeMin,
      targetLibraryItemId,
    ],
  );

  const animatedBadgeStyle = useAnimatedStyle(() => ({
    transform: [
      { scale: withTiming(isSliding ? 1.5 : 1, { duration: 220 }) },
      { translateY: withTiming(isSliding ? 4 : 0, { duration: 220 }) },
    ],
  }));

  return (
    <View
      style={{
        flex: 1,
        backgroundColor: themeColors.bg,
        paddingHorizontal: 20,
        paddingTop: 22,
        paddingBottom: Math.max(16, insets.bottom + 8),
        justifyContent: "space-between",
      }}
    >
      <View style={{ gap: 6 }}>
        <Text selectable style={{ fontSize: 24, fontWeight: "700", color: themeColors.text }}>
          Playback Rate
        </Text>
        <Text selectable style={{ fontSize: 13, color: themeColors.textMuted }}>
          Choose a preset speed or drag the slider.
        </Text>
      </View>

      <View
        style={{
          borderRadius: 20,
          borderCurve: "continuous",
          backgroundColor: themeColors.surface,
          borderWidth: 1,
          borderColor: themeColors.border,
          paddingHorizontal: 14,
          paddingVertical: 14,
          gap: 14,
          boxShadow: "0 12px 24px rgba(15, 23, 42, 0.08)",
        }}
      >
        <View
          style={{
            flexDirection: "row",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 8,
          }}
        >
          <View className="gap-2 justify-center items-center flex-row">
            <SymbolView name="hare" size={18} tintColor={themeColors.accent} />
            <Text selectable style={{ fontSize: 14, fontWeight: "600", color: themeColors.text }}>
              Audio Speed
            </Text>
          </View>
          <View style={{ alignItems: "flex-end", paddingRight: 16 }}>
            <Animated.View
              style={[
                animatedBadgeStyle,
                {
                  borderRadius: 10,
                  borderCurve: "continuous",
                  borderWidth: StyleSheet.hairlineWidth,
                  borderColor: themeColors.border,
                  backgroundColor: themeColors.accent,
                  paddingHorizontal: 12,
                  paddingVertical: 4,
                },
              ]}
            >
              <Text
                selectable
                style={{
                  color: themeColors.accentForeground,
                  fontSize: 20,
                  fontWeight: "700",
                  fontVariant: ["tabular-nums"],
                }}
              >
                {rate.toFixed(2)}x
              </Text>
            </Animated.View>
          </View>
        </View>

        <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 8 }}>
          {fixedRates.map((fixedRate) => {
            const isSelected = Math.abs(fixedRate - rate) < 0.0001;
            return (
              <Pressable
                key={fixedRate}
                accessibilityRole="button"
                accessibilityLabel={`Set playback rate to ${fixedRate.toFixed(2)}x`}
                disabled={!targetLibraryItemId}
                onPress={() => {
                  void commitRate(fixedRate);
                }}
                style={({ pressed }) => ({
                  borderRadius: 8,
                  borderCurve: "continuous",
                  paddingHorizontal: 10,
                  paddingVertical: 6,
                  borderWidth: StyleSheet.hairlineWidth,
                  borderColor: themeColors.border,
                  backgroundColor: isSelected ? themeColors.accent : themeColors.bg,
                  opacity: !targetLibraryItemId ? 0.5 : pressed ? 0.75 : 1,
                })}
              >
                <Text
                  selectable
                  style={{
                    fontSize: 14,
                    fontWeight: isSelected ? "700" : "500",
                    color: isSelected ? themeColors.accentForeground : themeColors.text,
                    fontVariant: ["tabular-nums"],
                  }}
                >
                  {fixedRate.toFixed(2)}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <Scrubber
          style={{ width: sliderWidth, alignSelf: "center" }}
          value={rate}
          minimumValue={playbackRateRangeMin}
          maximumValue={playbackRateRangeMax}
          step={RATE_STEP}
          disabled={!targetLibraryItemId}
          activeColor={themeColors.accent}
          inactiveColor={themeColors.border}
          disabledColor={themeColors.textMuted}
          bubbleLabel={`${rate.toFixed(2)}x`}
          bubbleBackgroundColor={themeColors.surface}
          bubbleTextColor={themeColors.text}
          bubbleBorderColor={themeColors.border}
          accessibilityLabel="Playback rate"
          accessibilityValueText={`${rate.toFixed(2)}x`}
          accessibilityStepBackward={RATE_STEP}
          accessibilityStepForward={RATE_STEP}
          onScrubStart={(value) => {
            setIsSliding(true);
            setDraftRate(normalizeRate(value, playbackRateRangeMin, playbackRateRangeMax));
          }}
          onScrubChange={(value) => {
            setDraftRate(normalizeRate(value, playbackRateRangeMin, playbackRateRangeMax));
          }}
          onScrubCommit={(value) => {
            setIsSliding(false);
            void commitRate(value);
          }}
          onScrubCancel={() => {
            setIsSliding(false);
            setDraftRate(null);
          }}
        />

        {!targetLibraryItemId ? (
          <Text
            selectable
            style={{ textAlign: "center", fontSize: 13, color: themeColors.textMuted }}
          >
            No active book found.
          </Text>
        ) : null}
      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Close playback rate sheet"
        onPress={() => router.back()}
        style={({ pressed }) => ({
          borderRadius: 999,
          borderCurve: "continuous",
          paddingVertical: 12,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: themeColors.accent,
          opacity: pressed ? 0.82 : 1,
        })}
      >
        <Text
          selectable
          style={{ color: themeColors.accentForeground, fontWeight: "700", fontSize: 15 }}
        >
          Close
        </Text>
      </Pressable>
    </View>
  );
};

export default function PlayerRateRoute() {
  return (
    <PlayerSheetTheme>
      <PlayerRateSheet />
    </PlayerSheetTheme>
  );
}
