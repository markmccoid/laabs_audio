import { NativeModule, requireOptionalNativeModule } from "expo";
import { Platform } from "react-native";

export type BookDownloadRequest = {
  url: string;
  headers: Record<string, string>;
  /** Destination relative to the Documents folder. Also identifies the transfer. */
  path: string;
  allowsCellular: boolean;
};

type BookDownloaderEvents = {
  onProgress: (event: { path: string; receivedBytes: number; totalBytes: number }) => void;
};

declare class BookDownloaderNativeModule extends NativeModule<BookDownloaderEvents> {
  /**
   * Resolves with the HTTP status, or null when cancelled. Joins the transfer
   * already running for this path, such as one started before the app was closed.
   */
  download(request: BookDownloadRequest): Promise<{ status: number } | null>;
  cancel(path: string): Promise<void>;
  /** Stop every transfer whose destination is not in one of these directories. */
  cancelOutside(directories: string[]): Promise<void>;
  /** Tell iOS the app has finished what it was woken for. */
  releaseBackgroundTime(): void;
}

// Optional so a dev build made before this module existed keeps running; it then
// downloads only while the app is open.
export const BookDownloaderModule =
  Platform.OS === "ios"
    ? requireOptionalNativeModule<BookDownloaderNativeModule>("BookDownloader")
    : null;
