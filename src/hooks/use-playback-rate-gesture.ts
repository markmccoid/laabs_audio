import { playerService, usePlaybackStore } from "@/player";
import { useBookPlaybackRate, useDeviceBooksActions } from "@/store/device-books-store";
import { useSettingsStore } from "@/store/settings-store";
import { useCallback, useEffect, useState } from "react";
import { Gesture } from "react-native-gesture-handler";
import { Easing, runOnJS, useSharedValue, withSpring, withTiming } from "react-native-reanimated";

const RETURN_SPRING = { damping: 26, stiffness: 260 };
// The bubble springs into place on press. Once the drag starts, the spring is cut short so
// only the finger moves the bubble.
const BUBBLE_POP_SPRING = { damping: 16, stiffness: 180 };
const BUBBLE_POP_SETTLE = { duration: 90, easing: Easing.out(Easing.quad) };
// Opacity and the release run on timings: a spring overshoots, which flickers the bubble
// while it is held and flashes it back in after it has faded.
const BUBBLE_FADE_IN = { duration: 200, easing: Easing.out(Easing.cubic) };
// Fades out faster than it returns, so it is gone before it gets home.
const BUBBLE_FADE_OUT = { duration: 300, easing: Easing.out(Easing.quad) };
const BUBBLE_RETURN = { duration: 420, easing: Easing.out(Easing.cubic) };

const DEFAULT_MIN_RATE = 0.25;
const DEFAULT_MAX_RATE = 4.0;
const RATE_STEP = 0.05;
const PIXELS_PER_STEP = 10;
const DEFAULT_LONG_PRESS_DELAY_MS = 250;
const AXIS_LOCK_THRESHOLD_PX = 8;
const RATE_EPSILON = 0.0001;

const clampRate = (value: number, minRate: number, maxRate: number) =>
  Math.max(minRate, Math.min(maxRate, value));
const roundToStep = (value: number) => Math.round(value / RATE_STEP) * RATE_STEP;
const normalizeRate = (value: number, minRate: number, maxRate: number) =>
  Number(clampRate(roundToStep(value), minRate, maxRate).toFixed(2));

const normalizeRateWorklet = (value: number, minRate: number, maxRate: number) => {
  "worklet";
  const clamped = Math.max(minRate, Math.min(maxRate, value));
  const roundedToStep = Math.round(clamped / RATE_STEP) * RATE_STEP;
  return Math.round(roundedToStep * 100) / 100;
};

type UsePlaybackRateGestureOptions = {
  libraryItemId?: string;
  longPressDelayMs?: number;
  gestureMode?: "vertical" | "main-player";
  minRate?: number;
  maxRate?: number;
  onGestureStart?: () => void;
  onGestureFinalize?: () => void;
};

