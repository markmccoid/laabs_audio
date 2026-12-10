import { Platform } from "react-native";
import type { AudiobookSession } from "../types/absTypes";
import { absClient } from "./abs-client";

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

export const playbackApi = {
  getPlayInfo(itemId: string, options?: { signal?: AbortSignal }) {
    return absClient.post<AudiobookSession>(`/api/items/${itemId}/play`, {
      deviceInfo: {
        id: "react-native-player",
        name: "laabs audio",
        version: "1.0.0",
      },
      supportedMimeTypes: directPlayMimeTypes(),
      forceDirectPlay: false,
      forceTranscode: false,
    }, options);
  },

  getEpisodePlayInfo(itemId: string, episodeId: string, options?: { signal?: AbortSignal }) {
    return absClient.post<AudiobookSession>(`/api/items/${itemId}/play/${episodeId}`, {
      deviceInfo: {
        id: "react-native-player",
        name: "laabs audio",
        version: "1.0.0",
      },
      supportedMimeTypes: directPlayMimeTypes(),
      forceDirectPlay: false,
      forceTranscode: false,
    }, options);
  },
};
