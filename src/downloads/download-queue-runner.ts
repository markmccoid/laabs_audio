import type { ItemDetails } from "../api/items-api";
import type { DownloadTrack } from "../store/device-books-store";
import {
  computeBookPercent,
  planBookFiles,
  type FileTransferSnapshot,
  type PlannedBookFile,
} from "./book-download-plan";
import {
  clearDownloadProgress,
  downloadProgressStore,
  EMPTY_DOWNLOAD_PROGRESS,
  setDownloadProgress,
  type DownloadPhase,
} from "./download-progress-store";
import {
  downloadQueueStore,
  type DownloadFailureKind,
  type DownloadQueueItem,
} from "./download-queue-store";

/**
 * Works through the download queue one book at a time.
 *
 * - All of a book's files are handed over at once, so iOS can finish the book
 *   while the app is suspended. iOS decides how many run at the same time.
 * - A book runs only in the session of the user who queued it, and stops as soon
 *   as that session, the connection or the Wi-Fi rule no longer allows it.
 * - Nothing is added to the device library until every file has arrived.
 * - Stopping or failing keeps the finished files, so the next attempt skips them.
 *   Only cancelling deletes them.
 * - A failed book steps aside and the next one starts.
 */

const MAX_FILE_ATTEMPTS = 3;
const RETRY_BASE_DELAY_MS = 1_500;
const PROGRESS_INTERVAL_MS = 250;
/** Leave the device some room beyond the book itself. */
const FREE_SPACE_MARGIN_BYTES = 200 * 1024 * 1024;

/** Why a queued book may not start right now. Null means it can. */
export type DownloadBlockReason =
  | "starting-up"
  | "signed-out"
  | "other-user"
  | "offline"
  | "waiting-for-wifi";

/**
 * Reasons to stop a book that is already transferring. A lost connection is not
 * one: transfers often survive a short drop, and stopping would throw away a
 * large file that was nearly done.
 */
const STOPS_RUNNING_BOOK: Record<DownloadBlockReason, boolean> = {
  "starting-up": false,
  offline: false,
  "signed-out": true,
  "other-user": true,
  "waiting-for-wifi": true,
};

export class DownloadError extends Error {
  constructor(
    readonly kind: DownloadFailureKind,
    message: string,
    /** Trying again straight away will not help. */
    readonly isPermanent = false,
    readonly status: number | null = null,
  ) {
    super(message);
    this.name = "DownloadError";
  }
}

export type FileTransfer = {
  /** Settles with the HTTP status, or null when the transfer was cancelled. */
  done: Promise<{ status: number } | null>;
  cancel: () => Promise<void>;
};

export type DownloadLifecycleEvent = {
  status: "completed" | "failed";
  item: DownloadQueueItem;
  message?: string;
};

export type DownloadQueueRunnerDeps = {
  getBlockReason: (item: DownloadQueueItem) => DownloadBlockReason | null;
  /** Called whenever something `getBlockReason` reads may have changed. */
  subscribeToConditions: (listener: () => void) => () => void;
  waitForPlaybackStart: () => Promise<void>;
  fetchDetails: (libraryItemId: string) => Promise<ItemDetails>;
  ensureBookDirectory: (libraryItemId: string) => Promise<string>;
  getFileSize: (fileUri: string) => Promise<number | null>;
  getFreeBytes: () => Promise<number | null>;
  startTransfer: (request: {
    libraryItemId: string;
    ino: string;
    fileUri: string;
    /** The last attempt was refused, so do not trust the saved access token. */
    refreshToken: boolean;
    onProgress: (receivedBytes: number, totalBytes: number) => void;
    isStopped: () => boolean;
  }) => Promise<FileTransfer>;
  deleteFile: (fileUri: string) => Promise<void>;
  toRelativePath: (fileUri: string) => string | null;
  downloadCover: (libraryItemId: string, version: number) => Promise<string | null>;
  commitBook: (book: {
    item: DownloadQueueItem;
    details: ItemDetails;
    audioTracks: DownloadTrack[];
    coverRelativePath: string | null;
  }) => void;
  /** Remove every trace of a book that did not finish. */
  discardBook: (libraryItemId: string) => Promise<void>;
  isBookDownloaded: (libraryItemId: string) => boolean;
  wait: (milliseconds: number) => Promise<void>;
  /**
   * Nothing is left that needs the app awake: every transfer of the current book
   * has been handed over, or there is no book to download.
   */
  onHandedOver: () => void;
  onEvent: (event: DownloadLifecycleEvent) => void;
};

