import {
  clampClipRange,
  clampWindowStart,
  CLIP_SEED_SECONDS,
  fitWindowToRange,
  MIN_CLIP_SECONDS,
  quantizeClipRange,
  quantizePointSeconds,
  resolveClipSeedFromPoint,
  resolveEffectiveSpan,
  resolveInitialWindow,
  resolvePreviewTailRange,
  revealInWindow,
  snapToNearestBoundary,
  zoomWindowAround,
  type BookmarkSheetKind,
  type ClipRange,
  type TrimWindow,
} from "@/bookmarks/bookmark-sheet-model";
import type { TapeEdge } from "@/components/bookmarks/bookmark-tape";
import type { LocalBookmarkRecord } from "@/store/device-books-store";
import { impactAsync, ImpactFeedbackStyle } from "expo-haptics";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { BookmarkSheetDraft } from "../book-addbookmark-draft-context";

/**
 * The Bookmark Sheet's range and Trim Window: what the draft marks (a pin or a clip),
 * every way the listener changes it (drag, nudge, Set Start/End, kind switch), and the
 * window the Tape shows. Edits are snapped to chapter starts, held to the clip rules,
 * and quantized to whole seconds before they reach the draft. `onStartChanged` fires
 * whenever an edit moves the start, so the suggested title can follow it.
 */
