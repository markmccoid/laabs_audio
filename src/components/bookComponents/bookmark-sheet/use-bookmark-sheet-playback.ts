import { resolvePreviewTailRange, resolveSheetResume, type ClipRange } from "@/bookmarks/bookmark-sheet-model";
import { playerService, useTemporaryPlaybackStore } from "@/player";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "react-native-sonner";

type SheetPause = Awaited<ReturnType<typeof playerService.pauseForBookmarkSheet>>;

/**
 * Playback while the Bookmark Sheet is open.
 *
 * Opening pauses Active Playback (without recording a Listening Interruption), so the
 * Listening Position holds still while the listener marks and previews. Previews play
 * on the "bookmark-sheet" temporary surface. When the sheet goes away — however it
 * goes — `finishPlayback` hands the Listening Position back exactly once and, if audio
 * was playing at open, resumes it (Auto-Rewind only after a visit over a minute).
 */
export const useBookmarkSheetPlayback = ({
  libraryItemId,
  previewAvailable,
  previewUnavailableReason,
  isClip,
  committedRange,
  restingSeconds,
}: {
  libraryItemId: string | undefined;
  previewAvailable: boolean;
  previewUnavailableReason: string | null;
  isClip: boolean;
  committedRange: ClipRange;
  /** Where the playhead sits before the listener places it: the shown start. */
  restingSeconds: number;
}) => {
  const previewIdRef = useRef(`bookmark-sheet:${Date.now().toString(36)}`);
  const previewStatus = useTemporaryPlaybackStore((state) => state.status);
  const previewOwner = useTemporaryPlaybackStore((state) => state.bookmarkId);
  const previewPositionMs = useTemporaryPlaybackStore((state) => state.positionMs);
  const isOurPreview = previewOwner === previewIdRef.current;
  const isPlaying = isOurPreview && previewStatus === "playing";
  const isLoading = isOurPreview && previewStatus === "loading";
  const isActive = isOurPreview && (isPlaying || isLoading || previewStatus === "paused");
  const [cursorSeconds, setCursorSeconds] = useState<number | null>(null);
  const playheadSeconds = isActive ? previewPositionMs / 1000 : (cursorSeconds ?? restingSeconds);

  // The pause is kept as a promise so a close that lands before it settles still
  // sees whether audio was playing (otherwise a quick close would never resume).
  const pausePromiseRef = useRef<Promise<SheetPause | null> | null>(null);
  useEffect(() => {
    if (!libraryItemId) return;
    pausePromiseRef.current = playerService.pauseForBookmarkSheet(libraryItemId).catch((error) => {
      console.warn("[BookmarkSheet] Failed to pause on open", error);
      return null;
    });
    // Once per visit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const startPreview = useCallback(
    async (kind: "point" | "clip", startSeconds: number, endSeconds: number | null) => {
      if (!libraryItemId) return;
      if (!previewAvailable) {
        toast.info(previewUnavailableReason ?? "Preview is unavailable");
        return;
      }
      try {
        await playerService.playBookmarkSheetPreview({
          libraryItemId,
          episodeId: null,
          previewId: previewIdRef.current,
          kind,
          startTimeSeconds: startSeconds,
          endTimeSeconds: kind === "clip" ? endSeconds : null,
        });
      } catch (error) {
        console.warn("[BookmarkSheet] Preview failed", error);
        toast.error("Unable to preview");
      }
    },
    [libraryItemId, previewAvailable, previewUnavailableReason],
  );

  const finishedRef = useRef(false);
  const finishPlayback = useCallback(async () => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    const paused = await (pausePromiseRef.current ?? Promise.resolve(null));
    const decision = resolveSheetResume({
      wasPlayingAtOpen: paused?.wasPlaying ?? false,
      pausedAtMs: paused?.pausedAtMs ?? null,
      nowMs: Date.now(),
    });
    try {
      if (decision.resume && paused) {
        await playerService.resumeAfterBookmarkSheet({
          applyAutoRewind: decision.applyAutoRewind,
          takenOverAtMs: paused.pausedAtMs,
        });
      } else {
        await playerService.restoreListeningPositionAfterPreview();
      }
    } catch (error) {
      console.warn("[BookmarkSheet] Failed to hand playback back", error);
    }
  }, []);
  useEffect(
    () => () => {
      void finishPlayback();
    },
    [finishPlayback],
  );

  /** Leave the preview but keep the playhead where the listener put it. */
  const stopPreviewAt = (seconds: number) => {
    setCursorSeconds(seconds);
    if (isPlaying || isLoading) return true;
    if (isOurPreview) void playerService.restoreListeningPositionAfterPreview();
    return false;
  };

  const togglePlay = () => {
    if (isPlaying) {
      void playerService.pauseTemporaryPlayback();
      return;
    }
    if (isOurPreview && previewStatus === "paused") {
      void playerService.resumeTemporaryPlayback();
      return;
    }
    if (!isClip) {
      void startPreview("point", playheadSeconds, null);
      return;
    }
    const { startSeconds, endSeconds } = committedRange;
    const from = playheadSeconds >= startSeconds && playheadSeconds < endSeconds - 1 ? playheadSeconds : startSeconds;
    setCursorSeconds(from);
    void startPreview("clip", from, endSeconds);
  };

  /**
   * Reset: back to the clip start (or the pin). While listening, the preview restarts
   * from there; otherwise the playhead just moves there, ready for Play.
   */
  const reset = () => {
    const start = committedRange.startSeconds;
    if (stopPreviewAt(start)) {
      void startPreview(isClip ? "clip" : "point", start, isClip ? committedRange.endSeconds : null);
    }
  };

  /** The playhead dot was dragged: move there, and keep listening from there if playing. */
  const movePlayhead = (seconds: number) => {
    if (stopPreviewAt(seconds)) void startPreview("point", seconds, null);
  };

  /** Last 5s: hear how the clip ends. */
  const playTail = () => {
    if (!isClip) return;
    const tail = resolvePreviewTailRange(committedRange);
    setCursorSeconds(tail.startSeconds);
    void startPreview("clip", tail.startSeconds, tail.endSeconds);
  };

  /** A tap places the playhead; while listening it also jumps the listening there. */
  const tapAt = (seconds: number) => {
    setCursorSeconds(seconds);
    if (isPlaying) void startPreview("point", seconds, null);
  };

  /** A handle drag pauses the preview so the listener hears the edit afterwards. */
  const pauseForEdit = () => {
    if (isPlaying) void playerService.pauseTemporaryPlayback();
  };

  return {
    playheadSeconds,
    isPlaying,
    isLoading,
    finishPlayback,
    togglePlay,
    reset,
    movePlayhead,
    playTail,
    tapAt,
    pauseForEdit,
  };
};
