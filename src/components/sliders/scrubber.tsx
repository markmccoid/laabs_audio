import { impactAsync, ImpactFeedbackStyle, selectionAsync } from "expo-haptics";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Text,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import {
  resolveStableReleaseValue,
  roundToStep,
} from "./stable-slider-release";

/**
 * Apple Music / Podcasts style scrubber: a thin track with no thumb that grows while touched.
 *
 * - Relative drag: touching never moves the value; only horizontal finger movement does.
 *   A tap without a drag does nothing.
 * - Fine Scrubbing: dragging the finger away from the track (vertically) slows the response
 *   in steps (full, half, quarter, fine).
 * - Commit on release only, with lift-off drift removed and the value rounded to `step`.
 */

export type ScrubRate = 1 | 0.5 | 0.25 | 0.125;

export const SCRUB_RATE_LABELS: Record<ScrubRate, string> = {
  1: "Hi-Speed Scrubbing",
  0.5: "Half-Speed Scrubbing",
  0.25: "Quarter-Speed Scrubbing",
  0.125: "Fine Scrubbing",
};

/** Vertical distance (pt) from the track at which each slower rate starts. */
const RATE_THRESHOLDS = [
  { distance: 150, rate: 0.125 },
  { distance: 100, rate: 0.25 },
  { distance: 50, rate: 0.5 },
] as const;

const TRACK_HEIGHT = 6;
const ACTIVE_TRACK_HEIGHT = 12;
const ACTIVE_SCALE_X = 1.03;
const TOUCH_HEIGHT = 36;
const COLLAPSE_DELAY_MS = 150;
const HISTORY_LENGTH = 24;
const SPRING = { damping: 18, stiffness: 260, mass: 0.6 };
/** Gap between the finger's touch point and the bottom of the scrub bubble. */
const BUBBLE_FINGER_GAP = 54;
const BUBBLE_SAFE_AREA_MARGIN = 4;

type Props = {
  value: number;
  /** Lowest value of the range. Defaults to 0. */
  minimumValue?: number;
  maximumValue: number;
  disabled?: boolean;
  /** Commit granularity in value units (e.g. 1000 for whole seconds when values are ms). */
  step?: number;
  /**
   * Fine Scrubbing: slow the response as the finger moves away from the track. Defaults to
   * true. Turn off for short ranges (volume, rate) where full speed is already precise.
   */
  fineScrubbing?: boolean;
  activeColor: string;
  inactiveColor: string;
  disabledColor?: string;
  style?: StyleProp<ViewStyle>;
  /** Optional 0..1 shared value driven while the track is touched, for animating labels. */
  activeProgress?: SharedValue<number>;
  /** Text shown in the bubble that floats above the finger while scrubbing. Omit for no bubble. */
  bubbleLabel?: string;
  bubbleBackgroundColor?: string;
  bubbleTextColor?: string;
  bubbleBorderColor?: string;
  onScrubStart?: (value: number) => void;
  /** Fires when the whole-`step` value or the Fine Scrubbing rate changes during a drag. */
  onScrubChange?: (value: number, rate: ScrubRate) => void;
  onScrubCommit: (value: number) => void;
  onScrubCancel?: () => void;
  accessibilityLabel?: string;
  accessibilityValueText?: string;
  accessibilityStepBackward?: number;
  accessibilityStepForward?: number;
};

