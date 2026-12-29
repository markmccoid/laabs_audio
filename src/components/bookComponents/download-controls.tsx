import type { LibraryItemSummary } from "@/api/library-items-api";
import { DownloadRing } from "@/components/downloads/download-ring";
import { cancelBookDownload, enqueueBookDownload, retryBookDownload } from "@/downloads/book-downloads";
import { useDownloadBlockReason } from "@/downloads/download-conditions";
import { describeDownload } from "@/downloads/download-status";
import {
  useBookDownloadItem,
  useDownloadProgress,
  useDownloadQueueItems,
} from "@/downloads/use-book-download";
import type { BookDetailRouteSource } from "@/navigation/book-links";
import { playerService } from "@/player";
import {
  selectIsBookFullyDownloaded,
  useDeviceBooksActions,
  useDeviceBooksStore,
} from "@/store/device-books-store";
import { useThemeColors } from "@/theme/use-app-theme";
import { formatBytes } from "@/utils/formatUtils";
import { router } from "expo-router";
import { SymbolView, type SFSymbol } from "expo-symbols";
import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { confirmTranscriptBeforeDelete } from "./confirm-transcript-delete";

const FAILED_COLOR = "#c2410c";
const STATUS_SIZE = 56;

type Props = {
  libraryItemId?: string;
  summary?: LibraryItemSummary | null;
  sourceBookRoute?: BookDetailRouteSource | null;
  fileCount: number;
  /** Null when the server does not report sizes, or they are still loading. */
  totalBytes: number | null;
  /** Set when the book should also be transcribed once it has downloaded. */
  transcribeLocale?: string | null;
  /** Options that belong to the download, shown under its buttons. */
  children?: ReactNode;
};

type DownloadState = "available" | "queued" | "downloading" | "failed" | "downloaded";

