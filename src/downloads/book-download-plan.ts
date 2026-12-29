/**
 * Pure planning for one book's download: which files land where, and how the
 * overall percentage is worked out.
 */

export type PlannableAudioFile = {
  ino: string;
  duration?: number | null;
  startOffset?: number | null;
  metadata?: { filename?: string | null; size?: number | null } | null;
};

export type PlannedBookFile = {
  index: number;
  ino: string;
  /** The server's own file name. */
  filename: string;
  /** The name on disk, unique within the book. */
  localFileName: string;
  /** Null when the server did not report a usable size. */
  sizeBytes: number | null;
  duration: number;
  startOffset: number;
};

// "#" and "%" are legal in names but change meaning inside a file:// address.
const sanitizeFileName = (value: string) =>
  value.replace(/[\\/:*?"<>|#%]/g, "_").replace(/\s+/g, " ").trim();

const knownSize = (value: number | null | undefined) =>
  typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;

/**
 * Books split into disc folders repeat file names ("Disc 1/01.mp3",
 * "Disc 2/01.mp3") but share one folder on the device, so repeated names get
 * their position in front. Names that are already unique stay as they are, which
 * lets a retry find files saved by older versions of the app.
 */
export const planBookFiles = (audioFiles: readonly PlannableAudioFile[]): PlannedBookFile[] => {
  const names = audioFiles.map(
    (file, index) => sanitizeFileName(file.metadata?.filename ?? "") || `track-${index + 1}`,
  );
  const counts = new Map<string, number>();
  names.forEach((name) => {
    const key = name.toLowerCase();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  });
  const used = new Set(names.map((name) => name.toLowerCase()));

  return audioFiles.map((file, index) => {
    const name = names[index];
    let localFileName = name;
    if ((counts.get(name.toLowerCase()) ?? 0) > 1) {
      const prefix = String(index + 1).padStart(3, "0");
      localFileName = `${prefix}-${name}`;
      for (let copy = 2; used.has(localFileName.toLowerCase()); copy += 1) {
        localFileName = `${prefix}-${copy}-${name}`;
      }
      used.add(localFileName.toLowerCase());
    }
    return {
      index,
      ino: file.ino,
      filename: file.metadata?.filename ?? name,
      localFileName,
      sizeBytes: knownSize(file.metadata?.size),
      duration: file.duration ?? 0,
      startOffset: file.startOffset ?? 0,
    };
  });
};

export type FileTransferSnapshot = {
  receivedBytes: number;
  /** From the plan, or from the response when the plan had no size. */
  totalBytes: number | null;
  completed: boolean;
};

/** 0..100, weighted by bytes when every size is known and by file count otherwise. */
export const computeBookPercent = (files: readonly FileTransferSnapshot[]) => {
  if (files.length === 0) return 0;
  const totalBytes = files.reduce((sum, file) => sum + (file.totalBytes ?? 0), 0);
  const isByteWeighted = files.every((file) => file.totalBytes !== null) && totalBytes > 0;
  const fractionOf = (file: FileTransferSnapshot) => {
    if (file.completed) return 1;
    return file.totalBytes ? Math.min(1, Math.max(0, file.receivedBytes) / file.totalBytes) : 0;
  };
  const fraction = isByteWeighted
    ? files.reduce((sum, file) => sum + fractionOf(file) * (file.totalBytes ?? 0), 0) / totalBytes
    : files.reduce((sum, file) => sum + fractionOf(file), 0) / files.length;
  // 100 is reserved for a finished book; rounding up must not claim it early.
  const isDone = files.every((file) => file.completed);
  return isDone ? 100 : Math.min(99, Math.floor(fraction * 100));
};
