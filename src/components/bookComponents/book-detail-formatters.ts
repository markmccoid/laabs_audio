import { formatBytes } from "@/utils/formatUtils";

export type PrimaryPlayLabelParams = {
  action: "play" | "pause";
  isInProgress: boolean;
  isFinished: boolean;
};

export type PlaybackSourceBadge = "On Device" | "Stream" | "Offline";

export type DownloadTileTone = "downloaded" | "downloading" | "queued" | "failed" | "available";

export type DownloadTilePresentation = {
  label: string;
  sublabel: string;
  tone: DownloadTileTone;
};

export const clampPercent = (value: number) =>
  Number.isFinite(value) ? Math.max(0, Math.min(100, Math.round(value))) : 0;

/** Never rounds a started book down to 0%, or an unfinished one up to 100%. */
export const formatProgressPercent = ({
  fraction,
  progressSeconds,
  remainingSeconds,
}: {
  fraction: number;
  progressSeconds: number;
  remainingSeconds: number;
}): string => {
  const percent = clampPercent(fraction * 100);
  if (percent === 0 && progressSeconds > 0) return "<1%";
  if (percent === 100 && remainingSeconds > 0) return ">99%";
  return `${percent}%`;
};

export const formatBookDuration = (durationSeconds?: number | null): string => {
  const seconds = Math.max(0, Math.floor(durationSeconds ?? 0));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);

  if (hours > 0) {
    return minutes > 0 ? `${hours}h ${minutes.toString().padStart(2, "0")}m` : `${hours}h`;
  }

  return `${minutes}m`;
};

export const formatSeriesBadgeLabel = (name: string, sequence?: string | null): string => {
  const trimmedName = name.trim();
  const trimmedSequence = sequence?.trim();
  if (!trimmedSequence) {
    return trimmedName;
  }

  const formattedSequence = /^book\b/i.test(trimmedSequence)
    ? trimmedSequence
    : `Book ${trimmedSequence}`;
  return `${trimmedName} · ${formattedSequence}`;
};

export const resolvePrimaryPlayLabel = ({
  action,
  isInProgress,
  isFinished,
}: PrimaryPlayLabelParams): string => {
  if (action === "pause") return "Pause";
  if (isInProgress) return "Continue";
  if (isFinished) return "Listen Again";
  return "Listen";
};

export const resolvePlaybackSourceBadge = ({
  isOffline,
  isLocalOnly,
  hasPlayableLocalDownload,
  isViewedBookActive,
  activeTrackIsLocal,
}: {
  isOffline: boolean;
  isLocalOnly: boolean;
  hasPlayableLocalDownload: boolean;
  isViewedBookActive: boolean;
  activeTrackIsLocal?: boolean;
}): PlaybackSourceBadge => {
  if ((isOffline || isLocalOnly) && !hasPlayableLocalDownload) {
    return "Offline";
  }
  if (isViewedBookActive && typeof activeTrackIsLocal === "boolean") {
    return activeTrackIsLocal ? "On Device" : "Stream";
  }
  return hasPlayableLocalDownload ? "On Device" : "Stream";
};

export const resolveAudioFilesTotalBytes = (
  audioFiles?: readonly { metadata?: { size?: number | null } | null }[] | null,
): number | null => {
  if (!audioFiles || audioFiles.length === 0) return null;

  let total = 0;
  let hasKnownSize = false;
  for (const file of audioFiles) {
    const size = file?.metadata?.size;
    if (typeof size === "number" && Number.isFinite(size) && size > 0) {
      total += size;
      hasKnownSize = true;
    }
  }

  return hasKnownSize && total > 0 ? total : null;
};

export const resolveDownloadTilePresentation = ({
  isFullyDownloaded,
  isDownloading,
  isQueued = false,
  hasFailed = false,
  progressPercent,
  totalBytes,
}: {
  isFullyDownloaded: boolean;
  isDownloading: boolean;
  isQueued?: boolean;
  hasFailed?: boolean;
  progressPercent: number;
  totalBytes?: number | null;
}): DownloadTilePresentation => {
  const formattedSize =
    typeof totalBytes === "number" && Number.isFinite(totalBytes) && totalBytes > 0
      ? formatBytes(totalBytes)
      : null;

  if (isFullyDownloaded) {
    return {
      label: "Downloaded",
      sublabel: formattedSize ?? "Offline ready",
      tone: "downloaded",
    };
  }

  if (isDownloading) {
    return {
      label: "Downloading",
      sublabel: `${clampPercent(progressPercent)}%`,
      tone: "downloading",
    };
  }

  if (isQueued) {
    return { label: "Queued", sublabel: "Waiting", tone: "queued" };
  }

  if (hasFailed) {
    return { label: "Download", sublabel: "Failed", tone: "failed" };
  }

  return {
    label: "Download",
    sublabel: formattedSize ?? "Save offline",
    tone: "available",
  };
};

export const formatBookmarkCountSublabel = (count: number): string =>
  count > 0 ? `${count} saved` : "None";

export const formatShelfCountSublabel = (memberCount: number): string => {
  if (memberCount <= 0) return "Add";
  return memberCount === 1 ? "1 shelf" : `${memberCount} shelves`;
};

export const selectInlineAuthorBookIds = (
  allAuthorIds: readonly string[],
  currentLibraryItemId: string | undefined,
  maxInline: number,
): { inlineIds: string[]; otherCount: number } => {
  const otherIds = currentLibraryItemId
    ? allAuthorIds.filter((id) => id !== currentLibraryItemId)
    : [...allAuthorIds];

  return {
    inlineIds: otherIds.slice(0, Math.max(0, maxInline)),
    otherCount: otherIds.length,
  };
};