const ActionButton = ({
  label,
  onPress,
  tone = "secondary",
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  tone?: "primary" | "secondary" | "destructive";
  disabled?: boolean;
}) => {
  const themeColors = useThemeColors();
  const isPrimary = tone === "primary";
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        flex: 1,
        minHeight: 44,
        alignItems: "center",
        justifyContent: "center",
        paddingHorizontal: 12,
        borderRadius: 12,
        borderCurve: "continuous",
        borderWidth: isPrimary ? 0 : 1,
        borderColor: themeColors.border,
        backgroundColor: isPrimary ? themeColors.accent : themeColors.bg,
        opacity: disabled ? 0.6 : pressed ? 0.85 : 1,
      })}
    >
      <Text
        style={{
          fontSize: 15,
          fontWeight: "600",
          color: isPrimary
            ? themeColors.accentForeground
            : tone === "destructive"
              ? FAILED_COLOR
              : themeColors.text,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
};

const StatusSymbol = ({ name, color }: { name: SFSymbol; color: string }) => {
  const themeColors = useThemeColors();
  return (
    <View
      style={{
        width: STATUS_SIZE,
        height: STATUS_SIZE,
        borderRadius: STATUS_SIZE / 2,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: themeColors.bg,
      }}
    >
      <SymbolView name={name} size={26} tintColor={color} />
    </View>
  );
};

/** One card for everything about a book's download; its content follows the book's state. */
const DownloadControls = ({
  libraryItemId,
  summary,
  sourceBookRoute = null,
  fileCount,
  totalBytes,
  transcribeLocale = null,
  children,
}: Props) => {
  const themeColors = useThemeColors();
  const { deleteDownloadedBookData } = useDeviceBooksActions();
  const isDownloaded = useDeviceBooksStore((state) =>
    libraryItemId ? selectIsBookFullyDownloaded(state, libraryItemId) : false,
  );
  const item = useBookDownloadItem(libraryItemId);
  const progress = useDownloadProgress(item?.id);
  const blockReason = useDownloadBlockReason();
  const queueItems = useDownloadQueueItems();

  const state: DownloadState = isDownloaded ? "downloaded" : (item?.status ?? "available");
  const isCancelling = progress?.phase === "cancelling";
  const percent = progress?.percent ?? 0;
  const size = [
    totalBytes ? formatBytes(totalBytes) : null,
    fileCount > 0 ? `${fileCount} ${fileCount === 1 ? "file" : "files"}` : null,
  ]
    .filter(Boolean)
    .join("  ·  ");
  const waiting = queueItems.filter((other) => other.status !== "failed");
  const booksAhead = waiting.findIndex((other) => other.id === item?.id);

  const title = {
    available: "Listen offline",
    queued: "Queued",
    downloading: "Downloading",
    failed: "Download failed",
    downloaded: "On this device",
  }[state];
  const detail = (() => {
    if (state === "available") return size || "Save this book to this device.";
    if (state === "downloaded") return [size, "Plays without a connection"].filter(Boolean).join("\n");
    if (!item) return "";
    const status = describeDownload(item, progress, blockReason);
    if (state === "queued" && !blockReason && booksAhead > 0) {
      return booksAhead === 1 ? "Next, after the current book" : `${booksAhead} books ahead of it`;
    }
    const showsFiles = progress?.phase === "downloading" && progress.totalFiles > 1;
    if (state === "downloading" && !blockReason && progress?.totalBytes && showsFiles) {
      return `${status}\n${progress.completedFiles} of ${progress.totalFiles} files done`;
    }
    return status;
  })();

  const handleDownload = () => {
    if (!libraryItemId) return;
    enqueueBookDownload({
      libraryItemId,
      title: summary?.title,
      author: summary?.author,
      sourceBookRoute,
      transcribeLocale,
    });
  };

  const handleCancel = () => {
    if (item) void cancelBookDownload(item.id);
  };

  const handleDelete = async () => {
    if (!libraryItemId) return;
    // The Book Transcript dies with the download — offer the export first.
    const shouldDelete = await confirmTranscriptBeforeDelete(libraryItemId);
    if (!shouldDelete) return;
    const playbackSnapshot = await playerService.prepareForDownloadedBookDeletion(libraryItemId);
    await deleteDownloadedBookData(libraryItemId);
    await playerService.resumeAfterDownloadedBookDeletion(playbackSnapshot);
    router.back();
  };

  return (
    <View
      style={{
        borderRadius: 20,
        borderCurve: "continuous",
        borderWidth: 1,
        borderColor: themeColors.border,
        backgroundColor: themeColors.surface,
        padding: 16,
        gap: 16,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
        {state === "downloading" ? (
          <View style={{ alignItems: "center", justifyContent: "center" }}>
            <DownloadRing
              percent={percent}
              size={STATUS_SIZE}
              strokeWidth={5}
              color={themeColors.accent}
              trackColor={themeColors.border}
            />
            <Text
              maxFontSizeMultiplier={1}
              style={{
                position: "absolute",
                color: themeColors.text,
                fontSize: 14,
                fontWeight: "700",
                fontVariant: ["tabular-nums"],
              }}
            >
              {percent}%
            </Text>
          </View>
        ) : state === "failed" ? (
          <StatusSymbol name="exclamationmark.triangle.fill" color={FAILED_COLOR} />
        ) : state === "queued" ? (
          <StatusSymbol name="clock" color={themeColors.accent} />
        ) : state === "downloaded" ? (
          <StatusSymbol name="checkmark.icloud.fill" color={themeColors.accent} />
        ) : (
          <StatusSymbol name="icloud.and.arrow.down" color={themeColors.accent} />
        )}
        <View style={{ flex: 1, gap: 3 }}>
          <Text selectable style={{ color: themeColors.text, fontSize: 18, fontWeight: "700" }}>
            {title}
          </Text>
          <Text
            selectable
            style={{
              color: themeColors.textMuted,
              fontSize: 14,
              lineHeight: 19,
              fontVariant: ["tabular-nums"],
            }}
          >
            {detail}
          </Text>
        </View>
      </View>

      <View style={{ flexDirection: "row", gap: 10 }}>
        {state === "available" ? (
          <ActionButton label="Download" tone="primary" onPress={handleDownload} />
        ) : state === "downloading" ? (
          <ActionButton
            label={isCancelling ? "Cancelling…" : "Cancel Download"}
            disabled={isCancelling}
            onPress={handleCancel}
          />
        ) : state === "queued" ? (
          <ActionButton label="Remove from Queue" onPress={handleCancel} />
        ) : state === "failed" ? (
          <>
            <ActionButton label="Remove" onPress={handleCancel} />
            <ActionButton
              label="Try Again"
              tone="primary"
              onPress={() => item && retryBookDownload(item.id)}
            />
          </>
        ) : (
          <ActionButton
            label="Remove Download"
            tone="destructive"
            onPress={() => void handleDelete()}
          />
        )}
      </View>

      {item && queueItems.length > 1 ? (
        <Pressable
          accessibilityRole="button"
          hitSlop={8}
          onPress={() => router.replace("/download-queue")}
          style={({ pressed }) => ({ alignSelf: "center", opacity: pressed ? 0.6 : 1 })}
        >
          <Text style={{ color: themeColors.accent, fontSize: 14, fontWeight: "600" }}>
            {`Show all ${queueItems.length} downloads`}
          </Text>
        </Pressable>
      ) : null}

      {children ? (
        <View
          style={{
            borderTopWidth: StyleSheet.hairlineWidth,
            borderTopColor: themeColors.border,
            paddingTop: 14,
            gap: 10,
          }}
        >
          {children}
        </View>
      ) : null}
    </View>
  );
};

export default DownloadControls;
