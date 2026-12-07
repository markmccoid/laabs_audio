import { useResolvedListeningOwnerKey } from "@/auth/listening-owner";
import { findBookmarkAtStartSecond } from "@/bookmarks/bookmark-contracts";
import {
  clampClipRange,
  clampWindowStart,
  findChapterAt,
  fitWindowToRange,
  MIN_CLIP_SECONDS,
  quantizeClipRange,
  quantizePointSeconds,
  resolveBookmarkSheetLifecycle,
  resolveClipSeedFromPoint,
  resolveDefaultBookmarkTitle,
  resolvePreviewTailRange,
  resolveEffectiveSpan,
  resolveInitialWindow,
  resolveSheetResume,
  snapToNearestBoundary,
  zoomWindowAround,
  CLIP_SEED_SECONDS,
  type BookmarkSheetKind,
  type ClipRange,
  type TrimWindow,
} from "@/bookmarks/bookmark-sheet-model";
import { BookmarkSheetView } from "@/components/bookmarks/bookmark-sheet-view";
import type { TapeEdge } from "@/components/bookmarks/bookmark-tape";
import { useGetItemDetails } from "@/hooks/abs-data-hooks";
import {
  playerService,
  resolveTemporaryPlaybackAvailability,
  usePlaybackStore,
  useTemporaryPlaybackStore,
} from "@/player";
import { resolveClipExportAvailability, resolveClipExportSourcePlan } from "@/sharing/clip-export";
import {
  deleteClipExportFile,
  extractClipExportFile,
  getClipExportErrorMessage,
} from "@/sharing/clip-export-extractor";
import {
  createClipTranscriptExportFile,
  deleteClipTranscriptExportFile,
} from "@/sharing/clip-transcript-export";
import {
  deviceBooksStore,
  useDeviceBooksActions,
  useDeviceBooksStore,
  type LocalBookmarkRecord,
} from "@/store/device-books-store";
import {
  deriveClipTextForRange,
  isClipRangeTranscribed,
  resolveClipTranscriptionAvailability,
  resolveSectionTitle,
  transcribeClipSourcePlan,
  type ClipTextSource,
} from "@/transcription";
import {
  logClipTranscriptExportFailure,
  type ClipTranscriptExportStage,
} from "@/transcription/clip-transcript-export-log";
import type { Bookmark } from "@/types/absTypes";
import { impactAsync, ImpactFeedbackStyle } from "expo-haptics";
import { router, useLocalSearchParams, usePreventRemove } from "expo-router";
import * as Sharing from "expo-sharing";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Keyboard, View } from "react-native";
import { toast } from "react-native-sonner";
import { useBookAddBookmarkDraft } from "./book-addbookmark-draft-context";

/**
 * Controller for the unified two-detent Bookmark Sheet, for both "add" (new) and
 * "detail" (saved) books — Audiobooks, Imported Audiobooks and Read-Along Clip
 * Selections. The view is presentational; everything with side effects lives here.
 *
 * Playback handoff: opening the sheet pauses Active Playback (without recording a
 * Listening Interruption), so the Listening Position holds still while the listener
 * marks and previews. When the sheet closes the Listening Position comes back and,
 * if audio was playing at open, it resumes — with Auto-Rewind only after a visit
 * longer than a minute.
 */

const FALLBACK_DURATION_SECONDS = 16 * 60 * 60;

const resolveParam = (value: string | string[] | undefined) =>
  Array.isArray(value) ? value[0] : value;

type SheetChapter = { startSeconds: number; endSeconds: number; title: string };

const getClipTranscriptExportErrorMessage = (error: unknown) => {
  if (error instanceof Error && error.message.trim()) return error.message;
  return "Unable to export clip transcript";
};

const isDraftEqualToRecord = (
  draft: ReturnType<typeof useBookAddBookmarkDraft>,
  record: LocalBookmarkRecord,
) => {
  const draftKind = draft.kind === "clip" && draft.clipEndSeconds !== null ? "clip" : "point";
  return (
    draftKind === record.kind &&
    draft.title.trim() === record.title.trim() &&
    draft.localNote.trim() === (record.note ?? "").trim() &&
    draft.positionSeconds === record.startTimeSeconds &&
    (draftKind === "clip" ? draft.clipEndSeconds : null) ===
      (record.kind === "clip" ? (record.endTimeSeconds ?? null) : null)
  );
};

