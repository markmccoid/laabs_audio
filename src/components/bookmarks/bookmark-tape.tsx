import {
  clampWindowStart,
  resolveEdgeAutoScroll,
  resolveFineScrubRate,
  resolveTickSteps,
  MAX_CLIP_SECONDS,
  MIN_CLIP_SECONDS,
  type BookmarkSheetKind,
  type TrimWindow,
} from "@/bookmarks/bookmark-sheet-model";
import { impactAsync, ImpactFeedbackStyle, selectionAsync } from "expo-haptics";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Text, TextInput, View, type LayoutChangeEvent } from "react-native";
import {
  GestureDetector,
  useCompetingGestures,
  usePanGesture,
  useTapGesture,
} from "react-native-gesture-handler";
import Animated, {
  useAnimatedProps,
  useAnimatedStyle,
  useFrameCallback,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

/**
 * The Tape: a zoomable Trim Window over the media with direct-manipulation handles.
 *
 * - Point: one pin. Clip: an IN bracket and an OUT bracket.
 * - Drag a handle to move it (relative drag, like the Chapter Scrubber); drag the finger
 *   away from the tape for Fine Scrubbing. Hold a handle near either edge and the window
 *   scrolls with it.
 * - Drag the empty tape to pan; tap it to set the playhead there.
 * - The playhead (red) rises above the track to a dot; drag the dot to move it.
 *
 * Everything that moves per frame lives on the UI thread; React only hears whole-second
 * changes and the final release.
 */

export type TapeEdge = "start" | "end" | "pin";

export type BookmarkTapeColors = {
  text: string;
  textMuted: string;
  border: string;
  surface: string;
  bg: string;
  accent: string;
  outHandle: string;
  listening: string;
  playhead: string;
};

type Props = {
  kind: BookmarkSheetKind;
  startSeconds: number;
  endSeconds: number;
  durationSeconds: number;
  window: TrimWindow;
  /** Bumped by the owner on every committed range, so a snapped release re-syncs. */
  rangeVersion: number;
  playheadSeconds: number | null;
  listeningSeconds: number | null;
  chapterStartsSeconds: readonly number[];
  disabled?: boolean;
  colors: BookmarkTapeColors;
  onWindowChange: (window: TrimWindow) => void;
  onDragStart: (edge: TapeEdge) => void;
  onDragChange: (edge: TapeEdge, startSeconds: number, endSeconds: number, rate: number) => void;
  onDragEnd: (edge: TapeEdge, startSeconds: number, endSeconds: number) => void;
  onTapSeconds: (seconds: number) => void;
  /** The playhead dot was dragged and released here. */
  onPlayheadMove: (seconds: number) => void;
  /** Whole-second updates while the playhead dot is being dragged (for a live readout). */
  onPlayheadDrag?: (seconds: number) => void;
};

const RULER_HEIGHT = 20;
const TRACK_HEIGHT = 72;
const HANDLE_HIT_SLOP = 26;
const MAJOR_TICK_POOL = 8;
const MINOR_TICK_POOL = 40;
const WINDOW_ANIMATION = { duration: 220 };

const TARGET_NONE = 0;
const TARGET_WINDOW = 1;
const TARGET_START = 2;
const TARGET_END = 3;
const TARGET_PIN = 4;
const TARGET_PLAYHEAD = 5;
const PLAYHEAD_DOT_SIZE = 12;
const PLAYHEAD_HIT_SLOP = 24;

const AnimatedTextInput = Animated.createAnimatedComponent(TextInput);

const formatTickLabel = (seconds: number) => {
  "worklet";
  const total = Math.max(0, Math.round(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const pad = (value: number) => (value < 10 ? `0${value}` : `${value}`);
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(secs)}` : `${minutes}:${pad(secs)}`;
};

const toX = (seconds: number, windowStart: number, span: number, width: number) => {
  "worklet";
  return span > 0 ? ((seconds - windowStart) / span) * width : 0;
};

const Tick = ({
  index,
  major,
  windowStart,
  span,
  width,
  duration,
  color,
  labelColor,
}: {
  index: number;
  major: boolean;
  windowStart: SharedValue<number>;
  span: SharedValue<number>;
  width: SharedValue<number>;
  duration: SharedValue<number>;
  color: string;
  labelColor: string;
}) => {
  const tickTime = () => {
    "worklet";
    const steps = resolveTickSteps(span.get());
    const step = major ? steps.major : steps.minor;
    const first = Math.floor(windowStart.get() / step) * step;
    return { time: first + index * step, steps };
  };
  const style = useAnimatedStyle(() => {
    const { time, steps } = tickTime();
    const inWindow =
      time >= windowStart.get() - 0.001 &&
      time <= windowStart.get() + span.get() + 0.001 &&
      time >= 0 &&
      time <= duration.get();
    // Minor ticks hide under the majors.
    const onMajor = !major && Math.abs(time / steps.major - Math.round(time / steps.major)) < 1e-6;
    return {
      opacity: inWindow && !onMajor ? 1 : 0,
      transform: [{ translateX: toX(time, windowStart.get(), span.get(), width.get()) }],
    };
  });
  const labelProps = useAnimatedProps(() => {
    const { time } = tickTime();
    return { text: formatTickLabel(time), defaultValue: formatTickLabel(time) } as never;
  });
  return (
    <Animated.View
      pointerEvents="none"
      style={[{ position: "absolute", left: 0, top: 0, bottom: 0, width: 1 }, style]}
    >
      {major ? (
        <AnimatedTextInput
          editable={false}
          underlineColorAndroid="transparent"
          animatedProps={labelProps}
          style={{
            position: "absolute",
            top: 0,
            left: 3,
            width: 64,
            padding: 0,
            color: labelColor,
            fontSize: 10,
            fontWeight: "600",
            fontVariant: ["tabular-nums"],
          }}
        />
      ) : null}
      <View
        style={{
          position: "absolute",
          left: 0,
          width: 1,
          top: major ? 14 : RULER_HEIGHT - 4,
          height: major ? RULER_HEIGHT - 14 + TRACK_HEIGHT : 6,
          backgroundColor: color,
          opacity: major ? 0.55 : 0.7,
        }}
      />
    </Animated.View>
  );
};

const MarkerLine = ({
  seconds,
  windowStart,
  span,
  width,
  color,
  thickness = 2,
  top = RULER_HEIGHT,
}: {
  seconds: SharedValue<number>;
  windowStart: SharedValue<number>;
  span: SharedValue<number>;
  width: SharedValue<number>;
  color: string;
  thickness?: number;
  top?: number;
}) => {
  const style = useAnimatedStyle(() => {
    const x = toX(seconds.get(), windowStart.get(), span.get(), width.get());
    const visible = seconds.get() >= 0 && x >= -2 && x <= width.get() + 2;
    return { opacity: visible ? 1 : 0, transform: [{ translateX: x - thickness / 2 }] };
  });
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        { position: "absolute", left: 0, top, bottom: 0, width: thickness, backgroundColor: color },
        style,
      ]}
    />
  );
};

export const BookmarkTape = ({
  kind,
  startSeconds,
  endSeconds,
  durationSeconds,
  window,
  rangeVersion,
  playheadSeconds,
  listeningSeconds,
  chapterStartsSeconds,
  disabled = false,
  colors,
  onWindowChange,
  onDragStart,
  onDragChange,
  onDragEnd,
  onTapSeconds,
  onPlayheadMove,
  onPlayheadDrag,
}: Props) => {
  const width = useSharedValue(0);
  const windowStart = useSharedValue(window.startSeconds);
  const span = useSharedValue(window.spanSeconds);
  const duration = useSharedValue(durationSeconds);
  const start = useSharedValue(startSeconds);
  const end = useSharedValue(endSeconds);
  const isClip = useSharedValue(kind === "clip" ? 1 : 0);
  const playhead = useSharedValue(playheadSeconds ?? -1);
  const listening = useSharedValue(listeningSeconds ?? -1);
  const target = useSharedValue(TARGET_NONE);
  const dragging = useSharedValue(false);
  const panOrigin = useSharedValue(0);
  const lastTranslationX = useSharedValue(0);
  const lastDirection = useSharedValue(0);
  const travel = useSharedValue(0);
  const lastReportedSecond = useSharedValue(-1);
  const lastRate = useSharedValue(1);
  const [dragBubble, setDragBubble] = useState<{
    edge: TapeEdge;
    seconds: number;
    rate: number;
  } | null>(null);

  const latest = useRef({ onWindowChange, onDragStart, onDragChange, onDragEnd, onTapSeconds, onPlayheadMove, onPlayheadDrag });
  useEffect(() => {
    latest.current = { onWindowChange, onDragStart, onDragChange, onDragEnd, onTapSeconds, onPlayheadMove, onPlayheadDrag };
  });

  // Props → UI thread (never while a finger owns the value).
  useEffect(() => {
    duration.set(durationSeconds);
  }, [duration, durationSeconds]);
  useEffect(() => {
    isClip.set(kind === "clip" ? 1 : 0);
  }, [isClip, kind]);
  useEffect(() => {
    if (dragging.get()) return;
    start.set(startSeconds);
    end.set(endSeconds);
  }, [dragging, end, endSeconds, start, startSeconds, rangeVersion]);
  useEffect(() => {
    if (dragging.get() && target.get() === TARGET_PLAYHEAD) return;
    playhead.set(playheadSeconds ?? -1);
  }, [dragging, playhead, playheadSeconds, target]);
  useEffect(() => {
    listening.set(listeningSeconds ?? -1);
  }, [listening, listeningSeconds]);
  useEffect(() => {
    if (dragging.get() && target.get() === TARGET_WINDOW) return;
    if (Math.abs(windowStart.get() - window.startSeconds) > 0.001) {
      windowStart.set(withTiming(window.startSeconds, WINDOW_ANIMATION));
    }
    if (Math.abs(span.get() - window.spanSeconds) > 0.001) {
      span.set(withTiming(window.spanSeconds, WINDOW_ANIMATION));
    }
  }, [dragging, span, target, window.spanSeconds, window.startSeconds, windowStart]);

  // The playhead has no bubble: the sheet shows its position in a live readout.
  const handlePlayheadChange = useCallback((seconds: number) => {
    latest.current.onPlayheadDrag?.(seconds);
  }, []);
  const handlePlayheadEnd = useCallback((seconds: number, nextWindowStart: number, nextSpan: number) => {
    latest.current.onWindowChange({ startSeconds: nextWindowStart, spanSeconds: nextSpan });
    latest.current.onPlayheadMove(seconds);
  }, []);
  const handleDragStart = useCallback((edge: TapeEdge) => {
    void selectionAsync().catch(() => undefined);
    latest.current.onDragStart(edge);
  }, []);
  const handleDragChange = useCallback(
    (edge: TapeEdge, nextStart: number, nextEnd: number, rate: number) => {
      setDragBubble({ edge, seconds: edge === "end" ? Math.ceil(nextEnd) : Math.floor(nextStart), rate });
      latest.current.onDragChange(edge, nextStart, nextEnd, rate);
    },
    [],
  );
  const handleRateHaptic = useCallback(() => {
    void selectionAsync().catch(() => undefined);
  }, []);
  const handleDragEnd = useCallback(
    (edge: TapeEdge, nextStart: number, nextEnd: number, nextWindowStart: number, nextSpan: number) => {
      setDragBubble(null);
      latest.current.onWindowChange({ startSeconds: nextWindowStart, spanSeconds: nextSpan });
      latest.current.onDragEnd(edge, nextStart, nextEnd);
    },
    [],
  );
  const handleWindowEnd = useCallback((nextWindowStart: number, nextSpan: number) => {
    latest.current.onWindowChange({ startSeconds: nextWindowStart, spanSeconds: nextSpan });
  }, []);
  const handleTap = useCallback((seconds: number) => {
    void impactAsync(ImpactFeedbackStyle.Light).catch(() => undefined);
    latest.current.onTapSeconds(seconds);
  }, []);

  const edgeForTarget = (value: number): TapeEdge => {
    "worklet";
    return value === TARGET_START ? "start" : value === TARGET_END ? "end" : "pin";
  };

  /** The value the finger is moving. */
  const valueOfTarget = (current: number) => {
    "worklet";
    return current === TARGET_END ? end.get() : current === TARGET_PLAYHEAD ? playhead.get() : start.get();
  };

  /** Move the dragged handle by `deltaSeconds`, inside the clip rules. */
  const moveHandle = (deltaSeconds: number) => {
    "worklet";
    const current = target.get();
    const total = duration.get();
    if (current === TARGET_PLAYHEAD) {
      playhead.set(Math.min(Math.max(playhead.get() + deltaSeconds, 0), total));
    } else if (current === TARGET_PIN) {
      start.set(Math.min(Math.max(start.get() + deltaSeconds, 0), total));
      end.set(start.get());
    } else if (current === TARGET_START) {
      const min = Math.max(0, end.get() - MAX_CLIP_SECONDS);
      const max = Math.max(0, end.get() - MIN_CLIP_SECONDS);
      start.set(Math.min(Math.max(start.get() + deltaSeconds, min), max));
    } else if (current === TARGET_END) {
      const min = Math.min(total, start.get() + MIN_CLIP_SECONDS);
      const max = Math.min(total, start.get() + MAX_CLIP_SECONDS);
      end.set(Math.min(Math.max(end.get() + deltaSeconds, min), max));
    }
  };

  const reportHandle = () => {
    "worklet";
    const current = target.get();
    const value = valueOfTarget(current);
    if (current === TARGET_PLAYHEAD) {
      const rounded = Math.round(value);
      if (rounded !== lastReportedSecond.get()) {
        lastReportedSecond.set(rounded);
        scheduleOnRN(handlePlayheadChange, rounded);
      }
      return;
    }
    const second = current === TARGET_END ? Math.ceil(value) : Math.floor(value);
    if (second !== lastReportedSecond.get()) {
      lastReportedSecond.set(second);
      scheduleOnRN(handleDragChange, edgeForTarget(current), start.get(), end.get(), lastRate.get());
    }
  };

  // Edge auto-scroll: while a handle is held in an edge zone, the window keeps moving
  // (in the direction the finger last moved) and carries the handle with it.
  const autoScroll = useFrameCallback((frame) => {
    "worklet";
    const current = target.get();
    if (!dragging.get() || current === TARGET_WINDOW || current === TARGET_NONE) return;
    if (travel.get() < 8) return;
    const value = valueOfTarget(current);
    const x = toX(value, windowStart.get(), span.get(), width.get());
    const speed = resolveEdgeAutoScroll(x, width.get());
    if (speed === 0 || Math.sign(speed) !== lastDirection.get()) return;
    const dt = Math.min(0.05, (frame.timeSincePreviousFrame ?? 16) / 1000);
    const previous = windowStart.get();
    const next = clampWindowStart(previous + speed * span.get() * 0.9 * dt, span.get(), duration.get());
    if (next === previous) return;
    windowStart.set(next);
    moveHandle(next - previous);
    reportHandle();
  }, false);

  const setAutoScrollActive = useCallback(
    (active: boolean) => autoScroll.setActive(active),
    [autoScroll],
  );

  const pan = usePanGesture({
    enabled: !disabled,
    activeOffsetX: [-4, 4],
    failOffsetY: [-14, 14],
    onBegin: (event) => {
      "worklet";
      const w = width.get();
      const ws = windowStart.get();
      const sp = span.get();
      const x = event.x;
      // The playhead dot lives in the ruler, above the brackets' reach.
      const playheadX = toX(playhead.get(), ws, sp, w);
      if (playhead.get() >= 0 && event.y <= RULER_HEIGHT + 6 && Math.abs(x - playheadX) <= PLAYHEAD_HIT_SLOP) {
        target.set(TARGET_PLAYHEAD);
      } else if (isClip.get() === 1) {
        const inX = toX(start.get(), ws, sp, w);
        const outX = toX(end.get(), ws, sp, w);
        const inDistance = Math.abs(x - inX);
        const outDistance = Math.abs(x - outX);
        if (inDistance <= HANDLE_HIT_SLOP && outDistance <= HANDLE_HIT_SLOP) {
          // Handles overlap at wide zoom: pick by the side of their midpoint.
          target.set(x < (inX + outX) / 2 ? TARGET_START : TARGET_END);
        } else if (inDistance <= HANDLE_HIT_SLOP) {
          target.set(TARGET_START);
        } else if (outDistance <= HANDLE_HIT_SLOP) {
          target.set(TARGET_END);
        } else {
          target.set(TARGET_WINDOW);
        }
      } else {
        const pinX = toX(start.get(), ws, sp, w);
        target.set(Math.abs(x - pinX) <= HANDLE_HIT_SLOP ? TARGET_PIN : TARGET_WINDOW);
      }
    },
    onActivate: () => {
      "worklet";
      dragging.set(true);
      panOrigin.set(windowStart.get());
      lastTranslationX.set(0);
      lastDirection.set(0);
      travel.set(0);
      lastRate.set(1);
      lastReportedSecond.set(-1);
      const current = target.get();
      if (current !== TARGET_WINDOW) {
        if (current !== TARGET_PLAYHEAD) scheduleOnRN(handleDragStart, edgeForTarget(current));
        scheduleOnRN(setAutoScrollActive, true);
        reportHandle();
      }
    },
    onUpdate: (event) => {
      "worklet";
      const w = width.get();
      if (w <= 0) return;
      const current = target.get();
      if (current === TARGET_WINDOW) {
        windowStart.set(
          clampWindowStart(
            panOrigin.get() - (event.translationX / w) * span.get(),
            span.get(),
            duration.get(),
          ),
        );
        return;
      }
      const rate = resolveFineScrubRate(event.translationY);
      if (rate !== lastRate.get()) {
        lastRate.set(rate);
        scheduleOnRN(handleRateHaptic);
        lastReportedSecond.set(-1);
      }
      const deltaX = event.translationX - lastTranslationX.get();
      lastTranslationX.set(event.translationX);
      if (deltaX !== 0) lastDirection.set(Math.sign(deltaX));
      travel.set(travel.get() + Math.abs(deltaX));
      moveHandle((deltaX / w) * span.get() * rate);
      reportHandle();
    },
    onFinalize: () => {
      "worklet";
      const current = target.get();
      const wasDragging = dragging.get();
      dragging.set(false);
      target.set(TARGET_NONE);
      if (!wasDragging) return;
      if (current === TARGET_WINDOW) {
        scheduleOnRN(handleWindowEnd, windowStart.get(), span.get());
      } else if (current === TARGET_PLAYHEAD) {
        scheduleOnRN(setAutoScrollActive, false);
        const seconds = Math.round(playhead.get());
        playhead.set(seconds);
        scheduleOnRN(handlePlayheadEnd, seconds, windowStart.get(), span.get());
      } else if (current !== TARGET_NONE) {
        scheduleOnRN(setAutoScrollActive, false);
        scheduleOnRN(
          handleDragEnd,
          edgeForTarget(current),
          start.get(),
          end.get(),
          windowStart.get(),
          span.get(),
        );
      }
    },
  });

  const tap = useTapGesture({
    enabled: !disabled,
    maxDistance: 10,
    onActivate: (event) => {
      "worklet";
      const w = width.get();
      if (w <= 0) return;
      const seconds = windowStart.get() + (event.x / w) * span.get();
      scheduleOnRN(handleTap, Math.min(Math.max(seconds, 0), duration.get()));
    },
  });

  const tapeGesture = useCompetingGestures(pan, tap);

  const onTapeLayout = useCallback(
    (event: LayoutChangeEvent) => width.set(event.nativeEvent.layout.width),
    [width],
  );
  // --- Animated styles -----------------------------------------------------

  const clipFillStyle = useAnimatedStyle(() => {
    const w = width.get();
    const left = toX(start.get(), windowStart.get(), span.get(), w);
    const right = toX(end.get(), windowStart.get(), span.get(), w);
    return {
      opacity: isClip.get(),
      transform: [{ translateX: left }],
      width: Math.max(0, right - left),
    };
  });
  const inHandleStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: toX(start.get(), windowStart.get(), span.get(), width.get()) - 14 }],
  }));
  const outHandleStyle = useAnimatedStyle(() => ({
    opacity: isClip.get(),
    transform: [{ translateX: toX(end.get(), windowStart.get(), span.get(), width.get()) - 14 }],
  }));
  const bubbleStyle = useAnimatedStyle(() => {
    const value = valueOfTarget(target.get());
    const x = toX(value, windowStart.get(), span.get(), width.get());
    return { transform: [{ translateX: Math.min(Math.max(x - 60, 0), Math.max(0, width.get() - 120)) }] };
  });

  // Chapter boundaries: only those near the window are rendered.
  const nearbyChapterStarts = useMemo(() => {
    const from = window.startSeconds - window.spanSeconds * 2;
    const to = window.startSeconds + window.spanSeconds * 3;
    return chapterStartsSeconds.filter((seconds) => seconds > 0 && seconds >= from && seconds <= to).slice(0, 40);
  }, [chapterStartsSeconds, window.spanSeconds, window.startSeconds]);

  const rateLabel =
    dragBubble && dragBubble.rate < 1
      ? dragBubble.rate === 0.5
        ? "Half speed"
        : dragBubble.rate === 0.25
          ? "Quarter speed"
          : "Fine"
      : null;

  return (
    <View style={{ gap: 8 }}>
      <GestureDetector gesture={tapeGesture}>
        <View
          onLayout={onTapeLayout}
          accessibilityLabel={
            kind === "clip" ? "Clip timeline. Drag the brackets to trim." : "Bookmark timeline. Drag the pin to move it."
          }
          style={{
            height: RULER_HEIGHT + TRACK_HEIGHT,
            borderRadius: 12,
            borderCurve: "continuous",
            borderWidth: 1,
            borderColor: colors.border,
            backgroundColor: colors.bg,
            overflow: "hidden",
            opacity: disabled ? 0.5 : 1,
          }}
        >
          <View
            pointerEvents="none"
            style={{
              position: "absolute",
              left: 0,
              right: 0,
              top: RULER_HEIGHT,
              height: 1,
              backgroundColor: colors.border,
            }}
          />
          {Array.from({ length: MINOR_TICK_POOL }, (_, index) => (
            <Tick
              key={`minor-${index}`}
              index={index}
              major={false}
              windowStart={windowStart}
              span={span}
              width={width}
              duration={duration}
              color={colors.textMuted}
              labelColor={colors.textMuted}
            />
          ))}
          {Array.from({ length: MAJOR_TICK_POOL }, (_, index) => (
            <Tick
              key={`major-${index}`}
              index={index}
              major
              windowStart={windowStart}
              span={span}
              width={width}
              duration={duration}
              color={colors.border}
              labelColor={colors.textMuted}
            />
          ))}
          {nearbyChapterStarts.map((seconds) => (
            <ChapterMark
              key={`chapter-${seconds}`}
              seconds={seconds}
              windowStart={windowStart}
              span={span}
              width={width}
              color={colors.textMuted}
            />
          ))}

          <Animated.View
            pointerEvents="none"
            style={[
              {
                position: "absolute",
                left: 0,
                top: RULER_HEIGHT,
                bottom: 0,
                backgroundColor: colors.accent,
                opacity: 0.18,
              },
              clipFillStyle,
            ]}
          />

          <MarkerLine
            seconds={listening}
            windowStart={windowStart}
            span={span}
            width={width}
            color={colors.listening}
            thickness={2}
          />
          <PlayheadMarker seconds={playhead} windowStart={windowStart} span={span} width={width} color={colors.playhead} />

          {/* IN bracket (or the pin) */}
          <Animated.View
            pointerEvents="none"
            style={[{ position: "absolute", left: 0, top: RULER_HEIGHT - 2, bottom: 0, width: 28 }, inHandleStyle]}
          >
            {kind === "clip" ? (
              <BracketShape color={colors.accent} side="in" />
            ) : (
              <PinShape color={colors.accent} />
            )}
          </Animated.View>
          {kind === "clip" ? (
            <Animated.View
              pointerEvents="none"
              style={[{ position: "absolute", left: 0, top: RULER_HEIGHT - 2, bottom: 0, width: 28 }, outHandleStyle]}
            >
              <BracketShape color={colors.outHandle} side="out" />
            </Animated.View>
          ) : null}
        </View>
      </GestureDetector>

      {dragBubble ? (
        <Animated.View
          pointerEvents="none"
          style={[
            {
              position: "absolute",
              left: 0,
              top: -30,
              width: 120,
              alignItems: "center",
            },
            bubbleStyle,
          ]}
        >
          <View
            style={{
              borderRadius: 10,
              borderCurve: "continuous",
              paddingHorizontal: 10,
              paddingVertical: 4,
              backgroundColor: colors.text,
              alignItems: "center",
            }}
          >
            <Text
              style={{
                color: colors.surface,
                fontSize: 13,
                fontWeight: "700",
                fontVariant: ["tabular-nums"],
              }}
            >
              {formatTickLabel(dragBubble.seconds)}
              {rateLabel ? ` · ${rateLabel}` : ""}
            </Text>
          </View>
        </Animated.View>
      ) : null}
    </View>
  );
};

/** The playhead: a line through the track that rises into the ruler to a draggable dot. */
const PlayheadMarker = ({
  seconds,
  windowStart,
  span,
  width,
  color,
}: {
  seconds: SharedValue<number>;
  windowStart: SharedValue<number>;
  span: SharedValue<number>;
  width: SharedValue<number>;
  color: string;
}) => {
  const style = useAnimatedStyle(() => {
    const x = toX(seconds.get(), windowStart.get(), span.get(), width.get());
    const visible = seconds.get() >= 0 && x >= -PLAYHEAD_DOT_SIZE && x <= width.get() + PLAYHEAD_DOT_SIZE;
    return { opacity: visible ? 1 : 0, transform: [{ translateX: x - PLAYHEAD_DOT_SIZE / 2 }] };
  });
  return (
    <Animated.View
      pointerEvents="none"
      style={[{ position: "absolute", left: 0, top: 2, bottom: 0, width: PLAYHEAD_DOT_SIZE, alignItems: "center" }, style]}
    >
      <View style={{ position: "absolute", top: PLAYHEAD_DOT_SIZE / 2, bottom: 0, width: 2, backgroundColor: color }} />
      <View
        style={{
          width: PLAYHEAD_DOT_SIZE,
          height: PLAYHEAD_DOT_SIZE,
          borderRadius: PLAYHEAD_DOT_SIZE / 2,
          backgroundColor: color,
          borderWidth: 2,
          borderColor: "rgba(255,255,255,0.9)",
        }}
      />
    </Animated.View>
  );
};

const ChapterMark = ({
  seconds,
  windowStart,
  span,
  width,
  color,
}: {
  seconds: number;
  windowStart: SharedValue<number>;
  span: SharedValue<number>;
  width: SharedValue<number>;
  color: string;
}) => {
  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: toX(seconds, windowStart.get(), span.get(), width.get()) }],
  }));
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        {
          position: "absolute",
          left: 0,
          top: RULER_HEIGHT,
          bottom: 0,
          width: 0,
          borderLeftWidth: 1,
          borderStyle: "dashed",
          borderColor: color,
          opacity: 0.6,
        },
        style,
      ]}
    />
  );
};

const BracketShape = ({ color, side }: { color: string; side: "in" | "out" }) => (
  <View style={{ flex: 1, alignItems: "center" }}>
    <View style={{ position: "absolute", top: 0, bottom: 0, left: 13, width: 3, backgroundColor: color }} />
    <View
      style={{
        position: "absolute",
        top: 0,
        left: side === "in" ? 13 : 4,
        width: 11,
        height: 3,
        backgroundColor: color,
      }}
    />
    <View
      style={{
        position: "absolute",
        bottom: 0,
        left: side === "in" ? 13 : 4,
        width: 11,
        height: 3,
        backgroundColor: color,
      }}
    />
    <View
      style={{
        position: "absolute",
        top: 24,
        left: 7,
        width: 15,
        height: 26,
        borderRadius: 5,
        borderCurve: "continuous",
        backgroundColor: color,
        alignItems: "center",
        justifyContent: "center",
        gap: 3,
      }}
    >
      <View style={{ width: 7, height: 1.5, backgroundColor: "rgba(255,255,255,0.8)" }} />
      <View style={{ width: 7, height: 1.5, backgroundColor: "rgba(255,255,255,0.8)" }} />
      <View style={{ width: 7, height: 1.5, backgroundColor: "rgba(255,255,255,0.8)" }} />
    </View>
  </View>
);

const PinShape = ({ color }: { color: string }) => (
  <View style={{ flex: 1 }}>
    <View style={{ position: "absolute", top: 0, bottom: 0, left: 13, width: 3, backgroundColor: color }} />
    <View
      style={{
        position: "absolute",
        top: 2,
        left: 5,
        width: 19,
        height: 19,
        borderRadius: 10,
        backgroundColor: color,
        borderWidth: 3,
        borderColor: "rgba(255,255,255,0.85)",
      }}
    />
  </View>
);
