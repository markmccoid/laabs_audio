import { useResolvedListeningOwnerKey } from "@/auth/listening-owner";
import {
  areBookmarkDraftAndRecordEqual,
  findBookmarkAtStartSecond,
} from "@/bookmarks/bookmark-contracts";
import {
  findChapterAt,
  MIN_CLIP_SECONDS,
  resolveBookmarkSheetLifecycle,
} from "@/bookmarks/bookmark-sheet-model";
import { BookmarkSheetView } from "@/components/bookmarks/bookmark-sheet-view";
import { useGetItemDetails } from "@/hooks/abs-data-hooks";
import {
  playerService,
  resolveTemporaryPlaybackAvailability,
  usePlaybackStore,
} from "@/player";
import {
  deviceBooksStore,
  useDeviceBooksActions,
  useDeviceBooksStore,
  type LocalBookmarkRecord,
} from "@/store/device-books-store";
import type { Bookmark } from "@/types/absTypes";
import { router, useLocalSearchParams, usePreventRemove } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Keyboard, View } from "react-native";
import { toast } from "react-native-sonner";
import { useBookmarkSheetDraft, type BookmarkSheetDraft } from "./book-addbookmark-draft-context";
import { useBookClipExport } from "./bookmark-sheet/use-book-clip-export";
import { useBookmarkSheetPlayback } from "./bookmark-sheet/use-bookmark-sheet-playback";
import { useBookmarkSheetRange } from "./bookmark-sheet/use-bookmark-sheet-range";
import { useSuggestedTitle, type SheetChapter } from "./bookmark-sheet/use-suggested-title";

/**
 * The unified two-detent Bookmark Sheet for books, in "add" (new) and "detail"
 * (saved) modes — Audiobooks, Imported Audiobooks and Read-Along Clip Selections.
 *
 * This component is the composition point: it resolves the book, its record and its
 * chapters, owns saving and the close guard, and wires the focused hooks to the
 * presentational `BookmarkSheetView`:
 * - `useBookmarkSheetRange` — the pin or clip, every edit to it, and the Trim Window
 * - `useBookmarkSheetPlayback` — pause on open, previews, hand-back on close
 * - `useSuggestedTitle` — the title that follows the start until the listener types
 * - `useBookClipExport` — sharing the clip's audio or text
 */

const FALLBACK_DURATION_SECONDS = 16 * 60 * 60;
const NO_BOOK_MESSAGE = "No active book is loaded. Start playback, then reopen this sheet.";

const resolveParam = (value: string | string[] | undefined) =>
  Array.isArray(value) ? value[0] : value;