type Run = {
  item: DownloadQueueItem;
  stopReason: "blocked" | "cancelled" | null;
  transfers: Set<FileTransfer>;
  /** Resolves when the run is asked to stop, so waits can end early. */
  stopped: Promise<void>;
  stop: (reason: "blocked" | "cancelled") => void;
  finished: Promise<void>;
};

class RunStopped extends Error {}

const isPermanentStatus = (status: number) => status >= 400 && status < 500 && status !== 408 && status !== 429;

const formatGigabytes = (bytes: number) => `${(bytes / 1024 ** 3).toFixed(1)} GB`;

const toDownloadError = (error: unknown): DownloadError => {
  if (error instanceof DownloadError) return error;
  const candidate = error as { message?: string; status?: number; code?: string } | null;
  const message = candidate?.message?.trim() || "The download could not be completed.";
  if (/no space left|not enough (disk )?space|disk is full/i.test(message)) {
    return new DownloadError("storage", "There is not enough free space on this device.", true);
  }
  if (typeof candidate?.status === "number") {
    if (candidate.status === 404) {
      return new DownloadError("server", "This book is no longer on the server.", true);
    }
    return new DownloadError(
      "server",
      message,
      isPermanentStatus(candidate.status),
      candidate.status,
    );
  }
  return new DownloadError("network", message);
};