const Scrubber = ({
  value,
  minimumValue = 0,
  maximumValue,
  disabled = false,
  step = 1000,
  fineScrubbing = true,
  activeColor,
  inactiveColor,
  disabledColor,
  style,
  activeProgress,
  onScrubStart,
  onScrubChange,
  onScrubCommit,
  onScrubCancel,
  accessibilityLabel,
  accessibilityValueText,
  accessibilityStepBackward = step * 15,
  accessibilityStepForward = step * 15,
  bubbleLabel,
  bubbleBackgroundColor = "rgba(28, 28, 30, 0.92)",
  bubbleTextColor = "#FFFFFF",
  bubbleBorderColor = "transparent",
}: Props) => {
  const min = minimumValue;
  const max = maximumValue > min ? maximumValue : min + 1;

  const position = useSharedValue(Math.min(Math.max(value, min), max));
  const minValue = useSharedValue(min);
  const maxValue = useSharedValue(max);
  const fineScrubbingEnabled = useSharedValue(fineScrubbing);
  const trackWidth = useSharedValue(0);
  const isScrubbing = useSharedValue(false);
  const touch = useSharedValue(0);
  const rate = useSharedValue<ScrubRate>(1);
  const atEdge = useSharedValue(0);
  const lastReportedStep = useSharedValue(-1);
  const lastTranslationX = useSharedValue(0);
  const historyTimes = useSharedValue<number[]>([]);
  const historyValues = useSharedValue<number[]>([]);
  const fingerX = useSharedValue(0);
  const fingerY = useSharedValue(TOUCH_HEIGHT / 2);
  const fingerAbsoluteY = useSharedValue(0);
  const safeTop = useSharedValue(0);
  const { top: safeAreaTop } = useSafeAreaInsets();
  useEffect(() => {
    safeTop.set(safeAreaTop);
  }, [safeAreaTop, safeTop]);
  const bubbleVisible = useSharedValue(0);
  const bubbleWidth = useSharedValue(0);
  const bubbleHeight = useSharedValue(0);
  const [bubbleRate, setBubbleRate] = useState<ScrubRate>(1);

  // Latest props for JS-side callbacks, so the gesture config stays stable.
  const latest = useRef({
    onScrubStart,
    onScrubChange,
    onScrubCommit,
    onScrubCancel,
    step,
    value,
  });
  useEffect(() => {
    latest.current = {
      onScrubStart,
      onScrubChange,
      onScrubCommit,
      onScrubCancel,
      step,
      value,
    };
  });

  useEffect(() => {
    minValue.set(min);
    maxValue.set(max);
  }, [min, max, minValue, maxValue]);

  useEffect(() => {
    fineScrubbingEnabled.set(fineScrubbing);
  }, [fineScrubbing, fineScrubbingEnabled]);

  // Follow the playing position unless the user is scrubbing.
  useEffect(() => {
    if (!isScrubbing.get()) {
      position.set(Math.min(Math.max(value, min), max));
    }
  }, [value, min, max, position, isScrubbing]);

  const handleStart = useCallback((startValue: number) => {
    setBubbleRate(1);
    latest.current.onScrubStart?.(startValue);
  }, []);

  const handleChange = useCallback((nextValue: number, nextRate: ScrubRate) => {
    setBubbleRate(nextRate);
    latest.current.onScrubChange?.(nextValue, nextRate);
  }, []);

  const handleRateHaptic = useCallback(() => {
    void selectionAsync();
  }, []);

  const handleEdgeHaptic = useCallback(() => {
    void impactAsync(ImpactFeedbackStyle.Light);
  }, []);

  const handleRelease = useCallback(
    (
      times: number[],
      values: number[],
      releaseValue: number,
      releaseAt: number,
      rangeMin: number,
      rangeMax: number,
    ) => {
      const samples = times.map((t, i) => ({ t, value: values[i] }));
      const stable = resolveStableReleaseValue(
        samples,
        releaseValue,
        releaseAt,
        rangeMax - rangeMin,
      );
      const committed = roundToStep(
        stable,
        latest.current.step,
        rangeMin,
        rangeMax,
      );
      position.set(committed);
      latest.current.onScrubCommit(committed);
      // Release control of the position only after the commit has updated the parent.
      isScrubbing.set(false);
    },
    [position, isScrubbing],
  );

  const handleCancel = useCallback(() => {
    position.set(
      Math.min(Math.max(latest.current.value, minValue.get()), maxValue.get()),
    );
    isScrubbing.set(false);
    latest.current.onScrubCancel?.();
  }, [position, isScrubbing, minValue, maxValue]);

  const setTouch = (active: boolean) => {
    "worklet";
    const target = active ? 1 : 0;
    const animation = active
      ? withSpring(target, SPRING)
      : withDelay(COLLAPSE_DELAY_MS, withTiming(target, { duration: 180 }));
    touch.set(animation);
    if (activeProgress) {
      activeProgress.set(
        active
          ? withSpring(target, SPRING)
          : withDelay(COLLAPSE_DELAY_MS, withTiming(target, { duration: 180 })),
      );
    }
  };

  const recordSample = (sampleValue: number) => {
    "worklet";
    const now = Date.now();
    const times = historyTimes.get();
    const values = historyValues.get();
    const keep = times.length >= HISTORY_LENGTH ? 1 : 0;
    historyTimes.set([...times.slice(keep), now]);
    historyValues.set([...values.slice(keep), sampleValue]);
  };

  const pan = usePanGesture({
    enabled: !disabled,
    activeOffsetX: [-3, 3],
    failOffsetY: [-12, 12],
    hitSlop: { top: 8, bottom: 8, left: 6, right: 6 },
    onBegin: (event) => {
      "worklet";
      fingerX.set(event.x);
      fingerY.set(event.y);
      fingerAbsoluteY.set(event.absoluteY);
      setTouch(true);
    },
    onActivate: () => {
      "worklet";
      isScrubbing.set(true);
      rate.set(1);
      atEdge.set(0);
      lastReportedStep.set(-1);
      // Measure movement from touch-down so the activation distance isn't lost.
      lastTranslationX.set(0);
      historyTimes.set([Date.now()]);
      historyValues.set([position.get()]);
      bubbleVisible.set(withTiming(1, { duration: 120 }));
      scheduleOnRN(handleStart, position.get());
    },
    onUpdate: (event) => {
      "worklet";
      fingerX.set(event.x);
      fingerY.set(event.y);
      fingerAbsoluteY.set(event.absoluteY);
      const width = trackWidth.get();
      if (width <= 0) return;

      // Fine Scrubbing: slower response the further the finger is from the track.
      const distance = Math.abs(event.translationY);
      let nextRate: ScrubRate = 1;
      if (fineScrubbingEnabled.get()) {
        for (const threshold of RATE_THRESHOLDS) {
          if (distance >= threshold.distance) {
            nextRate = threshold.rate;
            break;
          }
        }
      }
      const rateChanged = nextRate !== rate.get();
      if (rateChanged) {
        rate.set(nextRate);
        scheduleOnRN(handleRateHaptic);
      }

      const rangeMin = minValue.get();
      const rangeMax = maxValue.get();
      const deltaX = event.translationX - lastTranslationX.get();
      lastTranslationX.set(event.translationX);
      const unclamped =
        position.get() + deltaX * nextRate * ((rangeMax - rangeMin) / width);
      const next = Math.min(Math.max(unclamped, rangeMin), rangeMax);
      position.set(next);
      recordSample(next);

      const edge = next <= rangeMin ? -1 : next >= rangeMax ? 1 : 0;
      if (edge !== 0 && edge !== atEdge.get()) {
        scheduleOnRN(handleEdgeHaptic);
      }
      atEdge.set(edge);

      const stepIndex = Math.floor((next - rangeMin) / step);
      if (stepIndex !== lastReportedStep.get() || rateChanged) {
        lastReportedStep.set(stepIndex);
        scheduleOnRN(handleChange, next, nextRate);
      }
    },
    onDeactivate: (event) => {
      "worklet";
      if (event.canceled) {
        scheduleOnRN(handleCancel);
        return;
      }
      scheduleOnRN(
        handleRelease,
        historyTimes.get(),
        historyValues.get(),
        position.get(),
        Date.now(),
        minValue.get(),
        maxValue.get(),
      );
    },
    onFinalize: () => {
      "worklet";
      bubbleVisible.set(withTiming(0, { duration: 140 }));
      setTouch(false);
    },
  });

  const onLayout = useCallback(
    (event: LayoutChangeEvent) => {
      trackWidth.set(event.nativeEvent.layout.width);
    },
    [trackWidth],
  );

  const trackStyle = useAnimatedStyle(() => ({
    height: TRACK_HEIGHT + (ACTIVE_TRACK_HEIGHT - TRACK_HEIGHT) * touch.get(),
    borderRadius:
      (TRACK_HEIGHT + (ACTIVE_TRACK_HEIGHT - TRACK_HEIGHT) * touch.get()) / 2,
    transform: [{ scaleX: 1 + (ACTIVE_SCALE_X - 1) * touch.get() }],
  }));

  const fillStyle = useAnimatedStyle(() => ({
    width: `${((position.get() - minValue.get()) / (maxValue.get() - minValue.get())) * 100}%`,
  }));

  // The bubble rides above the finger: it follows it sideways (kept over the track) and
  // up or down with it (Fine Scrubbing works in either direction), stopping at the safe area.
  const bubbleStyle = useAnimatedStyle(() => {
    const visible = bubbleVisible.get();
    const width = bubbleWidth.get();
    const height = bubbleHeight.get();
    const maxX = Math.max(0, trackWidth.get() - width);
    const x = Math.min(Math.max(fingerX.get() - width / 2, 0), maxX);
    // Follow the finger up or down, but never above the top of the safe area.
    const lift = BUBBLE_FINGER_GAP + height;
    const minAbsoluteTop = safeTop.get() + BUBBLE_SAFE_AREA_MARGIN;
    const overshoot = Math.max(
      0,
      minAbsoluteTop - (fingerAbsoluteY.get() - lift),
    );
    const anchorY = fingerY.get() + overshoot;
    return {
      opacity: width > 0 ? visible : 0,
      transform: [
        { translateX: x },
        {
          translateY: anchorY - lift + (1 - visible) * 6,
        },
        { scale: 0.92 + 0.08 * visible },
      ],
    };
  });

  const onBubbleLayout = useCallback(
    (event: LayoutChangeEvent) => {
      bubbleWidth.set(event.nativeEvent.layout.width);
      bubbleHeight.set(event.nativeEvent.layout.height);
    },
    [bubbleWidth, bubbleHeight],
  );

  const fillColor = disabled ? (disabledColor ?? inactiveColor) : activeColor;

  return (
    <GestureDetector gesture={pan}>
      <View
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={accessibilityLabel}
        accessibilityValue={
          accessibilityValueText ? { text: accessibilityValueText } : undefined
        }
        accessibilityState={{ disabled }}
        accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
        onAccessibilityAction={(event) => {
          if (disabled) return;
          const delta =
            event.nativeEvent.actionName === "increment"
              ? accessibilityStepForward
              : -accessibilityStepBackward;
          onScrubCommit(roundToStep(value + delta, step, min, max));
        }}
        onLayout={onLayout}
        style={[
          { height: TOUCH_HEIGHT, justifyContent: "center", zIndex: 10 },
          style,
        ]}
      >
        <Animated.View
          style={[
            {
              width: "100%",
              overflow: "hidden",
              backgroundColor: inactiveColor,
            },
            trackStyle,
          ]}
        >
          <Animated.View
            style={[{ height: "100%", backgroundColor: fillColor }, fillStyle]}
          />
        </Animated.View>
        {bubbleLabel !== undefined ? (
          <Animated.View
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            onLayout={onBubbleLayout}
            style={[
              {
                position: "absolute",
                top: 0,
                left: 0,
                minWidth: 76,
                paddingHorizontal: 12,
                paddingVertical: 6,
                borderRadius: 14,
                borderCurve: "continuous",
                alignItems: "center",
                backgroundColor: bubbleBackgroundColor,
                borderWidth: 1,
                borderColor: bubbleBorderColor,
                boxShadow: "0 6px 18px rgba(0, 0, 0, 0.28)",
              },
              bubbleStyle,
            ]}
          >
            <Text
              style={{
                color: bubbleTextColor,
                fontSize: 17,
                fontWeight: "700",
                fontVariant: ["tabular-nums"],
              }}
            >
              {bubbleLabel}
            </Text>
            {bubbleRate < 1 ? (
              <Text
                numberOfLines={1}
                style={{ color: bubbleTextColor, opacity: 0.7, fontSize: 11 }}
              >
                {SCRUB_RATE_LABELS[bubbleRate]}
              </Text>
            ) : null}
          </Animated.View>
        ) : null}
      </View>
    </GestureDetector>
  );
};

export default Scrubber;
