import Constants from "expo-constants";
import * as Device from "expo-device";
import { Platform } from "react-native";
import {
  PLAY_INFO_REQUEST_TIMEOUT_MS,
  PLAY_INFO_RETRY_DELAY_MS,
} from "../player/playback-start-attempt";
import { mmkvStorage } from "../store/mmkv-storage";
import type { AudiobookSession } from "../types/absTypes";
import { AbsApiError, AbsServerUnavailableError, absClient } from "./abs-client";
import { clearReliableTimer, setReliableTimeout } from "../utils/reliable-timer";

const DEVICE_ID_STORAGE_KEY = "laabs-device-id";
const CLIENT_NAME = "LAABS Audio";
let cachedDeviceId: string | null = null;

const getOrCreateDeviceId = (): string => {
  if (cachedDeviceId) return cachedDeviceId;
  try {
    const stored = mmkvStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (typeof stored === "string" && stored.trim().length > 0) {
      cachedDeviceId = stored.trim();
      return cachedDeviceId;
    }
  } catch {
    // Ignore storage read failures (e.g. mocked test environments) and fall back to memory.
  }
  const generated = `laabs-${Platform.OS}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  cachedDeviceId = generated;
  try {
    mmkvStorage.setItem(DEVICE_ID_STORAGE_KEY, generated);
  } catch {
    // Best-effort persistence.
  }
  return generated;
};

export const buildPlaybackDeviceInfo = () => {
  const clientVersion =
    (typeof Constants?.expoConfig?.version === "string" && Constants.expoConfig.version.trim()) ||
    "1.0.0";
  const manufacturer =
    (typeof Device?.manufacturer === "string" && Device.manufacturer.trim()) ||
    (Platform.OS === "ios" ? "Apple" : Platform.OS);
  const model =
    (typeof Device?.modelName === "string" && Device.modelName.trim()) ||
    (typeof Device?.deviceName === "string" && Device.deviceName.trim()) ||
    Platform.OS;

  return {
    deviceId: getOrCreateDeviceId(),
    clientName: CLIENT_NAME,
    clientVersion,
    manufacturer,
    model,
  };
};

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

export type PlayInfoRequestOptions = {
  signal?: AbortSignal;
  onRetry?: (attempt: number, error: unknown) => void;
  forceDirectPlay?: boolean;
  forceTranscode?: boolean;
  /**
   * Open the session beside the one already playing. Audiobookshelf closes a device's open
   * sessions whenever that device starts another, so a warm-up needs its own device ID.
   */
  parallelSession?: boolean;
};

const buildPlayInfoBody = (options?: PlayInfoRequestOptions): Record<string, unknown> => ({
  deviceInfo: options?.parallelSession
    ? { ...buildPlaybackDeviceInfo(), deviceId: `${getOrCreateDeviceId()}-hls-warmup` }
    : buildPlaybackDeviceInfo(),
  mediaPlayer: Platform.OS,
  supportedMimeTypes: directPlayMimeTypes(),
  forceDirectPlay: Boolean(options?.forceDirectPlay),
  forceTranscode: Boolean(options?.forceTranscode),
});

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
      clearReliableTimer(timer);
      reject(signal?.reason ?? new Error("Audiobookshelf request was cancelled"));
    };
    const timer = setReliableTimeout(() => {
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
      buildPlayInfoBody(options),
      options,
    );
  },

  getEpisodePlayInfo(itemId: string, episodeId: string, options?: PlayInfoRequestOptions) {
    return postPlayInfoWithRetry(
      `/api/items/${itemId}/play/${episodeId}`,
      buildPlayInfoBody(options),
      options,
    );
  },
};
