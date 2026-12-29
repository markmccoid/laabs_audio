import type { LibraryItemSummary } from "@/api/library-items-api";
import { getBookTranscriptStatus } from "@/data/sqlite/shadow-db-transcripts";
import { exportTranscriptEpub, TranscriptEpubExportError } from "@/sharing/transcript-epub-export";
import {
  selectIsBookFullyDownloaded,
  useDeviceBooksActions,
  useDeviceBooksStore,
} from "@/store/device-books-store";
import type { BookDetailRouteSource } from "@/navigation/book-links";
import { playerService } from "@/player";
import { useThemeColors } from "@/theme/use-app-theme";
import { cancelBookDownload, enqueueBookDownload, retryBookDownload } from "@/downloads/book-downloads";
import { useDownloadBlockReason } from "@/downloads/download-conditions";
import { DOWNLOAD_BLOCK_LABELS } from "@/downloads/download-labels";
import { useBookDownloadItem, useDownloadProgress } from "@/downloads/use-book-download";
import { router } from "expo-router";
import { Alert, Pressable, Text, View } from "react-native";
import { toast } from "react-native-sonner";

const formatPercent = (value: number | undefined) => {
  if (!Number.isFinite(value)) return "0%";
  return `${Math.max(0, Math.min(100, value as number))}%`;
};

/**
 * Ask the user what should happen to this book's Book Transcript before its
 * download is deleted — the Transcript dies with the download (CONTEXT.md
 * lifetime rule), so a complete transcript gets one last Transcript EPUB Export
 * offer. Resolves `true` when the deletion should go ahead.
 *
 * Dismissing the iOS share sheet is NOT a cancellation: only an export FAILURE
 * sends the user back to the choice.
 */