export const createDownloadQueueRunner = (deps: DownloadQueueRunnerDeps) => {
  const queue = () => downloadQueueStore.getState();
  let current: Run | null = null;
  let isStarted = false;
  /** Deletions in progress, so a book added again waits for its old files to go. */
  const cleanups = new Map<string, Promise<void>>();
  /** Network failures are tried again once each time the connection comes back. */
  let hasRetriedSinceReconnect = false;

  const discard = (libraryItemId: string) => {
    const previous = cleanups.get(libraryItemId) ?? Promise.resolve();
    const cleanup = previous
      .then(() => {
        // Another user's queue entry may still want the files.
        const isStillQueued = queue().items.some((item) => item.libraryItemId === libraryItemId);
        if (isStillQueued || deps.isBookDownloaded(libraryItemId)) return;
        return deps.discardBook(libraryItemId);
      })
      .catch(() => undefined)
      .finally(() => {
        if (cleanups.get(libraryItemId) === cleanup) cleanups.delete(libraryItemId);
      });
    cleanups.set(libraryItemId, cleanup);
    return cleanup;
  };

  const downloadBook = async (run: Run) => {
    const { item } = run;
    const { libraryItemId } = item;
    const checkStopped = () => {
      if (run.stopReason) throw new RunStopped();
    };

    await cleanups.get(libraryItemId);
    checkStopped();
    await Promise.race([deps.waitForPlaybackStart(), run.stopped]);
    checkStopped();

    const details = await deps.fetchDetails(libraryItemId);
    checkStopped();
    const metadata = details.media.metadata;
    queue().actions.update(item.id, {
      title: metadata.title?.trim() || item.title,
      author: metadata.authorName?.trim() || item.author,
    });

    const plan = planBookFiles(details.audioFiles);
    if (plan.length === 0) {
      throw new DownloadError("other", "This book has no audio files to download.", true);
    }
    const directory = await deps.ensureBookDirectory(libraryItemId);
    const uriOf = (file: PlannedBookFile) =>
      `${directory.endsWith("/") ? directory : `${directory}/`}${file.localFileName}`;

    // Files are only moved into place once complete, so a matching size means done.
    const sizesOnDisk = await Promise.all(plan.map((file) => deps.getFileSize(uriOf(file))));
    checkStopped();
    const files: FileTransferSnapshot[] = plan.map((file, index) => {
      const completed = file.sizeBytes !== null && sizesOnDisk[index] === file.sizeBytes;
      return {
        receivedBytes: completed ? (file.sizeBytes ?? 0) : 0,
        totalBytes: file.sizeBytes,
        completed,
      };
    });

    const neededBytes = files.reduce(
      (sum, file) => sum + (file.completed ? 0 : (file.totalBytes ?? 0)),
      0,
    );
    const freeBytes = neededBytes > 0 ? await deps.getFreeBytes() : null;
    checkStopped();
    if (freeBytes !== null && freeBytes < neededBytes + FREE_SPACE_MARGIN_BYTES) {
      throw new DownloadError(
        "storage",
        `This book needs ${formatGigabytes(neededBytes)} and only ${formatGigabytes(freeBytes)} is free.`,
        true,
      );
    }

    let lastPublishedAt = 0;
    const publish = (phase: DownloadPhase, force = false) => {
      if (run.stopReason) return;
      const now = Date.now();
      if (!force && now - lastPublishedAt < PROGRESS_INTERVAL_MS) return;
      lastPublishedAt = now;
      const areSizesKnown = files.every((file) => file.totalBytes !== null);
      setDownloadProgress(item.id, {
        phase,
        percent: phase === "finalizing" ? 99 : computeBookPercent(files),
        receivedBytes: files.reduce((sum, file) => sum + file.receivedBytes, 0),
        totalBytes: areSizesKnown
          ? files.reduce((sum, file) => sum + (file.totalBytes ?? 0), 0)
          : null,
        completedFiles: files.filter((file) => file.completed).length,
        totalFiles: files.length,
      });
    };
    publish("downloading", true);

    let firstError: unknown = null;
    const halted = () => run.stopReason !== null || firstError !== null;

    let handingOver = 0;

    const transferOnce = async (file: PlannedBookFile, refreshToken: boolean) => {
      await Promise.race([deps.waitForPlaybackStart(), run.stopped]);
      if (halted()) throw new RunStopped();
      handingOver += 1;
      const transfer = await deps
        .startTransfer({
          libraryItemId,
          ino: file.ino,
          fileUri: uriOf(file),
          refreshToken,
          isStopped: halted,
          onProgress: (receivedBytes, totalBytes) => {
            if (halted() || files[file.index].completed) return;
            files[file.index] = {
              receivedBytes,
              totalBytes: file.sizeBytes ?? (totalBytes > 0 ? totalBytes : null),
              completed: false,
            };
            publish("downloading");
          },
        })
        .finally(() => {
          handingOver -= 1;
          if (handingOver === 0) deps.onHandedOver();
        });
      run.transfers.add(transfer);
      try {
        // A stop can arrive while the transfer is being set up.
        if (halted()) await transfer.cancel();
        const result = await transfer.done;
        if (!result) throw new RunStopped();
        if (result.status < 200 || result.status >= 300) {
          await deps.deleteFile(uriOf(file));
          throw result.status === 404
            ? new DownloadError("server", "A file of this book is missing on the server.", true, 404)
            : new DownloadError(
                "server",
                `The server answered with an error (${result.status}).`,
                isPermanentStatus(result.status),
                result.status,
              );
        }
        return;
      } finally {
        run.transfers.delete(transfer);
      }
    };

    const downloadFile = async (file: PlannedBookFile) => {
      let refreshToken = false;
      for (let attempt = 1; ; attempt += 1) {
        try {
          await transferOnce(file, refreshToken);
          break;
        } catch (error) {
          if (halted() || error instanceof RunStopped) throw new RunStopped();
          const failure = toDownloadError(error);
          const wasRefused = failure.status === 401 || failure.status === 403;
          const canRetry = attempt < MAX_FILE_ATTEMPTS && (!failure.isPermanent || wasRefused);
          if (!canRetry || (wasRefused && refreshToken)) throw failure;
          refreshToken = wasRefused;
          files[file.index] = { receivedBytes: 0, totalBytes: file.sizeBytes, completed: false };
          await Promise.race([
            deps.wait(RETRY_BASE_DELAY_MS * 2 ** (attempt - 1)),
            run.stopped,
          ]);
          if (halted()) throw new RunStopped();
        }
      }
      const size = file.sizeBytes ?? files[file.index].totalBytes;
      files[file.index] = {
        receivedBytes: size ?? files[file.index].receivedBytes,
        totalBytes: size,
        completed: true,
      };
      publish("downloading", true);
    };

    const remaining = plan.filter((file) => !files[file.index].completed);
    await Promise.all(
      remaining.map((file) =>
        downloadFile(file).catch(async (error: unknown) => {
          if (halted()) return;
          firstError = error;
          await Promise.allSettled([...run.transfers].map((transfer) => transfer.cancel()));
        }),
      ),
    );
    checkStopped();
    if (firstError) throw firstError;

    publish("finalizing", true);
    const audioTracks = plan.map((file): DownloadTrack => {
      const relativePath = deps.toRelativePath(uriOf(file));
      if (!relativePath) throw new DownloadError("other", "The downloaded files could not be saved.");
      return {
        ino: file.ino,
        filename: file.filename,
        cleanFileName: file.localFileName,
        duration: file.duration,
        startOffset: file.startOffset,
        relativePath,
      };
    });
    const coverRelativePath = await deps.downloadCover(libraryItemId, details.updatedAt);
    checkStopped();
    deps.commitBook({
      // The transcription choice can change while the book downloads.
      item: queue().items.find((candidate) => candidate.id === item.id) ?? item,
      details,
      audioTracks,
      coverRelativePath,
    });
  };

  const finish = async (run: Run, error: unknown) => {
    const { item } = run;
    clearDownloadProgress(item.id);
    const latest = queue().items.find((candidate) => candidate.id === item.id) ?? item;

    if (run.stopReason === "cancelled") {
      queue().actions.remove(item.id);
      await discard(item.libraryItemId);
      return;
    }
    if (!error) {
      queue().actions.remove(item.id);
      deps.onEvent({ status: "completed", item: latest });
      return;
    }
    // Losing the session or connection shows up as an error first; that is a pause, not a failure.
    if (run.stopReason === "blocked" || deps.getBlockReason(item)) {
      queue().actions.update(item.id, { status: "queued", failure: null });
      return;
    }
    const failure = toDownloadError(error);
    queue().actions.update(item.id, {
      status: "failed",
      failure: { kind: failure.kind, message: failure.message },
    });
    hasRetriedSinceReconnect = true;
    deps.onEvent({ status: "failed", item: latest, message: failure.message });
  };

  const startRun = (item: DownloadQueueItem) => {
    let resolveStopped: () => void = () => undefined;
    const run: Run = {
      item,
      stopReason: null,
      transfers: new Set(),
      stopped: new Promise((resolve) => {
        resolveStopped = resolve;
      }),
      stop: (reason) => {
        if (run.stopReason === "cancelled" || run.stopReason === reason) return;
        run.stopReason = reason;
        resolveStopped();
        run.transfers.forEach((transfer) => void transfer.cancel().catch(() => undefined));
      },
      finished: Promise.resolve(),
    };
    current = run;
    setDownloadProgress(item.id, EMPTY_DOWNLOAD_PROGRESS);
    queue().actions.update(item.id, { status: "downloading", failure: null });
    run.finished = downloadBook(run)
      .then(
        () => finish(run, null),
        (error: unknown) => finish(run, error ?? new Error()),
      )
      .finally(() => {
        current = null;
        pump();
      });
  };

  const pump = () => {
    if (!isStarted) return;
    if (current) {
      const reason = deps.getBlockReason(current.item);
      if (reason && STOPS_RUNNING_BOOK[reason]) current.stop("blocked");
      return;
    }
    const next = queue().items.find(
      (item) => item.status === "queued" && deps.getBlockReason(item) === null,
    );
    if (next) startRun(next);
    else deps.onHandedOver();
  };

  const retryNetworkFailures = () => {
    queue()
      .items.filter((item) => item.status === "failed" && item.failure?.kind === "network")
      .forEach((item) => {
        if (deps.getBlockReason(item) === null) queue().actions.requeue(item.id);
      });
  };

  const handleConditionsChanged = () => {
    const isAnyoneBlocked = queue().items.some((item) => {
      const reason = deps.getBlockReason(item);
      return reason === "offline" || reason === "starting-up";
    });
    if (isAnyoneBlocked) {
      hasRetriedSinceReconnect = false;
    } else if (!hasRetriedSinceReconnect) {
      hasRetriedSinceReconnect = true;
      retryNetworkFailures();
    }
    pump();
  };

  return {
    start: () => {
      if (isStarted) return () => undefined;
      isStarted = true;
      const unsubscribe = deps.subscribeToConditions(handleConditionsChanged);
      handleConditionsChanged();
      return () => {
        isStarted = false;
        unsubscribe();
        current?.stop("blocked");
      };
    },
    /** Start the running book's remaining files afresh, under changed rules. */
    restartCurrent: () => current?.stop("blocked"),
    /** The user came back to the app: give network failures another try. */
    resume: () => {
      retryNetworkFailures();
      pump();
    },
    enqueue: (input: Parameters<ReturnType<typeof queue>["actions"]["add"]>[0]) => {
      if (deps.isBookDownloaded(input.libraryItemId)) return null;
      const item = queue().actions.add(input);
      if (input.transcribeLocale !== undefined) {
        queue().actions.update(item.id, { transcribeLocale: input.transcribeLocale });
      }
      if (item.status === "failed") queue().actions.requeue(item.id);
      pump();
      return item.id;
    },
    retry: (id: string) => {
      if (queue().items.find((item) => item.id === id)?.status !== "failed") return;
      queue().actions.requeue(id);
      pump();
    },
    /** Stop the download if it is running, drop it from the queue and delete its files. */
    cancel: async (id: string) => {
      const item = queue().items.find((candidate) => candidate.id === id);
      if (!item) return;
      if (current?.item.id === id) {
        const progress = downloadProgressStore.getState().progressById[id];
        setDownloadProgress(id, {
          ...(progress ?? EMPTY_DOWNLOAD_PROGRESS),
          phase: "cancelling",
        });
        const run = current;
        run.stop("cancelled");
        await run.finished;
        return;
      }
      queue().actions.remove(id);
      await discard(item.libraryItemId);
    },
  };
};

export type DownloadQueueRunner = ReturnType<typeof createDownloadQueueRunner>;
