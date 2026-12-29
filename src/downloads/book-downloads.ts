import NetInfo from "@react-native-community/netinfo";
import { AppState } from "react-native";
import { downloadsApi } from "../api/downloads-api";
import { itemsApi } from "../api/items-api";
import { authStore } from "../auth/auth-store";
import { BookDownloaderModule } from "../native/book-downloader/BookDownloaderModule";
import { waitUntilPlaybackNotPreparing } from "../player/playback-preparation-yield";
import {
  bookDownloadDirectory,
  deviceBooksStore,
  downloadCoverImage,
  ensureDownloadDir,
  selectIsBookFullyDownloaded,
} from "../store/device-books-store";
import {
  deleteFromFileSystem,
  downloadFileBlob,
  getFileSize,
  getFreeDiskBytes,
  toDocumentRelativePath,
} from "../store/fileSystemAccess";
import { settingsStore } from "../store/settings-store";
import {
  networkKindStore,
  resolveDownloadBlockReason,
  resolveDownloadUserId,
} from "./download-conditions";
import { publishDownloadEvent } from "./download-events";
import { createDownloadQueueRunner } from "./download-queue-runner";
import { downloadQueueStore, type NewDownloadQueueItem } from "./download-queue-store";

const progressListeners = new Map<string, (receivedBytes: number, totalBytes: number) => void>();
/** The token each file was last requested with, to tell a stale token from a newer one. */
const requestedWith = new Map<string, string>();

const getDownloadSpec = async (request: {
  libraryItemId: string;
  ino: string;
  fileUri: string;
  refreshToken: boolean;
}) => {
  const { libraryItemId, ino, fileUri } = request;
  let spec = await downloadsApi.getDownloadSpec(libraryItemId, ino);
  // Files of one book are refused together; the first to ask renews the token for all.
  if (request.refreshToken && requestedWith.get(fileUri) === spec.authHeader.Authorization) {
    spec = await downloadsApi.getDownloadSpec(libraryItemId, ino, { refreshToken: true });
  }
  requestedWith.set(fileUri, spec.authHeader.Authorization);
  return spec;
};

/** The app's one download queue: the runner wired to the server, the disk and the device library. */
const runner = createDownloadQueueRunner({
  getBlockReason: (item) =>
    resolveDownloadBlockReason(item, {
      auth: authStore.getState(),
      isCellular: networkKindStore.getState().isCellular,
      wifiOnly: settingsStore.getState().downloadOnWifiOnly,
    }),
  subscribeToConditions: (listener) => {
    const stops = [
      authStore.subscribe(listener),
      networkKindStore.subscribe(listener),
      settingsStore.subscribe((state, previous) => {
        if (state.downloadOnWifiOnly !== previous.downloadOnWifiOnly) listener();
      }),
    ];
    return () => stops.forEach((stop) => stop());
  },
  // Starting playback matters more than a download; let it have the connection first.
  waitForPlaybackStart: () => waitUntilPlaybackNotPreparing(),
  fetchDetails: (libraryItemId) => itemsApi.getItemDetails(libraryItemId),
  ensureBookDirectory: ensureDownloadDir,
  getFileSize,
  getFreeBytes: getFreeDiskBytes,
  startTransfer: async ({ libraryItemId, ino, fileUri, refreshToken, isStopped, onProgress }) => {
    const { urlWithToken, authHeader } = await getDownloadSpec({
      libraryItemId,
      ino,
      fileUri,
      refreshToken,
    });
    if (isStopped()) return { done: Promise.resolve(null), cancel: async () => undefined };

    const path = toDocumentRelativePath(fileUri);
    if (BookDownloaderModule && path) {
      const downloader = BookDownloaderModule;
      progressListeners.set(path, onProgress);
      const done = downloader
        .download({
          url: urlWithToken,
          headers: authHeader,
          path,
          allowsCellular: !settingsStore.getState().downloadOnWifiOnly,
        })
        .finally(() => progressListeners.delete(path));
      return { done, cancel: () => downloader.cancel(path) };
    }

    const directoryEnd = fileUri.lastIndexOf("/") + 1;
    const { task, cancelDownload } = downloadFileBlob(
      urlWithToken,
      fileUri.slice(directoryEnd),
      onProgress,
      { directory: fileUri.slice(0, directoryEnd), headers: authHeader },
    );
    return { done: task.then((result) => result ?? null), cancel: cancelDownload };
  },
  deleteFile: deleteFromFileSystem,
  toRelativePath: toDocumentRelativePath,
  downloadCover: downloadCoverImage,
  commitBook: ({ item, details, audioTracks, coverRelativePath }) =>
    deviceBooksStore.getState().actions.setDownloadedBook(item.libraryItemId, {
      details,
      info: { audioTracks, coverRelativePath },
      ownerUserId: item.ownerUserId,
    }),
  discardBook: (libraryItemId) =>
    deviceBooksStore.getState().actions.deleteDownloadedBookData(libraryItemId),
  isBookDownloaded: (libraryItemId) =>
    selectIsBookFullyDownloaded(deviceBooksStore.getState(), libraryItemId),
  wait: (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
  onHandedOver: () => BookDownloaderModule?.releaseBackgroundTime(),
  onEvent: publishDownloadEvent,
});

/** Start working through the saved queue. Returns a stop function. */
export const startBookDownloads = () => {
  const stopNetwork = NetInfo.addEventListener((state) => {
    const isCellular = state.type === "cellular";
    if (networkKindStore.getState().isCellular !== isCellular) {
      networkKindStore.setState({ isCellular });
    }
  });
  const appState = AppState.addEventListener("change", (next) => {
    if (next === "active") runner.resume();
  });
  const progress = BookDownloaderModule?.addListener(
    "onProgress",
    ({ path, receivedBytes, totalBytes }) => progressListeners.get(path)?.(receivedBytes, totalBytes),
  );
  // iOS may still be downloading for a queue entry that is gone.
  void BookDownloaderModule?.cancelOutside(
    downloadQueueStore.getState().items.map((item) => bookDownloadDirectory(item.libraryItemId)),
  ).catch(() => undefined);
  // The Wi-Fi rule is fixed when a transfer starts, so a change means starting again.
  const stopWifiRule = settingsStore.subscribe((state, previous) => {
    if (state.downloadOnWifiOnly !== previous.downloadOnWifiOnly) runner.restartCurrent();
  });
  const stopRunner = runner.start();
  return () => {
    progress?.remove();
    stopWifiRule();
    stopNetwork();
    appState.remove();
    stopRunner();
  };
};

/** Add a book to the current user's queue. Returns null when it cannot be added. */
export const enqueueBookDownload = (input: Omit<NewDownloadQueueItem, "ownerUserId">) => {
  const ownerUserId = resolveDownloadUserId(authStore.getState());
  if (!ownerUserId || !input.libraryItemId) return null;
  return runner.enqueue({ ...input, ownerUserId });
};

export const cancelBookDownload = (id: string) => runner.cancel(id);
export const retryBookDownload = (id: string) => runner.retry(id);

export const setTranscribeAfterDownload = (id: string, transcribeLocale: string | null) =>
  downloadQueueStore.getState().actions.update(id, { transcribeLocale });
