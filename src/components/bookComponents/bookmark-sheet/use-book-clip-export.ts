import type { ClipRange } from "@/bookmarks/bookmark-sheet-model";
import type { BookmarkSheetExportModel } from "@/components/bookmarks/bookmark-sheet-view";
import { useClipShare } from "@/components/bookmarks/use-clip-share";
import { resolveClipExportAvailability, resolveClipExportSourcePlan } from "@/sharing/clip-export";
import type { DownloadInfo } from "@/store/device-books-store";
import {
  deriveClipTextForRange,
  isClipRangeTranscribed,
  resolveClipTranscriptionAvailability,
  resolveExportClipRange,
  resolveSectionTitle,
  transcribeClipSourcePlan,
} from "@/transcription";
import { logClipTranscriptExportFailure } from "@/transcription/clip-transcript-export-log";
import { useEffect, useMemo, useState } from "react";
import { toast } from "react-native-sonner";

type ItemDetails = Parameters<typeof resolveClipExportSourcePlan>[0]["itemDetails"];

/**
 * Sharing a book clip from the Bookmark Sheet, live against the draft's range.
 * Exports share what is saved, so a new or edited clip is saved first
 * (`ensureSaved`). Text comes from the Book Transcript when it covers the clip,
 * otherwise from Clip Transcription of the downloaded audio.
 */
export const useBookClipExport = ({
  libraryItemId,
  isClip,
  range,
  title,
  note,
  bookTitle,
  downloadInfo,
  itemDetails,
  isDownloading,
  isSaving,
  hasUnsavedDraft,
  savedBookmarkId,
  ensureSaved,
}: {
  libraryItemId: string | undefined;
  isClip: boolean;
  range: ClipRange;
  title: string;
  note: string;
  bookTitle: string;
  downloadInfo: DownloadInfo | undefined;
  itemDetails: ItemDetails;
  isDownloading: boolean;
  isSaving: boolean;
  hasUnsavedDraft: boolean;
  savedBookmarkId: () => string | null;
  ensureSaved: () => Promise<boolean>;
}) => {
  const share = useClipShare({ logTag: "BookBookmarkSheet" });
  const isBusy = isSaving || share.isExportingAudio || share.isExportingTranscript;

  const plan = useMemo(() => {
    if (!isClip || !libraryItemId) return null;
    return resolveClipExportSourcePlan({
      libraryItemId,
      downloadInfo,
      itemDetails,
      range: { startTimeSeconds: range.startSeconds, endTimeSeconds: range.endSeconds },
    });
  }, [range.endSeconds, range.startSeconds, downloadInfo, isClip, itemDetails, libraryItemId]);
  const hasDownloadedAudio = Boolean(downloadInfo?.audioTracks.length);
  const audioAvailability = resolveClipExportAvailability(plan, { hasDownloadedAudio });
  const transcriptAvailability = resolveClipTranscriptionAvailability(plan, { hasDownloadedAudio });

  // Whether the Book Transcript already covers the clip (debounced while trimming).
  const [isTranscribed, setIsTranscribed] = useState(false);
  const clipEndForCoverage = isClip ? range.endSeconds : null;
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

  const hasTitle = Boolean(title.trim());
  const audioUnavailableReason = isDownloading
    ? "Download is still finishing"
    : audioAvailability.available
      ? null
      : audioAvailability.reason;
  const transcriptUnavailableReason = isDownloading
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

  const exportAudio = async () => {
    if (!canExportAudio || !plan || !audioAvailability.available) {
      if (audioUnavailableReason) toast.info(audioUnavailableReason);
      return;
    }
    if (!(await ensureSaved())) return;
    // Cut at the silence between sentences rather than the whole-second bounds.
    // The trim only moves inward within one track, so a trimmed plan can only
    // be missing if something odd happened; fall back to the untrimmed one.
    const exportRange = await resolveExportClipRange({
      libraryItemId: plan.libraryItemId,
      startSeconds: range.startSeconds,
      endSeconds: range.endSeconds,
    });
    const trimmedPlan =
      exportRange.startSeconds === range.startSeconds && exportRange.endSeconds === range.endSeconds
        ? plan
        : resolveClipExportSourcePlan({
            libraryItemId: plan.libraryItemId,
            downloadInfo,
            itemDetails,
            range: {
              startTimeSeconds: exportRange.startSeconds,
              endTimeSeconds: exportRange.endSeconds,
            },
          });
    const exportPlan =
      trimmedPlan && !trimmedPlan.requiresConcatenation ? trimmedPlan : plan;
    await share.shareAudio({
      plan: exportPlan,
      bookTitle,
      bookmarkTitle: title.trim(),
      outputFormat: audioAvailability.outputFormat,
      dialogTitle: "Share clip",
    });
  };

  const exportTranscript = async () => {
    if (!canExportTranscript || !libraryItemId) {
      if (transcriptUnavailableReason) toast.info(transcriptUnavailableReason);
      return;
    }
    if (!(await ensureSaved())) return;
    const exportRange = { startTimeSeconds: range.startSeconds, endTimeSeconds: range.endSeconds };
    const bookmarkTitle = title.trim();
    await share.shareTranscript({
      dialogTitle: "Share clip text",
      buildInput: async (markStage) => {
        markStage("derive_clip_text");
        const derived = await deriveClipTextForRange({
          libraryItemId,
          startSeconds: exportRange.startTimeSeconds,
          endSeconds: exportRange.endTimeSeconds,
        });
        const base = { bookTitle, bookmarkTitle, range: exportRange, note: note.trim() || null };
        if (derived.covered) {
          return {
            ...base,
            text: derived.text,
            source: "transcript",
            sectionTitle: await resolveSectionTitle(libraryItemId, exportRange.startTimeSeconds),
          };
        }
        if (!transcriptAvailability.available) throw new Error(transcriptAvailability.reason);
        if (!plan) throw new Error("Downloaded audio is unavailable");
        markStage("transcribe_clip");
        const transcription = await transcribeClipSourcePlan({ plan });
        if (!transcription.text.trim()) throw new Error("Clip Transcription did not return text");
        return { ...base, text: transcription.text, source: "recognized", sectionTitle: null };
      },
      onError: (error, stage) =>
        logClipTranscriptExportFailure({
          trigger: "book_bookmark_edit",
          libraryItemId,
          bookTitle,
          bookmarkId: savedBookmarkId() ?? "unsaved",
          bookmarkTitle,
          range: exportRange,
          stage,
          error,
        }),
    });
  };

  const model: BookmarkSheetExportModel | null = isClip
    ? {
        canExportAudio,
        canExportTranscript,
        isExportingAudio: share.isExportingAudio,
        isExportingTranscript: share.isExportingTranscript,
        audioUnavailableReason,
        transcriptUnavailableReason,
        willSaveFirst: hasUnsavedDraft,
      }
    : null;

  return {
    model,
    isExporting: share.isExportingAudio || share.isExportingTranscript,
    exportAudio,
    exportTranscript,
  };
};
