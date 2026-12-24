import { clearReliableTimer, setReliableTimeout } from "../utils/reliable-timer";

/**
 * Make sure the server has the HLS segment a stream is about to start from.
 *
 * Audiobookshelf lists every 6 s segment in the playlist straight away, but starts transcoding 30 s
 * before the position *it* has saved. When the app's position is further back than that, the segment
 * holding it does not exist and returns 404. AVPlayer then gives up on that segment for the life of
 * the item, and the first seek lands on the next one that exists, several seconds too late.
 *
 * Requesting the missing segment makes the server restart its transcode around it, so ask for it
 * here, before AVPlayer opens the stream. Any unexpected answer fails open to loading right away.
 */

/** Fixed by Audiobookshelf's `Stream.js` (`segmentLength` and `maxSeekBackTime`). */
const SEGMENT_SECONDS = 6;
const TRANSCODE_LEAD_SECONDS = 30;

const SEGMENT_POLL_INTERVAL_MS = 250;
const SEGMENT_REQUEST_TIMEOUT_MS = 2_500;
/** Covers stopping the old transcode, the server's reset pause, and the first new segments. */
export const HLS_START_SEGMENT_WAIT_MS = 6_000;

export type HlsStartSegmentOutcome = "ready" | "timeout" | "unavailable" | "aborted";
export type HlsStartSegmentResult = { outcome: HlsStartSegmentOutcome; waitedMs: number; requests: number };

/** The segment to wait for, or null when the server's transcode already covers the position. */
export const resolveMissingStartSegment = (
  positionMs: number,
  serverStartSeconds: number | null | undefined,
): number | null => {
  if (typeof serverStartSeconds !== "number" || !Number.isFinite(serverStartSeconds)) return null;
  if (!Number.isFinite(positionMs)) return null;
  const firstTranscoded = Math.floor(
    Math.max(serverStartSeconds - TRANSCODE_LEAD_SECONDS, 0) / SEGMENT_SECONDS,
  );
  const target = Math.floor(Math.max(positionMs, 0) / 1000 / SEGMENT_SECONDS);
  return target < firstTranscoded ? target : null;
};

/**
 * Segment URL as AVPlayer resolves it from the playlist: same folder, without the playlist's query,
 * so the access token is not repeated. Null when this is not an Audiobookshelf playlist.
 */
export const buildHlsSegmentUrl = (playlistUrl: string | undefined, segment: number): string | null => {
  const path = playlistUrl?.split("?")[0];
  if (!path?.endsWith("/output.m3u8")) return null;
  return path.replace(/output\.m3u8$/, `output-${segment}.ts`);
};

const pause = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    const finish = () => {
      clearReliableTimer(timer);
      signal?.removeEventListener("abort", finish);
      resolve();
    };
    const timer = setReliableTimeout(finish, ms);
    signal?.addEventListener("abort", finish, { once: true });
  });

/** HEAD runs the same server route as GET, without downloading the segment twice. */
const requestSegmentStatus = async (
  url: string,
  timeoutMs: number,
  fetchImpl: typeof fetch,
  signal?: AbortSignal,
): Promise<number | null> => {
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timer = setReliableTimeout(abort, timeoutMs);
  signal?.addEventListener("abort", abort, { once: true });
  try {
    const response = await fetchImpl(url, { method: "HEAD", cache: "no-store", signal: controller.signal });
    return response.status;
  } catch {
    return null;
  } finally {
    clearReliableTimer(timer);
    signal?.removeEventListener("abort", abort);
  }
};

export const waitForHlsStartSegment = async (options: {
  url: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}): Promise<HlsStartSegmentResult> => {
  const { url, signal, timeoutMs = HLS_START_SEGMENT_WAIT_MS, fetchImpl = fetch } = options;
  const startedAt = Date.now();
  let requests = 0;
  const finish = (outcome: HlsStartSegmentOutcome): HlsStartSegmentResult => ({
    outcome, waitedMs: Math.max(0, Date.now() - startedAt), requests,
  });
  while (true) {
    if (signal?.aborted) return finish("aborted");
    const remainingMs = timeoutMs - (Date.now() - startedAt);
    if (remainingMs <= 0) return finish("timeout");
    requests += 1;
    const status = await requestSegmentStatus(
      url, Math.min(SEGMENT_REQUEST_TIMEOUT_MS, remainingMs), fetchImpl, signal,
    );
    if (signal?.aborted) return finish("aborted");
    if (status !== null && status >= 200 && status < 300) return finish("ready");
    // Only 404 means "not transcoded yet".
    if (status !== 404) return finish("unavailable");
    await pause(SEGMENT_POLL_INTERVAL_MS, signal);
  }
};