const confirmReplace = (colliding: LocalBookmarkRecord) =>
  new Promise<boolean>((resolve) => {
    Keyboard.dismiss();
    Alert.alert(
      "A bookmark already starts here",
      `"${colliding.title.trim()}" starts at the same second. Replace it?`,
      [
        { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
        { text: "Replace", style: "destructive", onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });

export const BookBookmarkSheet = ({ mode }: { mode: "add" | "detail" }) => {
  const draft = useBookAddBookmarkDraft();
  const { addBookmark, deleteBookmark } = useDeviceBooksActions();
  const params = useLocalSearchParams<{
    libraryItemId?: string | string[];
    bookmarkId?: string | string[];
  }>();
  const libraryItemId = draft.libraryItemId ?? resolveParam(params.libraryItemId);
  const resolvedUserKey = useResolvedListeningOwnerKey(libraryItemId);

  // --- Saved record ---------------------------------------------------------
  const [savedBookmarkId, setSavedBookmarkId] = useState<string | null>(
    mode === "detail" ? (resolveParam(params.bookmarkId) ?? null) : null,
  );
  const savedIdRef = useRef(savedBookmarkId);
  savedIdRef.current = savedBookmarkId;
  const record = useDeviceBooksStore((state) =>
    resolvedUserKey && savedBookmarkId
      ? (state.localBookmarksByUser[resolvedUserKey]?.[savedBookmarkId] ?? null)
      : null,
  );
  const localBookmarksForUser = useDeviceBooksStore((state) =>
    resolvedUserKey ? state.localBookmarksByUser[resolvedUserKey] : undefined,
  );
  const downloadInfo = useDeviceBooksStore((state) =>
    libraryItemId ? state.downloadedBookData[libraryItemId] : undefined,
  );
  const activeDownloadLibraryItemId = useDeviceBooksStore(
    (state) => state.activeDownloadSession?.libraryItemId,
  );
  const { data: itemDetails } = useGetItemDetails(libraryItemId);

  // Detail opens seeded from its record, once.
  const [seeded, setSeeded] = useState(mode === "add");
  useEffect(() => {
    if (seeded || !record) return;
    draft.seedFromBookmark(record);
    setSeeded(true);
  }, [draft, record, seeded]);

  // --- Playback context ----------------------------------------------------
  const activeLibraryItemId = usePlaybackStore((state) => state.libraryItemId);
  const activeEpisodeId = usePlaybackStore((state) => state.episodeId);
  const activeQueueLength = usePlaybackStore((state) => state.queue.length);
  const activeDurationMs = usePlaybackStore((state) => state.durationMs);
  const activePositionMs = usePlaybackStore((state) => state.positionMs);
  const activeChapterIndex = usePlaybackStore((state) => state.chapterIndex);
  const isActiveItem = Boolean(libraryItemId && activeLibraryItemId === libraryItemId && !activeEpisodeId);

  const durationSeconds = Math.max(
    MIN_CLIP_SECONDS,
    isActiveItem && activeDurationMs > 0
      ? activeDurationMs / 1000
      : (itemDetails?.bookDuration ?? FALLBACK_DURATION_SECONDS),
  );
  const chapters = useMemo<SheetChapter[]>(() => {
    if (isActiveItem && activeChapterIndex.length) {
      return activeChapterIndex.map((chapter) => ({
        startSeconds: chapter.startMs / 1000,
        endSeconds: chapter.endMs / 1000,
        title: chapter.title,
      }));
    }
    const detailChapters = itemDetails?.media?.chapters ?? [];
    return detailChapters.map((chapter) => ({
      startSeconds: chapter.start,
      endSeconds: chapter.end,
      title: chapter.title,
    }));
  }, [activeChapterIndex, isActiveItem, itemDetails?.media?.chapters]);
  const chapterStartsSeconds = useMemo(() => chapters.map((chapter) => chapter.startSeconds), [chapters]);

  const previewAvailability = resolveTemporaryPlaybackAvailability({
    targetLibraryItemId: libraryItemId,
    targetEpisodeId: null,
    activeLibraryItemId,
    activeEpisodeId,
    activeQueueLength,
  });

  // --- Draft range ---------------------------------------------------------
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
    // A missing record still needs a window so the "not found" state can render.
    if (storedWindow || (!seeded && !(mode === "detail" && !record))) return;
    setStoredWindow(resolveInitialWindow({ kind, range: committedRange, durationSeconds }));
    // Only on first seed; later windows come from the user.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seeded, storedWindow, record]);
  const trimWindow = useMemo<TrimWindow | null>(() => {
    if (!storedWindow) return null;
    const span = resolveEffectiveSpan(storedWindow.spanSeconds, durationSeconds);
    return { spanSeconds: span, startSeconds: clampWindowStart(storedWindow.startSeconds, span, durationSeconds) };
  }, [durationSeconds, storedWindow]);

  const commitRange = useCallback(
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

  // --- Title ---------------------------------------------------------------
  const [titleIsSuggested, setTitleIsSuggested] = useState(mode === "add");
  const titleIsSuggestedRef = useRef(titleIsSuggested);
  titleIsSuggestedRef.current = titleIsSuggested;
  const titleRequestRef = useRef(0);
  const chaptersRef = useRef(chapters);
  chaptersRef.current = chapters;

  const refreshSuggestedTitle = useCallback(
    async (startSeconds: number, titleKind: BookmarkSheetKind) => {
      if (!titleIsSuggestedRef.current || !libraryItemId) return;
      const request = ++titleRequestRef.current;
      const chapterTitle = findChapterAt(chaptersRef.current, startSeconds)?.title ?? null;
      let transcriptText: string | null = null;
      try {
        const derived = await deriveClipTextForRange({
          libraryItemId,
          startSeconds,
          endSeconds: startSeconds + 12,
        });
        if (derived.covered) transcriptText = derived.text;
      } catch {
        transcriptText = null;
      }
      if (request !== titleRequestRef.current || !titleIsSuggestedRef.current) return;
      draft.setTitle(resolveDefaultBookmarkTitle({ transcriptText, chapterTitle, startSeconds, kind: titleKind }));
    },
    [draft, libraryItemId],
  );

  // A new draft opens with a suggestion (and re-suggests once chapters arrive).
  const chapterCount = chapters.length;
  useEffect(() => {
    if (mode !== "add") return;
    void refreshSuggestedTitle(draft.positionSeconds, kind);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, chapterCount]);

  // --- Preview -------------------------------------------------------------
  const previewIdRef = useRef(`bookmark-sheet:${Date.now().toString(36)}`);
  const previewStatus = useTemporaryPlaybackStore((state) => state.status);
  const previewOwner = useTemporaryPlaybackStore((state) => state.bookmarkId);
  const previewPositionMs = useTemporaryPlaybackStore((state) => state.positionMs);
  const isOurPreview = previewOwner === previewIdRef.current;
  const previewIsPlaying = isOurPreview && previewStatus === "playing";
  const previewIsLoading = isOurPreview && previewStatus === "loading";
  const previewIsActive = isOurPreview && (previewIsPlaying || previewIsLoading || previewStatus === "paused");
  const [cursorSeconds, setCursorSeconds] = useState<number | null>(null);
  const playheadSeconds = previewIsActive ? previewPositionMs / 1000 : (cursorSeconds ?? shownRange.startSeconds);

  /** Whether the sheet paused playing audio when it opened, and when. */
  const pausedAtOpenRef = useRef<{ wasPlaying: boolean; pausedAtMs: number } | null>(null);
  useEffect(() => {
    if (!libraryItemId) return;
    void playerService
      .pauseForBookmarkSheet(libraryItemId)
      .then((result) => {
        pausedAtOpenRef.current = result;
      })
      .catch((error) => console.warn("[BookBookmarkSheet] Failed to pause on open", error));
    // Once per visit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const startPreview = useCallback(
    async (previewKind: "point" | "clip", startSeconds: number, endSeconds: number | null) => {
      if (!libraryItemId) return;
      if (!previewAvailability.available) {
        toast.info(previewAvailability.reason ?? "Preview is unavailable");
        return;
      }
      try {
        await playerService.playBookmarkSheetPreview({
          libraryItemId,
          episodeId: null,
          previewId: previewIdRef.current,
          kind: previewKind,
          startTimeSeconds: startSeconds,
          endTimeSeconds: previewKind === "clip" ? endSeconds : null,
        });
      } catch (error) {
        console.warn("[BookBookmarkSheet] Preview failed", error);
        toast.error("Unable to preview");
      }
    },
    [libraryItemId, previewAvailability.available, previewAvailability.reason],
  );

  // Close: hand playback back exactly once, however the sheet goes away.
  const finishedRef = useRef(false);
  const finishPlayback = useCallback(async () => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    const paused = pausedAtOpenRef.current;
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
      console.warn("[BookBookmarkSheet] Failed to hand playback back", error);
    }
  }, []);
  useEffect(
    () => () => {
      void finishPlayback();
    },
    [finishPlayback],
  );

  // --- Lifecycle -----------------------------------------------------------
  const [isSaving, setIsSaving] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isExportingTranscript, setIsExportingTranscript] = useState(false);
  const [isClosing, setIsClosing] = useState(false);
  const isBusy = isSaving || isExporting || isExportingTranscript;
  const isDirty = record ? !isDraftEqualToRecord(draft, record) : true;
  const lifecycle = resolveBookmarkSheetLifecycle({ hasSavedRecord: Boolean(record), isDirty, isBusy });
  const userTouchedNewDraft = !titleIsSuggested || Boolean(draft.localNote.trim()) || rangeTouched;
  const guardDismiss =
    !isClosing && (lifecycle === "dirty" || (lifecycle === "new" && userTouchedNewDraft && mode === "add"));

  const persist = async (colliding: LocalBookmarkRecord | null) => {
    if (!libraryItemId) throw new Error("No book");
    const localNote = draft.localNote.trim();
    const payload: Bookmark = {
      libraryItemId,
      time: draft.positionSeconds,
      title: draft.title.trim(),
      createdAt: record?.createdAt ?? draft.createdAt ?? Date.now(),
      ...(localNote ? { notes: localNote } : {}),
    };
    if (record && colliding) {
      await deleteBookmark(libraryItemId, colliding.startTimeSeconds, {
        userKey: resolvedUserKey,
        localBookmarkId: colliding.id,
      });
    }
    await addBookmark(libraryItemId, payload, {
      userKey: resolvedUserKey,
      localNote: localNote || null,
      endTimeSeconds: isClip ? draft.clipEndSeconds : null,
      localBookmarkId: record?.id ?? colliding?.id ?? null,
    });
    const recordsForUser = resolvedUserKey
      ? (deviceBooksStore.getState().localBookmarksByUser[resolvedUserKey] ?? {})
      : {};
    const savedId =
      record?.id ??
      findBookmarkAtStartSecond(Object.values(recordsForUser), libraryItemId, draft.positionSeconds)?.id ??
      null;
    if (savedId) {
      savedIdRef.current = savedId;
      setSavedBookmarkId(savedId);
    }
    return savedId;
  };

  /** Save the draft (asking before replacing a bookmark on the same second). */
  const save = async (options: { successMessage: string }): Promise<boolean> => {
    if (!libraryItemId || !draft.title.trim() || isBusy) return false;
    const colliding = findBookmarkAtStartSecond(
      Object.values(localBookmarksForUser ?? {}),
      libraryItemId,
      draft.positionSeconds,
      { ignoreBookmarkId: record?.id ?? null },
    );
    if (colliding && !(await confirmReplace(colliding))) return false;
    setIsSaving(true);
    try {
      await playerService.restoreListeningPositionAfterPreview();
      await persist(colliding);
      toast.success(options.successMessage);
      return true;
    } catch (error) {
      console.warn("[BookBookmarkSheet] Failed to save bookmark", error);
      toast.error("Unable to save bookmark");
      return false;
    } finally {
      setIsSaving(false);
    }
  };

  const requestClose = useCallback(() => {
    Keyboard.dismiss();
    setIsClosing(true);
  }, []);

  usePreventRemove(guardDismiss, () => {
    Keyboard.dismiss();
    Alert.alert(
      lifecycle === "new" ? "Save this bookmark?" : "Save your changes?",
      lifecycle === "new" ? "You haven't saved it yet." : "Your changes haven't been saved.",
      [
        { text: "Keep Editing", style: "cancel" },
        {
          text: "Discard",
          style: "destructive",
          onPress: () => setIsClosing(true),
        },
        {
          text: "Save",
          onPress: () => {
            void save({ successMessage: isClip ? "Clip saved" : "Bookmark saved" }).then((saved) => {
              if (saved) setIsClosing(true);
            });
          },
        },
      ],
    );
  });

  // Every close (header buttons and the dismiss prompt) lifts the guard first, then
  // goes back two frames later, once the navigator has seen it lifted. Re-sending the
  // prompt's blocked action instead just re-triggered the prompt.
  useEffect(() => {
    if (!isClosing) return;
    void finishPlayback();
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => router.back());
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, [finishPlayback, isClosing]);

  // --- Export (live against the current draft range) -----------------------
  const exportPlan = useMemo(() => {
    if (!isClip || !libraryItemId) return null;
    return resolveClipExportSourcePlan({
      libraryItemId,
      downloadInfo,
      itemDetails,
      range: { startTimeSeconds: committedRange.startSeconds, endTimeSeconds: committedRange.endSeconds },
    });
  }, [committedRange.endSeconds, committedRange.startSeconds, downloadInfo, isClip, itemDetails, libraryItemId]);
  const hasDownloadedAudio = Boolean(downloadInfo?.audioTracks.length);
  const audioAvailability = resolveClipExportAvailability(exportPlan, { hasDownloadedAudio });
  const transcriptAvailability = resolveClipTranscriptionAvailability(exportPlan, { hasDownloadedAudio });
  const [isTranscribed, setIsTranscribed] = useState(false);
  const clipEndForCoverage = isClip ? committedRange.endSeconds : null;
  useEffect(() => {
    if (!libraryItemId || clipEndForCoverage === null) {
      setIsTranscribed(false);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      void isClipRangeTranscribed({ libraryItemId, endSeconds: clipEndForCoverage })
        .catch(() => false)
        .then((covered) => {
          if (!cancelled) setIsTranscribed(covered);
        });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [clipEndForCoverage, libraryItemId]);

  const activeDownload = Boolean(libraryItemId && activeDownloadLibraryItemId === libraryItemId);
  const hasTitle = Boolean(draft.title.trim());
  const audioUnavailableReason = activeDownload
    ? "Download is still finishing"
    : audioAvailability.available
      ? null
      : audioAvailability.reason;
  const transcriptUnavailableReason = activeDownload
    ? "Download is still finishing"
    : isTranscribed
      ? null
      : process.env.EXPO_OS !== "ios"
        ? "Clip Transcription is unavailable on this platform"
        : transcriptAvailability.available
          ? null
          : transcriptAvailability.reason;
  const canExportAudio = isClip && hasTitle && !isBusy && !audioUnavailableReason;
  const canExportTranscript = isClip && hasTitle && !isBusy && !transcriptUnavailableReason;
  const willSaveFirst = lifecycle === "new" || lifecycle === "dirty";
  const bookTitle = itemDetails?.title ?? itemDetails?.media?.metadata?.title ?? "Book";

  /** Exports share what is saved, so a new or edited clip is saved first. */
  const ensureSavedForExport = async () => {
    if (!willSaveFirst) return true;
    return save({ successMessage: "Saved to Bookmarks so it can be shared" });
  };

  const handleExportAudio = async () => {
    if (!canExportAudio || !exportPlan || !audioAvailability.available) {
      if (audioUnavailableReason) toast.info(audioUnavailableReason);
      return;
    }
    if (!(await ensureSavedForExport())) return;
    let fileUri: string | null = null;
    setIsExporting(true);
    try {
      await playerService.restoreListeningPositionAfterPreview();
      const result = await extractClipExportFile({
        plan: exportPlan,
        bookTitle,
        bookmarkTitle: draft.title.trim(),
        outputFormat: audioAvailability.outputFormat,
      });
      fileUri = result.fileUri;
      if (!(await Sharing.isAvailableAsync())) {
        toast.info("Sharing is not available on this device");
        return;
      }
      await Sharing.shareAsync(fileUri, {
        dialogTitle: "Share clip",
        mimeType: result.mimeType,
        UTI: result.uti,
      });
    } catch (error) {
      console.warn("[BookBookmarkSheet] Failed to export clip", error);
      toast.error(getClipExportErrorMessage(error));
    } finally {
      setIsExporting(false);
      await deleteClipExportFile(fileUri);
    }
  };

  const handleExportTranscript = async () => {
    if (!canExportTranscript || !libraryItemId) {
      if (transcriptUnavailableReason) toast.info(transcriptUnavailableReason);
      return;
    }
    if (!(await ensureSavedForExport())) return;
    const range = {
      startTimeSeconds: committedRange.startSeconds,
      endTimeSeconds: committedRange.endSeconds,
    };
    let fileUri: string | null = null;
    let stage: ClipTranscriptExportStage = "unknown";
    try {
      setIsExportingTranscript(true);
      stage = "restore_listening_position";
      await playerService.restoreListeningPositionAfterPreview();
      stage = "derive_clip_text";
      const derived = await deriveClipTextForRange({
        libraryItemId,
        startSeconds: range.startTimeSeconds,
        endSeconds: range.endTimeSeconds,
      });
      let text: string;
      let source: ClipTextSource;
      let sectionTitle: string | null = null;
      if (derived.covered) {
        text = derived.text;
        source = "transcript";
        sectionTitle = await resolveSectionTitle(libraryItemId, range.startTimeSeconds);
      } else {
        if (!transcriptAvailability.available) throw new Error(transcriptAvailability.reason);
        if (!exportPlan) throw new Error("Downloaded audio is unavailable");
        stage = "transcribe_clip";
        const transcription = await transcribeClipSourcePlan({ plan: exportPlan });
        if (!transcription.text.trim()) throw new Error("Clip Transcription did not return text");
        text = transcription.text;
        source = "recognized";
      }
      stage = "create_export_file";
      const result = await createClipTranscriptExportFile({
        bookTitle,
        bookmarkTitle: draft.title.trim(),
        range,
        text,
        source,
        sectionTitle,
        note: draft.localNote.trim() || null,
      });
      fileUri = result.fileUri;
      stage = "check_sharing";
      if (!(await Sharing.isAvailableAsync())) {
        toast.info("Sharing is not available on this device");
        return;
      }
      stage = "share_export_file";
      await Sharing.shareAsync(fileUri, {
        dialogTitle: "Share clip text",
        mimeType: result.mimeType,
        UTI: result.uti,
      });
    } catch (error) {
      console.warn("[BookBookmarkSheet] Failed to export clip transcript", error);
      logClipTranscriptExportFailure({
        trigger: "book_bookmark_edit",
        libraryItemId,
        bookTitle,
        bookmarkId: savedIdRef.current ?? "unsaved",
        bookmarkTitle: draft.title.trim(),
        range,
        stage,
        error,
      });
      toast.error(getClipTranscriptExportErrorMessage(error));
    } finally {
      setIsExportingTranscript(false);
      await deleteClipTranscriptExportFile(fileUri);
    }
  };

  // --- Editing actions -----------------------------------------------------
  const setWindowAround = (range: ClipRange, nextKind: BookmarkSheetKind) => {
    setStoredWindow(
      nextKind === "clip"
        ? fitWindowToRange(range, durationSeconds)
        : resolveInitialWindow({ kind: "point", range, durationSeconds }),
    );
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
      commitRange("clip", range);
      setWindowAround(range, "clip");
      void refreshSuggestedTitle(range.startSeconds, "clip");
      return;
    }
    commitRange("point", { startSeconds: draft.positionSeconds, endSeconds: draft.positionSeconds });
    void refreshSuggestedTitle(draft.positionSeconds, "point");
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

  const handleDragEnd = (edge: TapeEdge, rawStart: number, rawEnd: number) => {
    if (edge === "pin") {
      const pin = quantizePointSeconds(snapEdge(rawStart), durationSeconds);
      pinMovedRef.current = true;
      commitRange("point", { startSeconds: pin, endSeconds: pin });
      void refreshSuggestedTitle(pin, "point");
      return;
    }
    const snapped =
      edge === "start"
        ? { startSeconds: snapEdge(rawStart), endSeconds: rawEnd }
        : { startSeconds: rawStart, endSeconds: snapEdge(rawEnd) };
    const range = quantizeClipRange(clampClipRange(snapped, durationSeconds, edge), durationSeconds);
    commitRange("clip", range);
    if (edge === "start") void refreshSuggestedTitle(range.startSeconds, "clip");
  };

  const handleNudge = (edge: TapeEdge, delta: number) => {
    if (edge === "pin" || !isClip) {
      const pin = quantizePointSeconds(draft.positionSeconds + delta, durationSeconds);
      pinMovedRef.current = true;
      commitRange("point", { startSeconds: pin, endSeconds: pin });
      void refreshSuggestedTitle(pin, "point");
      return;
    }
    const moved =
      edge === "start"
        ? { startSeconds: committedRange.startSeconds + delta, endSeconds: committedRange.endSeconds }
        : { startSeconds: committedRange.startSeconds, endSeconds: committedRange.endSeconds + delta };
    const range = quantizeClipRange(clampClipRange(moved, durationSeconds, edge), durationSeconds);
    commitRange("clip", range);
    if (edge === "start") void refreshSuggestedTitle(range.startSeconds, "clip");
  };

  const handleMarkIn = () => {
    const at = playheadSeconds;
    if (!isClip) {
      const pin = quantizePointSeconds(at, durationSeconds);
      pinMovedRef.current = true;
      commitRange("point", { startSeconds: pin, endSeconds: pin });
      void refreshSuggestedTitle(pin, "point");
      return;
    }
    // Marking in past the end starts a fresh clip there rather than squashing it.
    const range =
      at > committedRange.endSeconds - MIN_CLIP_SECONDS
        ? clampClipRange({ startSeconds: at, endSeconds: at + CLIP_SEED_SECONDS }, durationSeconds, "end")
        : clampClipRange({ startSeconds: at, endSeconds: committedRange.endSeconds }, durationSeconds, "start");
    const quantized = quantizeClipRange(range, durationSeconds);
    commitRange("clip", quantized);
    void refreshSuggestedTitle(quantized.startSeconds, "clip");
  };

  const handleMarkOut = () => {
    const at = playheadSeconds;
    const start = committedRange.startSeconds;
    let range: ClipRange;
    if (!isClip) {
      // "Make Clip": from the pin to the playhead when that is a real span, else the seed.
      if (at >= start + MIN_CLIP_SECONDS) {
        range = { startSeconds: start, endSeconds: at };
      } else {
        changeKind("clip");
        return;
      }
    } else if (at < start + MIN_CLIP_SECONDS) {
      // Marking out before the start ends a fresh clip there.
      range = { startSeconds: Math.max(0, at - CLIP_SEED_SECONDS), endSeconds: at };
    } else {
      range = { startSeconds: start, endSeconds: at };
    }
    const quantized = quantizeClipRange(clampClipRange(range, durationSeconds, "end"), durationSeconds);
    commitRange("clip", quantized);
    if (!isClip) setWindowAround(quantized, "clip");
    void refreshSuggestedTitle(quantized.startSeconds, "clip");
  };

  const handlePlayToggle = () => {
    if (previewIsPlaying) {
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
  const handleReset = () => {
    const start = committedRange.startSeconds;
    setCursorSeconds(start);
    if (previewIsPlaying || previewIsLoading) {
      void startPreview(isClip ? "clip" : "point", start, isClip ? committedRange.endSeconds : null);
      return;
    }
    if (isOurPreview) void playerService.restoreListeningPositionAfterPreview();
  };

  /** The playhead dot was dragged: move there, and keep listening from there if playing. */
  const handlePlayheadMove = (seconds: number) => {
    setCursorSeconds(seconds);
    if (previewIsPlaying || previewIsLoading) {
      void startPreview("point", seconds, null);
      return;
    }
    if (isOurPreview) void playerService.restoreListeningPositionAfterPreview();
  };

  /** Last 5s: hear how the clip ends. */
  const handlePlayTail = () => {
    if (!isClip) return;
    const tail = resolvePreviewTailRange(committedRange);
    setCursorSeconds(tail.startSeconds);
    void startPreview("clip", tail.startSeconds, tail.endSeconds);
  };

  const handleTap = (seconds: number) => {
    setCursorSeconds(seconds);
    // While listening, a tap jumps the listening; otherwise it just places the playhead.
    if (previewIsPlaying) void startPreview("point", seconds, null);
  };

  const handleZoom = (span: number | "fit") => {
    if (!trimWindow) return;
    if (span === "fit") {
      setWindowAround(committedRange, kind);
      return;
    }
    const focus = isClip ? (committedRange.startSeconds + committedRange.endSeconds) / 2 : committedRange.startSeconds;
    setStoredWindow(zoomWindowAround({ window: trimWindow, nextSpanSeconds: span, focusSeconds: focus, durationSeconds }));
  };

  const handleRevert = () => {
    if (!record) return;
    draft.seedFromBookmark(record);
    setTitleIsSuggested(false);
    setLiveRange(null);
    setRangeVersion((version) => version + 1);
    setWindowAround(
      {
        startSeconds: record.startTimeSeconds,
        endSeconds: record.kind === "clip" ? (record.endTimeSeconds ?? record.startTimeSeconds) : record.startTimeSeconds,
      },
      record.kind,
    );
  };

  if (!trimWindow) {
    return <View style={{ flex: 1 }} />;
  }

  const chapterLabel = findChapterAt(chapters, shownRange.startSeconds)?.title ?? null;

  return (
    <BookmarkSheetView
      model={{
        lifecycle,
        recordFound: mode === "add" || Boolean(record),
        isSaving,
        kind,
        title: draft.title,
        titleIsSuggested,
        note: draft.localNote,
        startSeconds: shownRange.startSeconds,
        endSeconds: shownRange.endSeconds,
        durationSeconds,
        window: trimWindow,
        rangeVersion,
        playheadSeconds: previewAvailability.available ? playheadSeconds : null,
        listeningSeconds: isActiveItem ? activePositionMs / 1000 : null,
        chapterStartsSeconds,
        chapterLabel,
        preview: {
          available: previewAvailability.available,
          reason: previewAvailability.available
            ? null
            : "Previews need this book playing. You can still edit and save.",
          isPlaying: previewIsPlaying,
          isLoading: previewIsLoading,
        },
        export: isClip
          ? {
              canExportAudio,
              canExportTranscript,
              isExportingAudio: isExporting,
              isExportingTranscript,
              audioUnavailableReason,
              transcriptUnavailableReason,
              willSaveFirst,
            }
          : null,
      }}
      actions={{
        onCancel: requestClose,
        onDone: requestClose,
        onRevert: handleRevert,
        onSave: () => {
          void save({ successMessage: isClip ? "Clip saved" : "Bookmark saved" }).then((saved) => {
            if (saved) requestClose();
          });
        },
        onTitleChange: (value) => {
          titleRequestRef.current += 1;
          setTitleIsSuggested(false);
          draft.setTitle(value);
        },
        onNoteChange: draft.setLocalNote,
        onKindChange: changeKind,
        onWindowChange: setStoredWindow,
        onDragStart: () => {
          if (previewIsPlaying) void playerService.pauseTemporaryPlayback();
        },
        onDragChange: (edge, startSeconds, endSeconds) =>
          setLiveRange(
            edge === "pin"
              ? { startSeconds: Math.round(startSeconds), endSeconds: Math.round(startSeconds) }
              : { startSeconds: Math.floor(startSeconds), endSeconds: Math.ceil(endSeconds) },
          ),
        onDragEnd: handleDragEnd,
        onTapSeconds: handleTap,
        onPlayToggle: handlePlayToggle,
        onMarkIn: handleMarkIn,
        onMarkOut: handleMarkOut,
        onNudge: handleNudge,
        onZoom: handleZoom,
        onReset: handleReset,
        onPlayheadMove: handlePlayheadMove,
        onPlayTail: handlePlayTail,
        onExportAudio: () => void handleExportAudio(),
        onExportTranscript: () => void handleExportTranscript(),
      }}
    />
  );
};
