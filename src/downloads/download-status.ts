import type { DownloadProgress } from "@/downloads/download-progress-store";
import type { DownloadBlockReason } from "@/downloads/download-queue-runner";
import type { DownloadQueueItem } from "@/downloads/download-queue-store";
import { DOWNLOAD_BLOCK_LABELS } from "@/downloads/download-labels";
import { formatBytes } from "@/utils/formatUtils";

/** One line saying what is happening to a queued book, shared by every download view. */
export const describeDownload = (
  item: Pick<DownloadQueueItem, "status" | "failure">,
  progress: DownloadProgress | undefined,
  blockReason: DownloadBlockReason | null,
): string => {
  if (item.status === "failed") return item.failure?.message ?? "The download failed.";
  if (progress?.phase === "cancelling") return "Cancelling…";
  if (blockReason) return DOWNLOAD_BLOCK_LABELS[blockReason];
  if (item.status === "queued") return "Waiting for its turn";
  if (!progress || progress.phase === "preparing") return "Getting ready…";
  if (progress.phase === "finalizing") return "Finishing up…";
  return progress.totalBytes
    ? `${formatBytes(progress.receivedBytes)} of ${formatBytes(progress.totalBytes)}`
    : `${progress.completedFiles} of ${progress.totalFiles} ${progress.totalFiles === 1 ? "file" : "files"}`;
};
