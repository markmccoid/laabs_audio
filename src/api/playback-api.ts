import { Platform } from "react-native";
import {
  PLAY_INFO_REQUEST_TIMEOUT_MS,
  PLAY_INFO_RETRY_DELAY_MS,
} from "../player/playback-start-attempt";
import type { AudiobookSession } from "../types/absTypes";
import { AbsApiError, AbsServerUnavailableError, absClient } from "./abs-client";

/**
 * MIME types (as Audiobookshelf labels audio files) the native player can direct-play.
 * Anything else makes the server start an FFmpeg HLS transcode, which takes seconds.
 * Audiobookshelf labels m4a/m4b/mp4 as audio/mp4 and ogg/oga/opus as audio/ogg.
 *
 * Deliberately left out: audio/aac (raw ADTS has no seek index: AVFoundation would need
 * precise timing to seek exactly, and ExoPlayer cannot seek it at all by default), and
 * formats neither player handles reliably (wma, amr-wb, matroska, and aiff on Android).
 */
export const directPlayMimeTypes = (os: string = Platform.OS): string[] => {
  const common = ["audio/flac", "audio/mpeg", "audio/mp4"];
  if (os === "ios") return [...common, "audio/x-aiff", "audio/x-caf"];
  if (os === "android") return [...common, "audio/ogg", "audio/webm"];
  return common;
};

type PlayInfoRequestOptions = {
  signal?: AbortSignal;
  onRetry?: (attempt: number, error: unknown) => void;
};

const isRetryablePlayInfoError = (error: unknown, signal?: AbortSignal): boolean => {
  if (signal?.aborted) return false;
  if (error instanceof AbsServerUnavailableError) return true;
  if (error instanceof AbsApiError) {
    return (
      error.status === 408 ||
      error.status === 502 ||
      error.status === 503 ||
      error.status === 504
    );
  }
  return false;
};

const waitBeforeRetry = (delayMs: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new Error("Audiobookshelf request was cancelled"));
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason ?? new Error("Audiobookshelf request was cancelled"));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, delayMs);
    signal?.addEventListener("abort", onAbort, { once: true });
  });

const postPlayInfoWithRetry = async (
  path: string,
  body: Record<string, unknown>,
  options?: PlayInfoRequestOptions,
): Promise<AudiobookSession> => {
  const maxRetries = 1;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      return await absClient.post<AudiobookSession>(path, body, {
        signal: options?.signal,
        timeoutMs: PLAY_INFO_REQUEST_TIMEOUT_MS,
      });
    } catch (error) {
      if (attempt >= maxRetries || !isRetryablePlayInfoError(error, options?.signal)) {
        throw error;
      }
      options?.onRetry?.(attempt + 1, error);
      await waitBeforeRetry(PLAY_INFO_RETRY_DELAY_MS, options?.signal);
    }
  }
  throw new AbsServerUnavailableError();
};

export const playbackApi = {
  getPlayInfo(itemId: string, options?: PlayInfoRequestOptions) {
    return postPlayInfoWithRetry(
      `/api/items/${itemId}/play`,
      {
        deviceInfo: {
          id: "react-native-player",
          name: "laabs audio",
          version: "1.0.0",
        },
        supportedMimeTypes: directPlayMimeTypes(),
        forceDirectPlay: false,
        forceTranscode: false,
      },
      options,
    );
  },

  getEpisodePlayInfo(itemId: string, episodeId: string, options?: PlayInfoRequestOptions) {
    return postPlayInfoWithRetry(
      `/api/items/${itemId}/play/${episodeId}`,
      {
        deviceInfo: {
          id: "react-native-player",
          name: "laabs audio",
          version: "1.0.0",
        },
        supportedMimeTypes: directPlayMimeTypes(),
        forceDirectPlay: false,
        forceTranscode: false,
      },
      options,
    );
  },
};