const isDraftEqualToRecord = (draft: BookmarkSheetDraft, record: LocalBookmarkRecord) =>
  areBookmarkDraftAndRecordEqual(
    {
      kind: draft.kind === "clip" && draft.clipEndSeconds !== null ? "clip" : "point",
      title: draft.title,
      note: draft.localNote,
      startTimeSeconds: draft.positionSeconds,
      endTimeSeconds: draft.clipEndSeconds,
    },
    { ...record, endTimeSeconds: record.endTimeSeconds ?? null },
  );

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
  const draft = useBookmarkSheetDraft();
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

  // --- Book context ---------------------------------------------------------
  const activeLibraryItemId = usePlaybackStore((state) => state.libraryItemId);
  const activeEpisodeId = usePlaybackStore((state) => state.episodeId);
  const activeQueueLength = usePlaybackStore((state) => state.queue.length);
  const activeDurationMs = usePlaybackStore((state) => state.durationMs);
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
  const bookTitle = itemDetails?.title ?? itemDetails?.media?.metadata?.title ?? "Book";

  const previewAvailability = resolveTemporaryPlaybackAvailability({
    targetLibraryItemId: libraryItemId,
    targetEpisodeId: null,
    activeLibraryItemId,
    activeEpisodeId,
    activeQueueLength,
  });

  // --- Focused hooks ---------------------------------------------------------
  const openingKind = draft.kind === "clip" && draft.clipEndSeconds !== null ? "clip" : "point";
  const title = useSuggestedTitle({
    libraryItemId,
    chapters,
    suggestOnOpen: mode === "add",
    openingStart: { startSeconds: draft.positionSeconds, kind: openingKind },
    setTitle: draft.setTitle,
  });
  const range = useBookmarkSheetRange({
    draft,
    mode,
    // A missing record still needs a window so the "not found" state can render.
    ready: seeded || (mode === "detail" && !record),
    durationSeconds,
    chapterStartsSeconds,
    onStartChanged: (startSeconds, kind) => void title.refresh(startSeconds, kind),
  });
  const { isClip } = range;
  const playback = useBookmarkSheetPlayback({
    libraryItemId,
    previewAvailable: previewAvailability.available,
    previewUnavailableReason: previewAvailability.reason ?? null,
    isClip,
    committedRange: range.committedRange,
    restingSeconds: range.shownRange.startSeconds,
  });

  // --- Saving ----------------------------------------------------------------
  const [isSaving, setIsSaving] = useState(false);
  const [isClosing, setIsClosing] = useState(false);
  const hasUnsavedDraft = record ? !isDraftEqualToRecord(draft, record) : true;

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

  const savingRef = useRef(false);
  /** Save the draft (asking before replacing a bookmark on the same second). */
  const save = async (options: { successMessage: string }): Promise<boolean> => {
    if (savingRef.current) return false;
    if (!libraryItemId) {
      toast.info(NO_BOOK_MESSAGE);
      return false;
    }
    if (!draft.title.trim()) {
      toast.info("Add a title to save");
      return false;
    }
    const colliding = findBookmarkAtStartSecond(
      Object.values(localBookmarksForUser ?? {}),
      libraryItemId,
      draft.positionSeconds,
      { ignoreBookmarkId: record?.id ?? null },
    );
    if (colliding && !(await confirmReplace(colliding))) return false;
    savingRef.current = true;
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
      savingRef.current = false;
      setIsSaving(false);
    }
  };
  const saveMessage = isClip ? "Clip saved" : "Bookmark saved";

  const clipExport = useBookClipExport({
    libraryItemId,
    isClip,
    range: range.committedRange,
    title: draft.title,
    note: draft.localNote,
    bookTitle,
    downloadInfo,
    itemDetails,
    isDownloading: Boolean(libraryItemId && activeDownloadLibraryItemId === libraryItemId),
    isSaving,
    hasUnsavedDraft,
    savedBookmarkId: () => savedIdRef.current,
    ensureSaved: () =>
      hasUnsavedDraft ? save({ successMessage: "Saved to Bookmarks so it can be shared" }) : Promise.resolve(true),
  });

  // --- Lifecycle and closing ---------------------------------------------------
  const isBusy = isSaving || clipExport.isExporting;
  const lifecycle = resolveBookmarkSheetLifecycle({
    hasSavedRecord: Boolean(record),
    isDirty: hasUnsavedDraft,
    isBusy,
  });
  const userTouchedNewDraft = !title.isSuggested || Boolean(draft.localNote.trim()) || range.rangeTouched;
  const guardDismiss =
    !isClosing && (lifecycle === "dirty" || (lifecycle === "new" && userTouchedNewDraft && mode === "add"));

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
        { text: "Discard", style: "destructive", onPress: () => setIsClosing(true) },
        {
          text: "Save",
          onPress: () => {
            void save({ successMessage: saveMessage }).then((saved) => {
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
  const { finishPlayback } = playback;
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

  const handleRevert = () => {
    if (!record) return;
    draft.seedFromBookmark(record);
    title.keepCurrentTitle();
    range.showRecord(record);
  };

  if (!range.trimWindow) {
    return <View style={{ flex: 1 }} />;
  }

  const unavailableMessage = !libraryItemId
    ? NO_BOOK_MESSAGE
    : mode === "detail" && !record
      ? "Bookmark not found."
      : null;

  return (
    <BookmarkSheetView
      model={{
        lifecycle,
        unavailableMessage,
        isSaving,
        kind: range.kind,
        title: draft.title,
        titleIsSuggested: title.isSuggested,
        note: draft.localNote,
        startSeconds: range.shownRange.startSeconds,
        endSeconds: range.shownRange.endSeconds,
        durationSeconds,
        window: range.trimWindow,
        rangeVersion: range.rangeVersion,
        playheadSeconds: previewAvailability.available ? playback.playheadSeconds : null,
        chapterStartsSeconds,
        chapterLabel: findChapterAt(chapters, range.shownRange.startSeconds)?.title ?? null,
        preview: {
          available: previewAvailability.available,
          reason: previewAvailability.available
            ? null
            : "Previews need this book playing. You can still edit and save.",
          isPlaying: playback.isPlaying,
          isLoading: playback.isLoading,
        },
        export: clipExport.model,
      }}
      actions={{
        onCancel: requestClose,
        onDone: requestClose,
        onRevert: handleRevert,
        onSave: () => {
          void save({ successMessage: saveMessage }).then((saved) => {
            if (saved) requestClose();
          });
        },
        onTitleChange: title.setUserTitle,
        onNoteChange: draft.setLocalNote,
        onKindChange: range.changeKind,
        onWindowChange: range.setWindow,
        onDragStart: playback.pauseForEdit,
        onDragChange: range.showDrag,
        onDragEnd: range.endDrag,
        onDragCancel: range.cancelDrag,
        onTapSeconds: playback.tapAt,
        onPlayToggle: playback.togglePlay,
        onMarkIn: () => range.markIn(playback.playheadSeconds),
        onMarkOut: () => range.markOut(playback.playheadSeconds),
        onNudge: range.nudge,
        onNudgeEdgeSelect: (edge) => range.revealEdge(edge),
        onZoom: range.zoom,
        onReset: () => {
          range.revealStart();
          playback.reset();
        },
        onPlayheadMove: playback.movePlayhead,
        onPlayTail: () => {
          range.revealTail();
          playback.playTail();
        },
        onExportAudio: () => void clipExport.exportAudio(),
        onExportTranscript: () => void clipExport.exportTranscript(),
      }}
    />
  );
};