export const usePlaybackRateGesture = ({
  libraryItemId,
  longPressDelayMs = DEFAULT_LONG_PRESS_DELAY_MS,
  gestureMode = "main-player",
  minRate = DEFAULT_MIN_RATE,
  maxRate = DEFAULT_MAX_RATE,
  onGestureStart,
  onGestureFinalize,
}: UsePlaybackRateGestureOptions = {}) => {
  const deviceBookActions = useDeviceBooksActions();
  const playbackRateRangeMin = useSettingsStore((state) => state.playbackRateRangeMin);
  const playbackRateRangeMax = useSettingsStore((state) => state.playbackRateRangeMax);
  const activeLibraryItemId = usePlaybackStore((state) => state.libraryItemId ?? undefined);
  const queueLength = usePlaybackStore((state) => state.queue.length);
  const playbackRate = usePlaybackStore((state) => state.rate);
  const targetLibraryItemId = libraryItemId ?? activeLibraryItemId;
  const storedRate = useBookPlaybackRate(targetLibraryItemId);
  const isTargetLoaded =
    Boolean(targetLibraryItemId) && targetLibraryItemId === activeLibraryItemId && queueLength > 0;
  const effectiveMinRate = Math.max(minRate, playbackRateRangeMin);
  const effectiveMaxRate = Math.min(maxRate, playbackRateRangeMax);
  const currentRate = normalizeRate(
    isTargetLoaded ? playbackRate : storedRate,
    effectiveMinRate,
    effectiveMaxRate,
  );

  const [displayRate, setDisplayRate] = useState(currentRate);

  const dragOffsetX = useSharedValue(0);
  const dragOffsetY = useSharedValue(0);
  const bubbleOffsetX = useSharedValue(0);
  const bubbleOffsetY = useSharedValue(0);
  const bubbleProgress = useSharedValue(0);
  const bubblePop = useSharedValue(0);
  const iconPressed = useSharedValue(0);
  const startRate = useSharedValue(currentRate);
  const pendingRate = useSharedValue(currentRate);
  const lockedAxis = useSharedValue<"none" | "x" | "y">("none");

  useEffect(() => {
    setDisplayRate(currentRate);
    startRate.value = currentRate;
    pendingRate.value = currentRate;
  }, [currentRate, pendingRate, startRate]);

  const commitRate = useCallback(
    async (nextRate: number) => {
      if (!targetLibraryItemId) return;

      const resolvedRate = normalizeRate(nextRate, effectiveMinRate, effectiveMaxRate);
      setDisplayRate(resolvedRate);

      if (isTargetLoaded) {
        await playerService.setRate(resolvedRate);
        return;
      }

      deviceBookActions.setBookPlaybackRate(targetLibraryItemId, resolvedRate);
    },
    [deviceBookActions, effectiveMaxRate, effectiveMinRate, isTargetLoaded, targetLibraryItemId],
  );

  const updateDisplayRate = useCallback((nextRate: number) => {
    setDisplayRate(normalizeRate(nextRate, effectiveMinRate, effectiveMaxRate));
  }, [effectiveMaxRate, effectiveMinRate]);

  const notifyGestureStart = useCallback(() => {
    onGestureStart?.();
  }, [onGestureStart]);

  const notifyGestureFinalize = useCallback(() => {
    onGestureFinalize?.();
  }, [onGestureFinalize]);

  const gesture = Gesture.Pan()
    .enabled(Boolean(targetLibraryItemId))
    .activateAfterLongPress(longPressDelayMs)
    .onStart(() => {
      startRate.value = normalizeRateWorklet(pendingRate.value, effectiveMinRate, effectiveMaxRate);
      pendingRate.value = startRate.value;
      lockedAxis.value = "none";
      dragOffsetX.value = 0;
      dragOffsetY.value = 0;
      bubbleOffsetX.value = 0;
      bubbleOffsetY.value = 0;
      iconPressed.value = 1;
      bubbleProgress.value = withTiming(1, BUBBLE_FADE_IN);
      bubblePop.value = withSpring(1, BUBBLE_POP_SPRING);
      runOnJS(notifyGestureStart)();
    })
    .onUpdate((event) => {
      let nextRate = startRate.value;

      if (gestureMode === "vertical") {
        dragOffsetX.value = 0;
        dragOffsetY.value = event.translationY;
        bubbleOffsetY.value = 0;
        nextRate = normalizeRateWorklet(
          startRate.value + (-event.translationY / PIXELS_PER_STEP) * RATE_STEP,
          effectiveMinRate,
          effectiveMaxRate,
        );
      } else {
        const absTranslationX = Math.abs(event.translationX);
        const absTranslationY = Math.abs(event.translationY);

        if (
          lockedAxis.value === "none" &&
          (absTranslationX >= AXIS_LOCK_THRESHOLD_PX || absTranslationY >= AXIS_LOCK_THRESHOLD_PX)
        ) {
          lockedAxis.value = absTranslationY >= absTranslationX ? "y" : "x";
          bubblePop.value = withTiming(1, BUBBLE_POP_SETTLE);
        }

        if (lockedAxis.value === "y") {
          dragOffsetX.value = 0;
          dragOffsetY.value = event.translationY;
          bubbleOffsetX.value = 0;
          bubbleOffsetY.value = Math.min(0, event.translationY);
          nextRate = normalizeRateWorklet(
            startRate.value + Math.max(0, -event.translationY / PIXELS_PER_STEP) * RATE_STEP,
            effectiveMinRate,
            effectiveMaxRate,
          );
        } else if (lockedAxis.value === "x") {
          dragOffsetX.value = event.translationX;
          dragOffsetY.value = 0;
          bubbleOffsetX.value = Math.min(0, event.translationX);
          bubbleOffsetY.value = 0;
          nextRate = normalizeRateWorklet(
            startRate.value - Math.max(0, -event.translationX / PIXELS_PER_STEP) * RATE_STEP,
            effectiveMinRate,
            effectiveMaxRate,
          );
        } else {
          dragOffsetX.value = 0;
          dragOffsetY.value = 0;
          bubbleOffsetY.value = 0;
        }
      }

      pendingRate.value = nextRate;
      runOnJS(updateDisplayRate)(nextRate);
    })
    .onEnd(() => {
      if (Math.abs(pendingRate.value - startRate.value) < RATE_EPSILON) return;
      runOnJS(commitRate)(pendingRate.value);
    })
    .onFinalize(() => {
      lockedAxis.value = "none";
      iconPressed.value = 0;
      bubbleProgress.value = withTiming(0, BUBBLE_FADE_OUT);
      bubblePop.value = withTiming(0, BUBBLE_FADE_OUT);
      // ~0.8 damping ratio: one small settle instead of a wobble back into place.
      dragOffsetX.value = withSpring(0, RETURN_SPRING);
      dragOffsetY.value = withSpring(0, RETURN_SPRING);
      bubbleOffsetX.value = withTiming(0, BUBBLE_RETURN);
      bubbleOffsetY.value = withTiming(0, BUBBLE_RETURN);
      runOnJS(notifyGestureFinalize)();
    });

  return {
    displayRate,
    dragOffsetX,
    dragOffsetY,
    bubbleOffsetX,
    bubbleOffsetY,
    bubblePop,
    bubbleProgress,
    iconPressed,
    gesture,
    gestureMode,
    isTargetLoaded,
    targetLibraryItemId,
  };
};
