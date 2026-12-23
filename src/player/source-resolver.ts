import { authService } from "../auth/auth-service";
import { authStore } from "../auth/auth-store";
import type { AudioTrack, AudiobookSession } from "../types/absTypes";
import type { PlaybackSource } from "./types";

const isAbsoluteUrl = (url: string) => /^https?:\/\//i.test(url);

const buildAbsoluteUrl = (baseUrl: string, path: string) => {
  if (isAbsoluteUrl(path)) return path;
  if (path.startsWith("/")) return `${baseUrl}${path}`;
  return `${baseUrl}/${path}`;
};

const appendToken = (url: string, token: string) => {
  const separator = url.includes("?") ? "&" : "?";
  return `${url}${separator}token=${encodeURIComponent(token)}`;
};

const getAuthContext = () => {
  const { accessToken, serverUrl } = authStore.getState();
  if (!accessToken || !serverUrl) {
    throw new Error("Missing auth context for audio source resolution");
  }
  return { accessToken, baseUrl: authService.normalizeServerUrl(serverUrl) };
};

/**
 * Identity of the file itself (not the session URL, which changes every load), so the
 * precise-timing probe runs once per file. Changes if the file is replaced on the server.
 */
const buildFileTimingKey = (
  libraryItemId: string,
  track: Partial<Pick<AudioTrack, "metadata" | "contentUrl" | "duration">>,
  trackIndex: number,
) =>
  [
    libraryItemId,
    track.metadata?.relPath ?? track.contentUrl?.replace(/\?.*$/, "") ?? `track-${trackIndex}`,
    track.metadata?.size ?? "",
    track.metadata?.mtimeMs ?? "",
    Math.round((track.duration ?? 0) * 1000),
  ].join("|");

/** Timing keys of an item's source files, also available when the session itself streams HLS. */
export const resolveSourceFileKeys = (
  session: AudiobookSession,
  episodeId: string | null,
): string[] => {
  const media = session.libraryItem.media;
  const episode = episodeId ? media.episodes?.find((entry) => entry.id === episodeId) : null;
  const files = episodeId
    ? [episode?.audioTrack ?? episode?.audioFile].filter((file) => file != null)
    : (media.tracks ?? []);
  return files
    .filter((file) => file.metadata?.relPath)
    .map((file, index) => buildFileTimingKey(session.libraryItem.id, file, index));
};

export const resolveTrackSource = (
  session: AudiobookSession,
  track: AudioTrack,
  trackIndex: number
): PlaybackSource => {
  const { accessToken, baseUrl } = getAuthContext();

  let uri: string | null = null;

  if (track.contentUrl) {
    uri = buildAbsoluteUrl(baseUrl, track.contentUrl);
  }

  if (!uri) {
    const fallbackTrack = session.libraryItem.media.tracks?.[trackIndex];
    if (fallbackTrack?.contentUrl) {
      uri = buildAbsoluteUrl(baseUrl, fallbackTrack.contentUrl);
    }
  }

  if (!uri) {
    const trackId = track.index ?? trackIndex + 1;
    uri = `${baseUrl}/public/session/${session.id}/track/${trackId}`;
  }

  const requiresAuthHeader = track.mimeType !== "application/vnd.apple.mpegurl";
  const streamUri = appendToken(uri, accessToken);

  const timingKey = buildFileTimingKey(session.libraryItem.id, track, trackIndex);

  return {
    uri: streamUri,
    codec: track.codec ?? undefined,
    timingKey,
    headers: requiresAuthHeader
      ? {
          Authorization: `Bearer ${accessToken}`,
          "Accept-Encoding": "identity",
        }
      : undefined,
    mimeType: track.mimeType ?? undefined,
  };
};