export const useBookmarkSheetRange = ({
  draft,
  mode,
  ready,
  durationSeconds,
  chapterStartsSeconds,
  onStartChanged,
}: {
  draft: BookmarkSheetDraft;
  mode: "add" | "detail";
  /** True once the draft holds what the sheet edits (seeded, or nothing to seed). */
  ready: boolean;
  durationSeconds: number;
  chapterStartsSeconds: readonly number[];
  onStartChanged: (startSeconds: number, kind: BookmarkSheetKind) => void;
}) => {
  const kind: BookmarkSheetKind = draft.kind === "clip" && draft.clipEndSeconds !== null ? "clip" : "point";
  const isClip = kind === "clip";
  const committedRange: ClipRange = {
    startSeconds: draft.positionSeconds,
    endSeconds: isClip ? (draft.clipEndSeconds ?? draft.positionSeconds) : draft.positionSeconds,
  };
  const [liveRange, setLiveRange] = useState<ClipRange | null>(null);
  const shownRange = liveRange ?? committedRange;
  const [rangeVersion, setRangeVersion] = useState(0);
  const [rangeTouched, setRangeTouched] = useState(false);
  const pinMovedRef = useRef(mode === "detail");
  const anchorSeconds = draft.anchorSeconds ?? draft.positionSeconds;

  const [storedWindow, setStoredWindow] = useState<TrimWindow | null>(null);
  useEffect(() => {
    if (storedWindow || !ready) return;
    setStoredWindow(resolveInitialWindow({ kind, range: committedRange, durationSeconds }));
    // Only on first seed; later windows come from the user.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, storedWindow]);
  const trimWindow = useMemo<TrimWindow | null>(() => {
    if (!storedWindow) return null;
    const span = resolveEffectiveSpan(storedWindow.spanSeconds, durationSeconds);
    return { spanSeconds: span, startSeconds: clampWindowStart(storedWindow.startSeconds, span, durationSeconds) };
  }, [durationSeconds, storedWindow]);

  const commit = useCallback(
    (nextKind: BookmarkSheetKind, range: ClipRange) => {
      if (nextKind === "clip") {
        draft.setClipRange(range.startSeconds, range.endSeconds);
      } else {
        if (draft.kind === "clip") draft.removeClip();
        draft.setPointPosition(range.startSeconds);
      }
      setLiveRange(null);
      setRangeTouched(true);
      setRangeVersion((version) => version + 1);
    },
    [draft],
  );

  const commitPin = (seconds: number) => {
    const pin = quantizePointSeconds(seconds, durationSeconds);
    pinMovedRef.current = true;
    commit("point", { startSeconds: pin, endSeconds: pin });
    onStartChanged(pin, "point");
  };

  const commitClip = (range: ClipRange, edge: "start" | "end" | undefined, options?: { startMoved?: boolean }) => {
    const quantized = quantizeClipRange(clampClipRange(range, durationSeconds, edge), durationSeconds);
    commit("clip", quantized);
    if (options?.startMoved ?? edge === "start") onStartChanged(quantized.startSeconds, "clip");
    return quantized;
  };

  const fitWindow = (range: ClipRange, nextKind: BookmarkSheetKind) => {
    setStoredWindow(
      nextKind === "clip"
        ? fitWindowToRange(range, durationSeconds)
        : resolveInitialWindow({ kind: "point", range, durationSeconds }),
    );
  };

  const snapEdge = (seconds: number) => {
    if (!trimWindow) return seconds;
    const snap = snapToNearestBoundary({
      rawSeconds: seconds,
      snapPointsSeconds: chapterStartsSeconds,
      spanSeconds: trimWindow.spanSeconds,
    });
    if (snap.snapped) void impactAsync(ImpactFeedbackStyle.Medium).catch(() => undefined);
    return snap.seconds;
  };

  const changeKind = (nextKind: BookmarkSheetKind) => {
    if (nextKind === kind) return;
    if (nextKind === "clip") {
      const seed = resolveClipSeedFromPoint({
        pinSeconds: draft.positionSeconds,
        anchorSeconds,
        pinMoved: pinMovedRef.current,
        durationSeconds,
      });
      const range = quantizeClipRange(seed, durationSeconds);
      commit("clip", range);
      fitWindow(range, "clip");
      onStartChanged(range.startSeconds, "clip");
      return;
    }
    commit("point", { startSeconds: draft.positionSeconds, endSeconds: draft.positionSeconds });
    onStartChanged(draft.positionSeconds, "point");
  };

  /** While a finger is down: whole seconds, without touching the draft. */
  const showDrag = (edge: TapeEdge, startSeconds: number, endSeconds: number) => {
    if (edge === "clip") {
      // A whole-clip move keeps its length: round the start and carry the length along.
      const start = Math.round(startSeconds);
      setLiveRange({ startSeconds: start, endSeconds: start + Math.round(endSeconds - startSeconds) });
      return;
    }
    setLiveRange(
      edge === "pin"
        ? { startSeconds: Math.round(startSeconds), endSeconds: Math.round(startSeconds) }
        : { startSeconds: Math.floor(startSeconds), endSeconds: Math.ceil(endSeconds) },
    );
  };

  const endDrag = (edge: TapeEdge, rawStart: number, rawEnd: number) => {
    if (edge === "pin") {
      commitPin(snapEdge(rawStart));
      return;
    }
    if (edge === "clip") {
      // The start snaps to a chapter boundary; the length never changes.
      const length = Math.round(rawEnd - rawStart);
      const maxStart = Math.max(0, Math.floor(durationSeconds) - length);
      const start = Math.min(Math.max(Math.round(snapEdge(rawStart)), 0), maxStart);
      commitClip({ startSeconds: start, endSeconds: start + length }, undefined, { startMoved: true });
      return;
    }
    commitClip(
      edge === "start"
        ? { startSeconds: snapEdge(rawStart), endSeconds: rawEnd }
        : { startSeconds: rawStart, endSeconds: snapEdge(rawEnd) },
      edge,
    );
  };

  /** A drag was abandoned (a pinch took over): show the committed range again. */
  const cancelDrag = () => setLiveRange(null);

  /** Scroll (not zoom) so `range` is on the Tape; a window already showing it stays put. */
  const reveal = (range: ClipRange, align: "start" | "end") => {
    if (!trimWindow) return;
    const next = revealInWindow({ window: trimWindow, range, align, durationSeconds });
    if (next !== trimWindow) setStoredWindow(next);
  };

  /** Bring one edge into view: the start (or pin) anchors left, the end anchors right. */
  const revealEdge = (edge: TapeEdge, range: ClipRange = committedRange) => {
    if (edge === "end") {
      reveal({ startSeconds: range.endSeconds, endSeconds: range.endSeconds }, "end");
      return;
    }
    if (edge === "clip") {
      reveal(range, "start");
      return;
    }
    reveal({ startSeconds: range.startSeconds, endSeconds: range.startSeconds }, "start");
  };

  /** Reset: bring the clip start (or the pin) into view. */
  const revealStart = () => revealEdge("start");

  /** Last 5s: bring the clip's tail into view. */
  const revealTail = () => {
    if (!isClip) return;
    reveal(resolvePreviewTailRange(committedRange), "end");
  };

  const nudge = (edge: TapeEdge, delta: number) => {
    if (edge === "pin" || !isClip) {
      commitPin(draft.positionSeconds + delta);
      const pin = quantizePointSeconds(draft.positionSeconds + delta, durationSeconds);
      reveal({ startSeconds: pin, endSeconds: pin }, "start");
      return;
    }
    const { startSeconds, endSeconds } = committedRange;
    if (edge === "clip") {
      endDrag("clip", startSeconds + delta, endSeconds + delta);
      // Lead with the end the clip is moving toward.
      reveal({ startSeconds: startSeconds + delta, endSeconds: endSeconds + delta }, delta > 0 ? "end" : "start");
      return;
    }
    const next = commitClip(
      edge === "start"
        ? { startSeconds: startSeconds + delta, endSeconds }
        : { startSeconds, endSeconds: endSeconds + delta },
      edge,
    );
    revealEdge(edge, next);
  };

  /** Set Start at the playhead (Pin Here for a point). */
  const markIn = (at: number) => {
    if (!isClip) {
      commitPin(at);
      return;
    }
    // Marking in past the end starts a fresh clip there rather than squashing it.
    if (at > committedRange.endSeconds - MIN_CLIP_SECONDS) {
      commitClip({ startSeconds: at, endSeconds: at + CLIP_SEED_SECONDS }, "end", { startMoved: true });
    } else {
      commitClip({ startSeconds: at, endSeconds: committedRange.endSeconds }, "start");
    }
  };

  /** Set End at the playhead ("Make Clip" for a point). */
  const markOut = (at: number) => {
    const start = committedRange.startSeconds;
    if (!isClip) {
      // From the pin to the playhead when that is a real span, else the seeded clip.
      if (at < start + MIN_CLIP_SECONDS) {
        changeKind("clip");
        return;
      }
      fitWindow(commitClip({ startSeconds: start, endSeconds: at }, "end", { startMoved: true }), "clip");
      return;
    }
    // Marking out before the start ends a fresh clip there.
    const range =
      at < start + MIN_CLIP_SECONDS
        ? { startSeconds: Math.max(0, at - CLIP_SEED_SECONDS), endSeconds: at }
        : { startSeconds: start, endSeconds: at };
    commitClip(range, "end", { startMoved: true });
  };

  const zoom = (span: number | "fit") => {
    if (!trimWindow) return;
    if (span === "fit") {
      fitWindow(committedRange, kind);
      return;
    }
    const focus = isClip ? (committedRange.startSeconds + committedRange.endSeconds) / 2 : committedRange.startSeconds;
    setStoredWindow(zoomWindowAround({ window: trimWindow, nextSpanSeconds: span, focusSeconds: focus, durationSeconds }));
  };

  /** Back to the saved record's range (the caller restores the draft itself). */
  const showRecord = (record: LocalBookmarkRecord) => {
    setLiveRange(null);
    setRangeVersion((version) => version + 1);
    const end = record.kind === "clip" ? (record.endTimeSeconds ?? record.startTimeSeconds) : record.startTimeSeconds;
    fitWindow({ startSeconds: record.startTimeSeconds, endSeconds: end }, record.kind);
  };

  return {
    kind,
    isClip,
    committedRange,
    shownRange,
    rangeVersion,
    rangeTouched,
    trimWindow,
    setWindow: setStoredWindow,
    changeKind,
    showDrag,
    endDrag,
    cancelDrag,
    nudge,
    markIn,
    markOut,
    zoom,
    revealEdge,
    revealStart,
    revealTail,
    showRecord,
  };
};
