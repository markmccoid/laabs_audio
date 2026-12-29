import NetInfo from "@react-native-community/netinfo";
import { AppState } from "react-native";
import { downloadsApi } from "../api/downloads-api";
import { itemsApi } from "../api/items-api";
import { authStore } from "../auth/auth-store";
import { waitUntilPlaybackNotPreparing } from "../player/playback-preparation-yield";
import {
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
    const { urlWithToken, authHeader } = await downloadsApi.getDownloadSpec(libraryItemId, ino, {
      refreshToken,
    });
    if (isStopped()) return { done: Promise.resolve(null), cancel: async () => undefined };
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
  const stopRunner = runner.start();
  return () => {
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