const confirmTranscriptBeforeDelete = async (libraryItemId: string): Promise<boolean> => {
  const transcript = await getBookTranscriptStatus(libraryItemId).catch(() => null);
  if (!transcript) return true;

  if (transcript.status === "in_progress") {
    return new Promise<boolean>((resolve) => {
      Alert.alert(
        "Stop transcription?",
        "Deleting will stop and discard the in-progress transcription for this book.",
        [
          { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
          { text: "Continue", style: "destructive", onPress: () => resolve(true) },
        ],
        { cancelable: true, onDismiss: () => resolve(false) },
      );
    });
  }

  if (transcript.status !== "complete") return true;

  return new Promise<boolean>((resolve) => {
    Alert.alert(
      "Delete transcript too?",
      "Removing this download also removes its transcript. Export it as an EPUB first?",
      [
        {
          text: "Export EPUB then delete",
          onPress: () => {
            void exportTranscriptEpub({ libraryItemId })
              .then(() => resolve(true))
              .catch(async (error: unknown) => {
                toast.error("Export failed", {
                  description:
                    error instanceof TranscriptEpubExportError || error instanceof Error
                      ? error.message
                      : undefined,
                });
                // Export failed — re-ask rather than silently destroying the transcript.
                resolve(await confirmTranscriptBeforeDelete(libraryItemId));
              });
          },
        },
        {
          text: "Delete without exporting",
          style: "destructive",
          onPress: () => resolve(true),
        },
        { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
};

type Props = {
  libraryItemId?: string;
  summary?: LibraryItemSummary | null;
  context?: "inline" | "sheet";
  sourceBookRoute?: BookDetailRouteSource | null;
  /** Set when the book should also be transcribed once it has downloaded. */
  transcribeLocale?: string | null;
};

const DownloadControls = ({
  libraryItemId,
  summary,
  context = "inline",
  sourceBookRoute,
  transcribeLocale = null,
}: Props) => {
  const themeColors = useThemeColors();
  const { deleteDownloadedBookData } = useDeviceBooksActions();
  const isDownloaded = useDeviceBooksStore((state) => {
    if (!libraryItemId) return false;
    return selectIsBookFullyDownloaded(state, libraryItemId);
  });
  const item = useBookDownloadItem(libraryItemId);
  const progress = useDownloadProgress(item?.id);
  const blockReason = useDownloadBlockReason();
  const hasFailed = item?.status === "failed";
  const showDownloadingState = Boolean(item) && !hasFailed && !isDownloaded;
  const isBookDownloadsSheet = context === "sheet";
  const progressValue = progress?.percent ?? 0;
  const isCancelling = progress?.phase === "cancelling";
  const statusLabel = isCancelling
    ? "Cancelling download..."
    : progress?.phase === "finalizing"
      ? "Finishing up..."
      : item?.status === "downloading"
        ? "Downloading"
        : blockReason
          ? DOWNLOAD_BLOCK_LABELS[blockReason]
          : "Waiting for its turn";

  const handleDownload = () => {
    if (!libraryItemId) return;
    if (item) {
      retryBookDownload(item.id);
      return;
    }
    enqueueBookDownload({
      libraryItemId,
      title: summary?.title,
      author: summary?.author,
      sourceBookRoute,
      transcribeLocale,
    });
  };

  const handleDelete = async () => {
    if (!libraryItemId) return;
    // The Book Transcript dies with the download — offer the export first.
    const shouldDelete = await confirmTranscriptBeforeDelete(libraryItemId);
    if (!shouldDelete) return;
    const playbackSnapshot = await playerService.prepareForDownloadedBookDeletion(libraryItemId);
    await deleteDownloadedBookData(libraryItemId);
    await playerService.resumeAfterDownloadedBookDeletion(playbackSnapshot);
    if (isBookDownloadsSheet) {
      router.back();
    }
  };

  return (
    <View
      className="z-10"
      style={{
        borderRadius: 20,
        borderCurve: "continuous",
        borderWidth: 1,
        borderColor: themeColors.border,
        backgroundColor: themeColors.surface,
        padding: 16,
        gap: 10,
        boxShadow: "0 10px 22px rgba(15, 23, 42, 0.1)",
      }}
    >
      <Text selectable style={{ fontSize: 16, fontWeight: "600", color: themeColors.text }}>
        {!showDownloadingState
          ? "Offline Download"
          : item?.status === "downloading"
            ? "Download in Progress"
            : "Queued"}
      </Text>
      {!showDownloadingState ? (
        <Text selectable style={{ fontSize: 12, color: themeColors.textMuted }}>
          {isDownloaded
            ? "Downloaded and ready for offline playback."
            : hasFailed
              ? `Download failed. ${item?.failure?.message ?? ""}`.trim()
              : "Download this book for offline playback."}
        </Text>
      ) : null}

      {showDownloadingState ? (
        <View style={{ gap: 10 }}>
          <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
            <Text
              selectable
              numberOfLines={2}
              ellipsizeMode="middle"
              style={{
                flex: 1,
                fontSize: 15,
                fontWeight: "700",
                color: themeColors.text,
              }}
            >
              {statusLabel}
            </Text>
            <Text
              selectable
              style={{
                fontSize: 16,
                fontWeight: "800",
                color: themeColors.text,
              }}
            >
              {formatPercent(progressValue)}
            </Text>
          </View>
          <View
            style={{
              height: 6,
              width: "100%",
              borderRadius: 999,
              backgroundColor: themeColors.border,
            }}
          >
            <View
              style={{
                height: 6,
                borderRadius: 999,
                backgroundColor: themeColors.accent,
                width: `${progressValue}%`,
              }}
            />
          </View>
          {progress && progress.totalFiles > 0 ? (
            <Text
              selectable
              style={{ fontSize: 14, fontWeight: "600", color: themeColors.textMuted }}
            >
              {`${progress.completedFiles} of ${progress.totalFiles} files done`}
            </Text>
          ) : null}
          <Pressable
            onPress={() => {
              if (item) void cancelBookDownload(item.id);
            }}
            disabled={isCancelling}
            style={({ pressed }) => ({
              borderRadius: 12,
              borderCurve: "continuous",
              borderWidth: 1,
              borderColor: themeColors.border,
              paddingVertical: 8,
              opacity: isCancelling ? 0.6 : pressed ? 0.8 : 1,
              backgroundColor: themeColors.bg,
            })}
          >
            <Text
              selectable
              style={{
                textAlign: "center",
                fontSize: 13,
                fontWeight: "600",
                color: themeColors.text,
              }}
            >
              {isCancelling
                ? "Cancelling..."
                : item?.status === "downloading"
                  ? "Cancel Download"
                  : "Remove from Queue"}
            </Text>
          </Pressable>
        </View>
      ) : isDownloaded ? (
        <View style={{ gap: 8 }}>
          <Pressable
            onPress={() => {
              void handleDelete();
            }}
            style={({ pressed }) => ({
              borderRadius: 12,
              borderCurve: "continuous",
              borderWidth: 1,
              borderColor: themeColors.border,
              paddingVertical: 8,
              opacity: pressed ? 0.8 : 1,
              backgroundColor: themeColors.bg,
            })}
          >
            <Text
              selectable
              style={{
                textAlign: "center",
                fontSize: 13,
                fontWeight: "600",
                color: themeColors.text,
              }}
            >
              Remove Download
            </Text>
          </Pressable>
        </View>
      ) : (
        <View style={{ gap: 8 }}>
          <Pressable
            onPress={handleDownload}
            style={({ pressed }) => ({
              borderRadius: 12,
              borderCurve: "continuous",
              paddingVertical: 10,
              backgroundColor: themeColors.accent,
              opacity: pressed ? 0.85 : 1,
            })}
          >
            <Text
              selectable
              style={{
                textAlign: "center",
                fontSize: 13,
                fontWeight: "600",
                color: themeColors.accentForeground,
              }}
            >
              {hasFailed ? "Try Again" : "Download Book"}
            </Text>
          </Pressable>
        </View>
      )}
    </View>
  );
};

export default DownloadControls;
