import {
  clampWindowStart,
  resolveEdgeAutoScroll,
  resolveEdgeBounds,
  resolveFineScrubRate,
  resolvePinchWindow,
  resolveTickSteps,
  type BookmarkSheetKind,
  type TrimWindow,
} from "@/bookmarks/bookmark-sheet-model";
import { impactAsync, ImpactFeedbackStyle, selectionAsync } from "expo-haptics";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Text, View, type LayoutChangeEvent } from "react-native";
import {
  GestureDetector,
  useCompetingGestures,
  usePanGesture,
  usePinchGesture,
  useSimultaneousGestures,
  useTapGesture,
} from "react-native-gesture-handler";
import Animated, {
  useAnimatedReaction,
  useAnimatedStyle,
  useFrameCallback,
  useSharedValue,
  withSpring,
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
 * - Clip: drag the grip under the clip (which shows its length) to move the whole clip.
 * - Drag the empty tape to pan; tap it to set the playhead there.
 * - Pinch anywhere to zoom (any span, no preset snapping); moving both fingers pans too.
 *   A pinch that lands mid-drag cancels the drag and puts the handle back.
 * - The playhead (red) rises above the track to a dot; drag the dot to move it. Touching
 *   the dot engages it (haptic + the dot and the sheet's readout spring larger).
 *
 * Everything that moves per frame lives on the UI thread; React only hears whole-second
 * changes and the final release.
 */

export type TapeEdge = "start" | "end" | "pin" | "clip";

export type BookmarkTapeColors = {
  text: string;
  textMuted: string;
  border: string;
  surface: string;
  bg: string;
  accent: string;
  accentForeground: string;
  outHandle: string;
  /** Grip lines on the OUT bracket. */
  onOutHandle: string;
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
  /** Shown on the clip's move grip, e.g. "42s". */
  clipLengthLabel?: string;
  /** Springs 0 → 1 while a finger holds the playhead dot; the sheet scales its readout by it. */
  playheadEngaged?: SharedValue<number>;
  chapterStartsSeconds: readonly number[];
  disabled?: boolean;
  colors: BookmarkTapeColors;
  onWindowChange: (window: TrimWindow) => void;
  onDragStart: (edge: TapeEdge) => void;
  onDragChange: (edge: TapeEdge, startSeconds: number, endSeconds: number, rate: number) => void;
  onDragEnd: (edge: TapeEdge, startSeconds: number, endSeconds: number) => void;
  onTapSeconds: (seconds: number) => void;
  /** A handle drag was cancelled by a pinch: drop any live range shown for it. */
  onDragCancel?: () => void;
  /** A playhead drag was cancelled by a pinch: drop the live readout. */
  onPlayheadCancel?: () => void;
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
const TARGET_CLIP = 6;
const PLAYHEAD_DOT_SIZE = 12;
const PLAYHEAD_HIT_SLOP = 24;
const PLAYHEAD_ENGAGED_SCALE = 0.5;
const ENGAGE_SPRING = { damping: 12, stiffness: 260, mass: 0.6 };
/** The row under a clip's track that holds its move grip. */
const MOVE_ROW_HEIGHT = 30;
const MOVE_GRIP_WIDTH = 84;
const MOVE_GRIP_HIT_SLOP = 14;
const BUBBLE_WIDTH = 180;
const CLIP_FILL_OPACITY = 0.18;
const MOVE_BAND_OPACITY = 0.1;

const formatTickLabel = (seconds: number) => {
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
}: {
  index: number;
  major: boolean;
  windowStart: SharedValue<number>;
  span: SharedValue<number>;
  width: SharedValue<number>;
  duration: SharedValue<number>;
  color: string;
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
  return (
    <Animated.View
      pointerEvents="none"
      style={[{ position: "absolute", left: 0, top: 0, bottom: 0, width: 1 }, style]}
    >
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

/**
 * The ruler's time labels. Each label is plain text pinned to a fixed moment, rendered by
 * React for the window plus a span either side (so a pan never outruns them); only their
 * positions move on the UI thread. Animating a recycled label's text instead left stale
 * times on screen.
 */
type LabelSet = { step: number; from: number; to: number };

const RulerLabel = ({
  seconds,
  step,
  windowStart,
  span,
  width,
  duration,
  color,
}: {
  seconds: number;
  step: number;
  windowStart: SharedValue<number>;
  span: SharedValue<number>;
  width: SharedValue<number>;
  duration: SharedValue<number>;
  color: string;
}) => {
  const style = useAnimatedStyle(() => {
    const ws = windowStart.get();
    const sp = span.get();
    const inWindow = seconds >= ws - 0.001 && seconds <= ws + sp + 0.001 && seconds <= duration.get();
    // Mid-zoom, until React catches up with a new step, labels of the old step stay hidden.
    const current = resolveTickSteps(sp).major === step;
    return {
      opacity: inWindow && current ? 1 : 0,
      transform: [{ translateX: toX(seconds, ws, sp, width.get()) + 3 }],
    };
  });
  return (
    <Animated.Text
      pointerEvents="none"
      numberOfLines={1}
      style={[
        {
          position: "absolute",
          top: 0,
          left: 0,
          width: 64,
          color,
          fontSize: 10,
          fontWeight: "600",
          fontVariant: ["tabular-nums"],
        },
        style,
      ]}
    >
      {formatTickLabel(seconds)}
    </Animated.Text>
  );
};

const RulerLabels = ({
  windowStart,
  span,
  width,
  duration,
  color,
}: {
  windowStart: SharedValue<number>;
  span: SharedValue<number>;
  width: SharedValue<number>;
  duration: SharedValue<number>;
  color: string;
}) => {
  const [labelSet, setLabelSet] = useState<LabelSet | null>(null);
  /** What React has rendered (or been asked to), readable on the UI thread. */
  const covered = useSharedValue<LabelSet>({ step: 0, from: 0, to: -1 });
  useAnimatedReaction(
    () => ({ ws: windowStart.get(), sp: span.get() }),
    ({ ws, sp }) => {
      const step = resolveTickSteps(sp).major;
      const have = covered.get();
      if (have.step === step && ws >= have.from && ws + sp <= have.to) return;
      const next = {
        step,
        from: Math.max(0, Math.floor((ws - sp) / step) * step),
        to: Math.ceil((ws + 2 * sp) / step) * step,
      };
      covered.set(next);
      scheduleOnRN(setLabelSet, next);
    },
  );
  const times = useMemo(() => {
    if (!labelSet) return [];
    const list: number[] = [];
    for (let t = labelSet.from; t <= labelSet.to; t += labelSet.step) list.push(t);
    return list;
  }, [labelSet]);
  if (!labelSet) return null;
  return (
    <>
      {times.map((seconds) => (
        <RulerLabel
          key={seconds}
          seconds={seconds}
          step={labelSet.step}
          windowStart={windowStart}
          span={span}
          width={width}
          duration={duration}
          color={color}
        />
      ))}
    </>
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
  clipLengthLabel,
  playheadEngaged,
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
  onDragCancel,
  onPlayheadCancel,
}: Props) => {
  const width = useSharedValue(0);
  const windowStart = useSharedValue(window.startSeconds);
  const span = useSharedValue(window.spanSeconds);
  const duration = useSharedValue(durationSeconds);
  const start = useSharedValue(startSeconds);
  const end = useSharedValue(endSeconds);
  const isClip = useSharedValue(kind === "clip" ? 1 : 0);
  const playhead = useSharedValue(playheadSeconds ?? -1);
  const ownEngaged = useSharedValue(0);
  const engaged = playheadEngaged ?? ownEngaged;
  const fingerX = useSharedValue(0);
  /** Springs 0 → 1 while the clip's move grip is held. */
  const gripLift = useSharedValue(0);
  const target = useSharedValue(TARGET_NONE);
  const dragging = useSharedValue(false);
  const panOrigin = useSharedValue(0);
  const lastTranslationX = useSharedValue(0);
  const lastDirection = useSharedValue(0);
  const travel = useSharedValue(0);
  const lastReportedSecond = useSharedValue(-1);
  const lastRate = useSharedValue(1);
  /** Where a handle (or the playhead) was when its drag began, to put it back if a pinch takes over. */
  const dragOriginStart = useSharedValue(0);
  const dragOriginEnd = useSharedValue(0);
  const dragOriginPlayhead = useSharedValue(0);
  /** Set once a second finger turns this touch into a pinch; the rest of the touch is the pinch's. */
  const pinched = useSharedValue(false);
  const twoFingerActive = useSharedValue(false);
  const pinchOn = useSharedValue(false);
  const twoPanOn = useSharedValue(false);
  const focalX = useSharedValue(0);
  const pinchScale = useSharedValue(1);
  const pinchScaleBase = useSharedValue(1);
  const pinchAnchor = useSharedValue(0);
  const pinchStartSpan = useSharedValue(0);
  const [dragBubble, setDragBubble] = useState<{
    edge: TapeEdge;
    seconds: number;
    /** Set for a whole-clip move, which shows the range. */
    endSeconds?: number;
    rate: number;
  } | null>(null);

  const latest = useRef({
    onWindowChange,
    onDragStart,
    onDragChange,
    onDragEnd,
    onTapSeconds,
    onPlayheadMove,
    onPlayheadDrag,
    onDragCancel,
    onPlayheadCancel,
  });
  useEffect(() => {
    latest.current = {
      onWindowChange,
      onDragStart,
      onDragChange,
      onDragEnd,
      onTapSeconds,
      onPlayheadMove,
      onPlayheadDrag,
      onDragCancel,
      onPlayheadCancel,
    };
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
    if (dragging.get() && target.get() === TARGET_WINDOW) return;
    if (Math.abs(windowStart.get() - window.startSeconds) > 0.001) {
      windowStart.set(withTiming(window.startSeconds, WINDOW_ANIMATION));
    }
    if (Math.abs(span.get() - window.spanSeconds) > 0.001) {
      span.set(withTiming(window.spanSeconds, WINDOW_ANIMATION));
    }
  }, [dragging, span, target, window.spanSeconds, window.startSeconds, windowStart]);

  // The playhead has no bubble: the sheet shows its position in a live readout.
  const handlePlayheadGrab = useCallback(() => {
    void impactAsync(ImpactFeedbackStyle.Medium).catch(() => undefined);
  }, []);
  const handlePlayheadRelease = useCallback(() => {
    void selectionAsync().catch(() => undefined);
  }, []);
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
      setDragBubble({
        edge,
        seconds: edge === "end" ? Math.ceil(nextEnd) : edge === "clip" ? Math.round(nextStart) : Math.floor(nextStart),
        endSeconds: edge === "clip" ? Math.round(nextStart) + Math.round(nextEnd - nextStart) : undefined,
        rate,
      });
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
  const handleDragCancel = useCallback((wasPlayhead: boolean) => {
    setDragBubble(null);
    if (wasPlayhead) latest.current.onPlayheadCancel?.();
    else latest.current.onDragCancel?.();
  }, []);
  const handleTap = useCallback((seconds: number) => {
    void impactAsync(ImpactFeedbackStyle.Light).catch(() => undefined);
    latest.current.onTapSeconds(seconds);
  }, []);

  const edgeForTarget = (value: number): TapeEdge => {
    "worklet";
    return value === TARGET_START ? "start" : value === TARGET_END ? "end" : value === TARGET_CLIP ? "clip" : "pin";
  };

  /**
   * Where the move grip sits: centred on the visible part of the clip; null when the clip is off-screen.
   * Pure on purpose: an animated style only re-runs for shared values it reads itself, so callers
   * read them and pass them in.
   */
  const moveGripCenterX = (clip: number, startS: number, endS: number, ws: number, sp: number, w: number) => {
    "worklet";
    const left = toX(startS, ws, sp, w);
    const right = toX(endS, ws, sp, w);
    if (clip !== 1 || right < 0 || left > w || w <= 0) return null;
    const center = (Math.max(left, 0) + Math.min(right, w)) / 2;
    return Math.min(Math.max(center, MOVE_GRIP_WIDTH / 2 + 2), w - MOVE_GRIP_WIDTH / 2 - 2);
  };

  /** The value the finger is moving. */
  const valueOfTarget = (current: number) => {
    "worklet";
    if (current === TARGET_CLIP) return (start.get() + end.get()) / 2;
    return current === TARGET_END ? end.get() : current === TARGET_PLAYHEAD ? playhead.get() : start.get();
  };

  /** Move the dragged handle by `deltaSeconds`, inside the clip rules. */
  const moveHandle = (deltaSeconds: number) => {
    "worklet";
    const current = target.get();
    const total = duration.get();
    if (current === TARGET_PLAYHEAD) {
      playhead.set(Math.min(Math.max(playhead.get() + deltaSeconds, 0), total));
    } else if (current === TARGET_CLIP) {
      // The whole clip slides; its length never changes.
      const delta = Math.min(Math.max(deltaSeconds, -start.get()), total - end.get());
      start.set(start.get() + delta);
      end.set(end.get() + delta);
    } else if (current === TARGET_PIN) {
      start.set(Math.min(Math.max(start.get() + deltaSeconds, 0), total));
      end.set(start.get());
    } else if (current === TARGET_START || current === TARGET_END) {
      const edge = current === TARGET_START ? "start" : "end";
      const range = { startSeconds: start.get(), endSeconds: end.get() };
      const { min, max } = resolveEdgeBounds(edge, range, total);
      const moved = edge === "start" ? start : end;
      moved.set(Math.min(Math.max(moved.get() + deltaSeconds, min), max));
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
    const second =
      current === TARGET_END
        ? Math.ceil(value)
        : current === TARGET_CLIP
          ? Math.round(start.get())
          : Math.floor(value);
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
    // A moving clip follows the finger, which may hold the grip anywhere along the clip.
    const x =
      current === TARGET_CLIP
        ? fingerX.get()
        : toX(valueOfTarget(current), windowStart.get(), span.get(), width.get());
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
      pinched.set(false);
      const w = width.get();
      const ws = windowStart.get();
      const sp = span.get();
      const x = event.x;
      // The playhead dot lives in the ruler, above the brackets' reach.
      fingerX.set(x);
      const playheadX = toX(playhead.get(), ws, sp, w);
      const gripX = moveGripCenterX(isClip.get(), start.get(), end.get(), ws, sp, w);
      if (playhead.get() >= 0 && event.y <= RULER_HEIGHT + 6 && Math.abs(x - playheadX) <= PLAYHEAD_HIT_SLOP) {
        target.set(TARGET_PLAYHEAD);
        engaged.set(withSpring(1, ENGAGE_SPRING));
        scheduleOnRN(handlePlayheadGrab);
      } else if (isClip.get() === 1 && event.y >= RULER_HEIGHT + TRACK_HEIGHT - 4) {
        // The move row under the track: the grip moves the clip, anywhere else pans.
        const onGrip = gripX !== null && Math.abs(x - gripX) <= MOVE_GRIP_WIDTH / 2 + MOVE_GRIP_HIT_SLOP;
        target.set(onGrip ? TARGET_CLIP : TARGET_WINDOW);
        if (onGrip) gripLift.set(withSpring(1, ENGAGE_SPRING));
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
      // A pinch got here first: this touch belongs to it.
      if (pinched.get()) return;
      dragging.set(true);
      panOrigin.set(windowStart.get());
      dragOriginStart.set(start.get());
      dragOriginEnd.set(end.get());
      dragOriginPlayhead.set(playhead.get());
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
      if (pinched.get()) return;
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
      fingerX.set(event.x);
      moveHandle((deltaX / w) * span.get() * rate);
      reportHandle();
    },
    onFinalize: () => {
      "worklet";
      const current = target.get();
      const wasDragging = dragging.get();
      dragging.set(false);
      target.set(TARGET_NONE);
      if (current === TARGET_CLIP) gripLift.set(withSpring(0, ENGAGE_SPRING));
      if (current === TARGET_PLAYHEAD && !pinched.get()) {
        engaged.set(withSpring(0, ENGAGE_SPRING));
        scheduleOnRN(handlePlayheadRelease);
      }
      // A pinch took this touch over: it already cancelled any drag and owns the window.
      if (pinched.get()) return;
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

  /**
   * Two fingers own the window: a pinch zooms, and two fingers moving together pan. iOS only
   * starts a pinch once the finger spread changes, so a separate two-finger pan catches a
   * pure slide. Whichever starts first takes the touch over; both feed one window.
   */
  const takeOverForTwoFingers = () => {
    "worklet";
    pinched.set(true);
    if (twoFingerActive.get()) return;
    twoFingerActive.set(true);
    const current = target.get();
    // Mid-drag: put the handle (or playhead) back where it started and drop the drag.
    if (dragging.get() && current !== TARGET_WINDOW && current !== TARGET_NONE) {
      scheduleOnRN(setAutoScrollActive, false);
      if (current === TARGET_PLAYHEAD) {
        playhead.set(dragOriginPlayhead.get());
      } else {
        start.set(dragOriginStart.get());
        end.set(dragOriginEnd.get());
      }
      scheduleOnRN(handleDragCancel, current === TARGET_PLAYHEAD);
    }
    // Grabbed but maybe not yet dragging: let go of the grip / playhead dot either way.
    if (current === TARGET_CLIP) gripLift.set(withSpring(0, ENGAGE_SPRING));
    if (current === TARGET_PLAYHEAD) engaged.set(withSpring(0, ENGAGE_SPRING));
    // Hold the window against prop syncs while the fingers own it.
    target.set(TARGET_WINDOW);
    dragging.set(true);
  };

  /** Re-anchor on the moment under the fingers now, keeping the current span. */
  const rebaseTwoFingers = () => {
    "worklet";
    const w = width.get();
    if (w <= 0) return;
    pinchStartSpan.set(span.get());
    pinchAnchor.set(windowStart.get() + (focalX.get() / w) * span.get());
    pinchScaleBase.set(pinchScale.get());
  };

  const updateTwoFingers = () => {
    "worklet";
    const w = width.get();
    if (w <= 0 || !twoFingerActive.get()) return;
    const next = resolvePinchWindow({
      anchorSeconds: pinchAnchor.get(),
      focalFraction: focalX.get() / w,
      startSpanSeconds: pinchStartSpan.get(),
      scale: pinchScale.get() / pinchScaleBase.get(),
      durationSeconds: duration.get(),
    });
    span.set(next.spanSeconds);
    windowStart.set(next.startSeconds);
  };

  /** One of the two-finger gestures ended: commit once neither is running. */
  const releaseTwoFingers = () => {
    "worklet";
    if (!twoFingerActive.get()) return;
    if (pinchOn.get() || twoPanOn.get()) {
      rebaseTwoFingers();
      return;
    }
    twoFingerActive.set(false);
    dragging.set(false);
    target.set(TARGET_NONE);
    scheduleOnRN(handleWindowEnd, windowStart.get(), span.get());
  };

  const pinch = usePinchGesture({
    enabled: !disabled,
    onActivate: (event) => {
      "worklet";
      takeOverForTwoFingers();
      pinchOn.set(true);
      focalX.set(event.focalX);
      pinchScale.set(event.scale);
      rebaseTwoFingers();
    },
    onUpdate: (event) => {
      "worklet";
      if (!pinchOn.get()) return;
      focalX.set(event.focalX);
      pinchScale.set(event.scale);
      updateTwoFingers();
    },
    onFinalize: () => {
      "worklet";
      if (!pinchOn.get()) return;
      pinchOn.set(false);
      pinchScale.set(1);
      releaseTwoFingers();
    },
  });

  const twoFingerPan = usePanGesture({
    enabled: !disabled,
    minPointers: 2,
    maxPointers: 2,
    minDistance: 4,
    onActivate: (event) => {
      "worklet";
      takeOverForTwoFingers();
      twoPanOn.set(true);
      focalX.set(event.x);
      rebaseTwoFingers();
    },
    onUpdate: (event) => {
      "worklet";
      if (!twoPanOn.get()) return;
      focalX.set(event.x);
      updateTwoFingers();
    },
    onFinalize: () => {
      "worklet";
      if (!twoPanOn.get()) return;
      twoPanOn.set(false);
      releaseTwoFingers();
    },
  });

  // The two-finger gestures run alongside the one-finger pan (which stands down once they
  // take over); a tap only wins when nothing moves.
  const panAndPinch = useSimultaneousGestures(pan, pinch, twoFingerPan);
  const tapeGesture = useCompetingGestures(panAndPinch, tap);

  const onTapeLayout = useCallback(
    (event: LayoutChangeEvent) => width.set(event.nativeEvent.layout.width),
    [width],
  );
  // --- Animated styles -----------------------------------------------------

  const clipFillStyle = useAnimatedStyle(() => {
    const w = width.get();
    const left = toX(start.get(), windowStart.get(), span.get(), w);
    const right = toX(end.get(), windowStart.get(), span.get(), w);
    // Animated opacity replaces the static one, so the faint fill level lives here.
    return {
      opacity: isClip.get() * CLIP_FILL_OPACITY,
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
    // Read here, not only inside valueOfTarget: the style re-runs only for values it reads itself.
    const current = target.get();
    const startS = start.get();
    const endS = end.get();
    const value =
      current === TARGET_CLIP
        ? (startS + endS) / 2
        : current === TARGET_END
          ? endS
          : current === TARGET_PLAYHEAD
            ? playhead.get()
            : startS;
    const x = toX(value, windowStart.get(), span.get(), width.get());
    return {
      transform: [
        { translateX: Math.min(Math.max(x - BUBBLE_WIDTH / 2, 0), Math.max(0, width.get() - BUBBLE_WIDTH)) },
      ],
    };
  });
  const moveGripStyle = useAnimatedStyle(() => {
    // The lift is its own spring: an animation started inside this style on every frame
    // would hold the whole transform (and so the grip's position) until the finger lifts.
    const center = moveGripCenterX(isClip.get(), start.get(), end.get(), windowStart.get(), span.get(), width.get());
    return {
      opacity: center === null ? 0 : 1,
      transform: [{ translateX: (center ?? 0) - MOVE_GRIP_WIDTH / 2 }, { scale: 1 + gripLift.get() * 0.08 }],
    };
  });
  /** Ties the grip to the clip it moves: a faint band from the clip down to the grip row. */
  const moveBandStyle = useAnimatedStyle(() => {
    const w = width.get();
    const left = Math.max(0, toX(start.get(), windowStart.get(), span.get(), w));
    const right = Math.min(w, toX(end.get(), windowStart.get(), span.get(), w));
    return { opacity: isClip.get() * MOVE_BAND_OPACITY, transform: [{ translateX: left }], width: Math.max(0, right - left) };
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
            height: RULER_HEIGHT + TRACK_HEIGHT + (kind === "clip" ? MOVE_ROW_HEIGHT : 0),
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
            />
          ))}
          <RulerLabels windowStart={windowStart} span={span} width={width} duration={duration} color={colors.textMuted} />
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
                height: TRACK_HEIGHT,
                backgroundColor: colors.accent,
              },
              clipFillStyle,
            ]}
          />

          {kind === "clip" ? (
            <>
              <View
                pointerEvents="none"
                style={{
                  position: "absolute",
                  left: 0,
                  right: 0,
                  top: RULER_HEIGHT + TRACK_HEIGHT,
                  height: 1,
                  backgroundColor: colors.border,
                }}
              />
              <Animated.View
                pointerEvents="none"
                style={[
                  {
                    position: "absolute",
                    left: 0,
                    top: RULER_HEIGHT + TRACK_HEIGHT,
                    height: MOVE_ROW_HEIGHT,
                    backgroundColor: colors.accent,
                  },
                  moveBandStyle,
                ]}
              />
              <Animated.View
                pointerEvents="none"
                accessible
                accessibilityLabel={`Clip length ${clipLengthLabel ?? ""}. Drag to move the whole clip.`}
                style={[
                  {
                    position: "absolute",
                    left: 0,
                    top: RULER_HEIGHT + TRACK_HEIGHT + 4,
                    height: MOVE_ROW_HEIGHT - 8,
                    width: MOVE_GRIP_WIDTH,
                    borderRadius: (MOVE_ROW_HEIGHT - 8) / 2,
                    borderCurve: "continuous",
                    backgroundColor: colors.accent,
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 6,
                  },
                  moveGripStyle,
                ]}
              >
                <View style={{ gap: 2 }}>
                  <View style={{ width: 9, height: 1.5, backgroundColor: colors.accentForeground, opacity: 0.8 }} />
                  <View style={{ width: 9, height: 1.5, backgroundColor: colors.accentForeground, opacity: 0.8 }} />
                  <View style={{ width: 9, height: 1.5, backgroundColor: colors.accentForeground, opacity: 0.8 }} />
                </View>
                <Text
                  numberOfLines={1}
                  style={{
                    color: colors.accentForeground,
                    fontSize: 12,
                    fontWeight: "800",
                    fontVariant: ["tabular-nums"],
                  }}
                >
                  {clipLengthLabel ?? ""}
                </Text>
              </Animated.View>
            </>
          ) : null}

          <PlayheadMarker
            seconds={playhead}
            engaged={engaged}
            windowStart={windowStart}
            span={span}
            width={width}
            color={colors.playhead}
          />

          {/* IN bracket (or the pin) */}
          <Animated.View
            pointerEvents="none"
            style={[{ position: "absolute", left: 0, top: RULER_HEIGHT - 2, height: TRACK_HEIGHT + 2, width: 28 }, inHandleStyle]}
          >
            {kind === "clip" ? (
              <BracketShape color={colors.accent} gripColor={colors.accentForeground} side="in" />
            ) : (
              <PinShape color={colors.accent} ringColor={colors.accentForeground} />
            )}
          </Animated.View>
          {kind === "clip" ? (
            <Animated.View
              pointerEvents="none"
              style={[{ position: "absolute", left: 0, top: RULER_HEIGHT - 2, height: TRACK_HEIGHT + 2, width: 28 }, outHandleStyle]}
            >
              <BracketShape color={colors.outHandle} gripColor={colors.onOutHandle} side="out" />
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
              width: BUBBLE_WIDTH,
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
              {dragBubble.endSeconds !== undefined ? ` – ${formatTickLabel(dragBubble.endSeconds)}` : ""}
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
  engaged,
  windowStart,
  span,
  width,
  color,
}: {
  seconds: SharedValue<number>;
  engaged: SharedValue<number>;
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
  const dotStyle = useAnimatedStyle(() => ({
    transform: [{ scale: 1 + engaged.get() * PLAYHEAD_ENGAGED_SCALE }],
  }));
  const lineStyle = useAnimatedStyle(() => ({ width: 2 + engaged.get() }));
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        {
          position: "absolute",
          left: 0,
          top: 3,
          height: RULER_HEIGHT + TRACK_HEIGHT - 3,
          width: PLAYHEAD_DOT_SIZE,
          alignItems: "center",
        },
        style,
      ]}
    >
      <Animated.View
        style={[{ position: "absolute", top: PLAYHEAD_DOT_SIZE / 2, bottom: 0, backgroundColor: color }, lineStyle]}
      />
      <Animated.View
        style={[
          {
            width: PLAYHEAD_DOT_SIZE,
            height: PLAYHEAD_DOT_SIZE,
            borderRadius: PLAYHEAD_DOT_SIZE / 2,
            backgroundColor: color,
            borderWidth: 2,
            borderColor: "rgba(255,255,255,0.9)",
          },
          dotStyle,
        ]}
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
          height: TRACK_HEIGHT,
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

const BracketShape = ({
  color,
  gripColor,
  side,
}: {
  color: string;
  gripColor: string;
  side: "in" | "out";
}) => (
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
      <View style={{ width: 7, height: 1.5, backgroundColor: gripColor, opacity: 0.8 }} />
      <View style={{ width: 7, height: 1.5, backgroundColor: gripColor, opacity: 0.8 }} />
      <View style={{ width: 7, height: 1.5, backgroundColor: gripColor, opacity: 0.8 }} />
    </View>
  </View>
);

const PinShape = ({ color, ringColor }: { color: string; ringColor: string }) => (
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
        borderColor: ringColor,
      }}
    />
  </View>
);
