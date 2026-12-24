/**
 * Smart DirectPlay-vs-HLS startup policy for streamed audiobooks and episodes.
 *
 * Separates immutable file facts (MP4 `moov` atom size/offset, iOS DirectPlay
 * decode incompatibility) from transient network facts (observed end-to-end
 * throughput to this Audiobookshelf server on the current network session).
 *
 * - Immutable file facts are cached in MMKV keyed by `(server, item, episode)`
 *   and validated against the file fingerprint (`timingKey`), so replacing a
 *   file on the server automatically invalidates stale verdicts.
 * - Network speed and current-network slow latches stay in memory and reset
 *   immediately on any `NetInfo` transition (e.g., leaving slow hotel Wi-Fi or
 *   cellular for fast home Wi-Fi), preventing a slow connection from trapping a
 *   book on HLS on a faster network.
 */
import { createMMKV } from "react-native-mmkv";
import {
  DIRECT_PLAY_HLS_FALLBACK_TIMEOUT_MS,
  isStreamedPlaybackStartFailure,
  PlaybackCancelledError,
  PlaybackStorageFailureError,
} from "./playback-start-attempt";
import type { PlaybackSource } from "./types";
import { clearReliableTimer, setReliableTimeout } from "../utils/reliable-timer";

/**
 * - `slow_direct_play`: remembered for the current network only.
 * - `direct_play_error`: iOS cannot decode or parse the file; remembered until the file changes.
 * - `direct_play_interrupted`: anything else (dropped connection, server error, failed seek).
 *   Worth trying HLS now, but says nothing about the file, so it is never remembered.
 */
export type HlsFallbackReason =
  | "slow_direct_play"
  | "direct_play_error"
  | "direct_play_interrupted";

/**
 * AVFoundation errors that describe the file itself: decodeFailed, invalidSourceMedia,
 * fileFormatNotRecognized, fileFailedToParse, decoderNotFound, incompatibleAsset.
 */
const INCOMPATIBLE_MEDIA_ERROR_PATTERN =
  /AVFoundationErrorDomain -(?:11821|11822|11828|11829|11833|11848)\b/;

const AUTH_ERROR_PATTERN =
  /\b(?:auth(?:entication|orization)?|login|sign[- ]?in|unauthorized|forbidden|logged out)\b|missing auth context/i;

const STORAGE_OR_PROTECTION_ERROR_PATTERN =
  /\b(?:storage|sqlite|checkpoint|native build)\b|\b(?:save|protect|protection)\b.*\blistening position\b|\blistening position\b.*\b(?:protection|requires a new native build|without its listener identity)\b/i;

const CANCELLATION_ERROR_PATTERN =
  /\b(?:superseded|cancelled by pause|was cancelled|request cancelled)\b/i;

export const isNonFallbackAuthOrStorageError = (error: unknown): boolean => {
  if (error instanceof PlaybackStorageFailureError) {
    return true;
  }
  if (error instanceof Error) {
    if (error.name === "ImportedAudioUnavailableError") {
      return true;
    }
    const status = (error as Error & { status?: unknown }).status;
    if (error.name === "AbsApiError" && (status === 401 || status === 403)) {
      return true;
    }
    const text = `${error.name} ${error.message}`;
    if (AUTH_ERROR_PATTERN.test(text) || STORAGE_OR_PROTECTION_ERROR_PATTERN.test(text)) {
      return true;
    }
  }
  return false;
};

export const resolveHlsFallbackReason = (error: unknown): HlsFallbackReason | null => {
  if (error instanceof PlaybackCancelledError || isNonFallbackAuthOrStorageError(error)) {
    return null;
  }
  if (error instanceof Error) {
    const text = `${error.name} ${error.message}`;
    if (CANCELLATION_ERROR_PATTERN.test(text)) {
      return null;
    }
    if (/timed out|timeout|did not become ready|predicted slow directplay/i.test(text)) {
      return "slow_direct_play";
    }
  }
  if (isStreamedPlaybackStartFailure(error)) {
    return "slow_direct_play";
  }
  return error instanceof Error && INCOMPATIBLE_MEDIA_ERROR_PATTERN.test(error.message)
    ? "direct_play_error"
    : "direct_play_interrupted";
};

/** Whether DirectPlay is worth trying after an HLS stream we chose ourselves failed. */
export const canTryDirectPlayAfterHlsFailure = (error: unknown): boolean =>
  resolveHlsFallbackReason(error) !== null;

export const MP4_PROBE_HEAD_BYTES = 4096;
export const MP4_PROBE_JUMP_BYTES = 16;
export const MP4_PROBE_MAX_JUMPS = 4;
/**
 * The probe shares a slow link with the DirectPlay download and needs up to five round trips. It
 * must still finish before `LARGE_MOOV_DIRECT_PLAY_TIMEOUT_MS` to bring that cutover forward.
 */
export const MP4_PROBE_TIMEOUT_MS = 4_000;

/** Files whose `moov` atom is at least 2 MB take noticeable time on slow links. */
export const LARGE_MOOV_BYTES = 2 * 1024 * 1024;
/** Skip DirectPlay up front when predicted `moov` download exceeds 5 seconds. */
export const PREDICTED_DIRECT_PLAY_HLS_THRESHOLD_SECONDS = 5;
/** Shorter DirectPlay cutover when `moov` is known large and throughput is cold. */
export const LARGE_MOOV_DIRECT_PLAY_TIMEOUT_MS = 6_000;
/** Staggered Option B hedge: pre-warm HLS session while DirectPlay keeps loading. */
export const HLS_HEDGE_WARMUP_DELAY_MS = 2_500;
/**
 * Later warm-up when DirectPlay will probably win: native is already progressing, or the `moov` is
 * small and a recent speed measurement says the connection is fast.
 */
export const HLS_HEDGE_LIKELY_FAST_DELAY_MS = 6_000;
/** Budget for an HLS start the policy chose itself, leaving time to try DirectPlay instead. */
export const POLICY_HLS_READY_TIMEOUT_MS = 40_000;
/** After HLS fails for a playable, try DirectPlay first for this long. */
export const HLS_FAILURE_TTL_MS = 10 * 60 * 1000;
/** Extra grace if native already reached `readyToPlay` or transferred bytes when the timer fires. */
export const DIRECT_PLAY_PROGRESS_GRACE_MS = 6_000;
/** Only AVFoundation decode/open errors persist across networks (invalidated on file change). */
export const DIRECT_PLAY_INCOMPATIBLE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** Same-network slow latch TTL (cleared immediately on any network transition). */
export const SLOW_NETWORK_LATCH_TTL_MS = 30 * 60 * 1000;
/** Same-network throughput estimate TTL (cleared immediately on any network transition). */
export const THROUGHPUT_SAMPLE_MAX_AGE_MS = 15 * 60 * 1000;

const MAX_STORED_RECORDS = 300;
const STORAGE_KEY = "stream-hls-policy:v2";
/**
 * v1 could hold incompatibility verdicts caused by ordinary network errors, so only its `moov`
 * sizes are carried over. Without them every known large-header book is unknown again.
 */
const LEGACY_STORAGE_KEY = "stream-hls-policy:v1";
const MIN_THROUGHPUT_SAMPLE_BYTES = 64 * 1024;
/**
 * A startup is only a usable speed sample when it moved enough data. Below this, latency and
 * player setup dominate the elapsed time and make a fast connection look slow.
 */
const MIN_STARTUP_SAMPLE_BYTES = 1024 * 1024;
/**
 * Smaller startups still count when the transfer itself was clearly slow. Otherwise a small book
 * on a slow link teaches us nothing and the next large book waits for DirectPlay to time out.
 */
const MIN_SLOW_STARTUP_SAMPLE_BYTES = 256 * 1024;
const SLOW_STARTUP_TRANSFER_MS = 1_500;
/** Connection and player setup included in every startup time; not download time. */
const STARTUP_OVERHEAD_MS = 500;
const MIN_THROUGHPUT_SAMPLE_MS = 20;
const THROUGHPUT_EWMA_ALPHA = 0.35;

const startupTransferMs = (elapsedMs: number): number =>
  Math.max(MIN_THROUGHPUT_SAMPLE_MS, elapsedMs / 4, elapsedMs - STARTUP_OVERHEAD_MS);

const isUsableStartupSample = (
  bytes: number | null | undefined,
  elapsedMs: number | null | undefined,
): boolean =>
  Boolean(bytes && elapsedMs) &&
  (bytes! >= MIN_STARTUP_SAMPLE_BYTES ||
    (bytes! >= MIN_SLOW_STARTUP_SAMPLE_BYTES &&
      startupTransferMs(elapsedMs!) >= SLOW_STARTUP_TRANSFER_MS));

const RECOGNIZED_TOP_LEVEL_MP4_BOXES = new Set([
  "ftyp",
  "moov",
  "mdat",
  "free",
  "skip",
  "wide",
  "meta",
  "styp",
  "pnot",
  "uuid",
]);

export type Mp4BoxHeader = {
  type: string;
  headerSize: number;
  boxSize: number;
};

export type Mp4MoovLayout = {
  moovOffset: number;
  moovSizeBytes: number;
  moovAtTail: boolean;
};

export type Mp4InspectionResult =
  | ({ kind: "found" } & Mp4MoovLayout)
  | { kind: "jump"; nextOffset: number; sawMdat: boolean }
  | { kind: "not-mp4" }
  | { kind: "incomplete" };

export type StoredPlayableHlsRecord = {
  fileKey: string | null;
  moovSizeBytes: number | null;
  moovAtTail: boolean;
  incompatibleAtMs: number | null;
  updatedAtMs: number;
};

export type InitialPlayDecision =
  | {
      preferHls: true;
      reason: "incompatible_file" | "predicted_slow_moov" | "slow_on_current_network";
      moovSizeBytes: number | null;
      predictedDirectPlayMs?: number;
    }
  | {
      preferHls: false;
      moovSizeBytes: number | null;
      directPlayTimeoutMs: number;
    };

export type NetworkTransitionInfo = {
  type?: string | null;
  isConnected?: boolean | null;
  cellularGeneration?: string | null;
  ssid?: string | null;
  bssid?: string | null;
};

type PolicyStorage = {
  get: (key: string) => string | undefined;
  set: (key: string, value: string) => void;
};

const isHlsMime = (mimeType?: string | null) => {
  const normalized = mimeType?.trim().toLowerCase();
  return normalized === "application/vnd.apple.mpegurl" || normalized === "application/x-mpegurl";
};

export const normalizePolicyServerUrl = (serverUrl: string | null | undefined): string => {
  const trimmed = serverUrl?.trim() ?? "";
  if (!trimmed) return "default";
  return trimmed.replace(/\/+$/, "").toLowerCase();
};

export const buildPlayableHlsKey = (
  serverUrl: string | null | undefined,
  libraryItemId: string,
  episodeId?: string | null,
): string => `${normalizePolicyServerUrl(serverUrl)}|${libraryItemId}|${episodeId ?? "book"}`;

export const isMp4Source = (source: PlaybackSource): boolean => {
  if (source.isLocal || !source.uri || isHlsMime(source.mimeType)) return false;
  const mime = source.mimeType?.trim().toLowerCase();
  if (mime) {
    if (
      mime === "audio/mp4" ||
      mime === "audio/x-m4a" ||
      mime === "audio/m4a" ||
      mime === "audio/m4b" ||
      mime === "audio/x-m4b" ||
      mime === "video/mp4"
    ) {
      return true;
    }
    return false;
  }
  const path = source.uri.split(/[?#]/, 1)[0] ?? "";
  return /\.(m4b|m4a|mp4)$/i.test(path);
};

const readUint32BE = (bytes: Uint8Array, at: number): number =>
  (((bytes[at] << 24) >>> 0) +
    ((bytes[at + 1] << 16) >>> 0) +
    ((bytes[at + 2] << 8) >>> 0) +
    bytes[at + 3]) >>>
  0;

const readFourCC = (bytes: Uint8Array, at: number): string | null => {
  if (at + 4 > bytes.length) return null;
  let out = "";
  for (let i = 0; i < 4; i += 1) {
    const code = bytes[at + i];
    if (code < 0x20 || code > 0x7e) return null;
    out += String.fromCharCode(code);
  }
  return out;
};

export const parseMp4BoxHeader = (
  bytes: Uint8Array,
  offset: number,
  absoluteOffset = offset,
  totalFileSize?: number,
): Mp4BoxHeader | null => {
  if (offset < 0 || offset + 8 > bytes.length) return null;
  const size32 = readUint32BE(bytes, offset);
  const type = readFourCC(bytes, offset + 4);
  if (!type) return null;

  if (size32 === 1) {
    if (offset + 16 > bytes.length) return null;
    const hi = readUint32BE(bytes, offset + 8);
    const lo = readUint32BE(bytes, offset + 12);
    const size64 = hi * 0x100000000 + lo;
    if (!Number.isSafeInteger(size64) || size64 < 16) return null;
    return { type, headerSize: 16, boxSize: size64 };
  }

  if (size32 === 0) {
    if (totalFileSize !== undefined && totalFileSize > absoluteOffset) {
      return { type, headerSize: 8, boxSize: totalFileSize - absoluteOffset };
    }
    return null;
  }

  if (size32 < 8) return null;
  return { type, headerSize: 8, boxSize: size32 };
};

export const inspectMp4Boxes = (
  bytes: Uint8Array,
  baseOffset = 0,
  totalFileSize?: number,
  sawMdatInitially = false,
): Mp4InspectionResult => {
  if (bytes.length < 8) return { kind: "incomplete" };
  let cursor = 0;
  let sawMdat = sawMdatInitially;

  while (cursor + 8 <= bytes.length) {
    const absoluteOffset = baseOffset + cursor;
    const header = parseMp4BoxHeader(bytes, cursor, absoluteOffset, totalFileSize);
    if (!header) {
      return cursor === 0 && baseOffset === 0 ? { kind: "not-mp4" } : { kind: "incomplete" };
    }
    if (cursor === 0 && baseOffset === 0 && !RECOGNIZED_TOP_LEVEL_MP4_BOXES.has(header.type)) {
      return { kind: "not-mp4" };
    }
    if (header.type === "moov") {
      return {
        kind: "found",
        moovOffset: absoluteOffset,
        moovSizeBytes: header.boxSize,
        moovAtTail: sawMdat,
      };
    }
    if (header.type === "mdat") {
      sawMdat = true;
    }
    const nextCursor = cursor + header.boxSize;
    if (nextCursor <= cursor) return { kind: "incomplete" };
    if (nextCursor > bytes.length) {
      const nextOffset = absoluteOffset + header.boxSize;
      if (totalFileSize !== undefined && nextOffset >= totalFileSize) {
        return { kind: "incomplete" };
      }
      return { kind: "jump", nextOffset, sawMdat };
    }
    cursor = nextCursor;
  }

  return { kind: "incomplete" };
};

export const parseContentRangeHeader = (
  header: string | null | undefined,
): { start: number; end: number; total?: number } | null => {
  if (!header) return null;
  const match = /^bytes\s+(\d+)-(\d+)\/(\d+|\*)$/i.exec(header.trim());
  if (!match) return null;
  const start = Number(match[1]);
  const end = Number(match[2]);
  const total = match[3] === "*" ? undefined : Number(match[3]);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return null;
  if (total !== undefined && (!Number.isFinite(total) || total <= 0)) return null;
  return { start, end, total };
};

const fetchMp4Range = async (
  source: PlaybackSource,
  from: number,
  length: number,
  fetchImpl: typeof fetch,
  signal: AbortSignal,
): Promise<{ bytes: Uint8Array; totalSize?: number } | null> => {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal.addEventListener("abort", abort, { once: true });
  try {
    const response = await fetchImpl(source.uri!, {
      headers: {
        ...(source.headers ?? {}),
        Range: `bytes=${from}-${from + length - 1}`,
      },
      signal: controller.signal,
    });
    // Strictly require 206 Partial Content so a 200 response never downloads the whole book.
    if (response.status !== 206) {
      controller.abort();
      return null;
    }
    const range = parseContentRangeHeader(response.headers?.get?.("content-range"));
    if (range && range.start !== from) {
      controller.abort();
      return null;
    }
    const buffer = await response.arrayBuffer();
    return { bytes: new Uint8Array(buffer), totalSize: range?.total };
  } finally {
    signal.removeEventListener("abort", abort);
  }
};

export const probeMp4MoovLayout = async (
  source: PlaybackSource,
  options?: {
    signal?: AbortSignal;
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
  },
): Promise<Mp4MoovLayout | null> => {
  if (!isMp4Source(source)) return null;
  const fetchImpl = options?.fetchImpl ?? (typeof fetch === "function" ? fetch : undefined);
  if (!fetchImpl) return null;

  const controller = new AbortController();
  const onParentAbort = () => controller.abort();
  if (options?.signal?.aborted) return null;
  options?.signal?.addEventListener("abort", onParentAbort, { once: true });
  const timer = setReliableTimeout(() => controller.abort(), options?.timeoutMs ?? MP4_PROBE_TIMEOUT_MS);

  try {
    const head = await fetchMp4Range(source, 0, MP4_PROBE_HEAD_BYTES, fetchImpl, controller.signal);
    if (!head) return null;
    let totalSize = head.totalSize;
    let inspection = inspectMp4Boxes(head.bytes, 0, totalSize, false);
    if (inspection.kind === "found") {
      return {
        moovOffset: inspection.moovOffset,
        moovSizeBytes: inspection.moovSizeBytes,
        moovAtTail: inspection.moovAtTail,
      };
    }

    let jumps = 0;
    while (inspection.kind === "jump" && jumps < MP4_PROBE_MAX_JUMPS) {
      jumps += 1;
      const chunk = await fetchMp4Range(
        source,
        inspection.nextOffset,
        MP4_PROBE_JUMP_BYTES,
        fetchImpl,
        controller.signal,
      );
      if (!chunk) return null;
      totalSize = chunk.totalSize ?? totalSize;
      inspection = inspectMp4Boxes(chunk.bytes, inspection.nextOffset, totalSize, inspection.sawMdat);
      if (inspection.kind === "found") {
        return {
          moovOffset: inspection.moovOffset,
          moovSizeBytes: inspection.moovSizeBytes,
          moovAtTail: inspection.moovAtTail,
        };
      }
    }
    return null;
  } catch {
    return null;
  } finally {
    clearReliableTimer(timer);
    options?.signal?.removeEventListener("abort", onParentAbort);
  }
};

let defaultStorage: PolicyStorage | null = null;
const getDefaultStorage = (): PolicyStorage | null => {
  if (defaultStorage) return defaultStorage;
  try {
    const mmkv = createMMKV({ id: "stream-hls-policy" });
    defaultStorage = {
      get: (key) => mmkv.getString(key),
      set: (key, value) => mmkv.set(key, value),
    };
    return defaultStorage;
  } catch {
    return null;
  }
};

export const createStreamHlsPolicy = (deps?: {
  storage?: PolicyStorage | null;
  now?: () => number;
}) => {
  const now = () => deps?.now?.() ?? Date.now();
  const resolveStorage = () => (deps && "storage" in deps ? deps.storage ?? null : getDefaultStorage());

  let recordsCache: Record<string, StoredPlayableHlsRecord> | null = null;
  let networkSignature: string | null = null;
  const serverThroughput = new Map<string, { bytesPerSec: number; updatedAtMs: number }>();
  /** Servers where a large `moov` recently timed out and no speed has been measured since. */
  const slowServers = new Map<string, number>();
  const slowOnCurrentNetwork = new Map<string, { fileKey: string | null; recordedAtMs: number }>();
  const recentHlsFailures = new Map<string, number>();
  const inFlightProbes = new Map<string, Promise<Mp4MoovLayout | null>>();

  const readStoredRecords = (
    storage: PolicyStorage,
    key: string,
  ): Record<string, StoredPlayableHlsRecord> => {
    try {
      const parsed = JSON.parse(storage.get(key) || "{}") as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, StoredPlayableHlsRecord>;
      }
    } catch {
      // Ignore corrupt cache and start clean.
    }
    return {};
  };

  const loadRecords = (): Record<string, StoredPlayableHlsRecord> => {
    if (recordsCache) return recordsCache;
    const storage = resolveStorage();
    if (!storage) {
      recordsCache = {};
      return recordsCache;
    }
    const records = readStoredRecords(storage, STORAGE_KEY);
    recordsCache = records;
    const legacy = Object.entries(readStoredRecords(storage, LEGACY_STORAGE_KEY));
    if (legacy.length) {
      // Anything learned since the upgrade is newer, so it wins.
      legacy.forEach(([key, record]) => {
        if (!records[key] && record?.moovSizeBytes != null) {
          records[key] = { ...record, incompatibleAtMs: null };
        }
      });
      persistRecords();
      try {
        storage.set(LEGACY_STORAGE_KEY, "{}");
      } catch {
        // Best-effort: carrying the same sizes over again is harmless.
      }
    }
    return records;
  };

  const persistRecords = () => {
    const records = loadRecords();
    const keys = Object.keys(records);
    if (keys.length > MAX_STORED_RECORDS) {
      keys
        .sort((a, b) => (records[a]?.updatedAtMs ?? 0) - (records[b]?.updatedAtMs ?? 0))
        .slice(0, keys.length - MAX_STORED_RECORDS)
        .forEach((key) => {
          delete records[key];
        });
    }
    const storage = resolveStorage();
    if (!storage) return;
    try {
      storage.set(STORAGE_KEY, JSON.stringify(records));
    } catch {
      // Best-effort persistence.
    }
  };

  const getEstimatedBytesPerSec = (serverUrl: string | null | undefined): number | null => {
    const key = normalizePolicyServerUrl(serverUrl);
    const entry = serverThroughput.get(key);
    if (!entry) return null;
    if (now() - entry.updatedAtMs > THROUGHPUT_SAMPLE_MAX_AGE_MS) {
      serverThroughput.delete(key);
      return null;
    }
    return entry.bytesPerSec;
  };

  const predictDirectPlayMs = (
    serverUrl: string | null | undefined,
    moovSizeBytes: number | null | undefined,
  ): number | null => {
    if (!moovSizeBytes || moovSizeBytes <= 0) return null;
    const bytesPerSec = getEstimatedBytesPerSec(serverUrl);
    if (!bytesPerSec || bytesPerSec <= 0) return null;
    return Math.round((moovSizeBytes / bytesPerSec) * 1000);
  };

  const isLargeMoovOnSlowServer = (
    serverUrl: string | null | undefined,
    moovSizeBytes: number | null | undefined,
  ): boolean => {
    if (!moovSizeBytes || moovSizeBytes < LARGE_MOOV_BYTES) return false;
    const recordedAtMs = slowServers.get(normalizePolicyServerUrl(serverUrl));
    return recordedAtMs !== undefined && now() - recordedAtMs < SLOW_NETWORK_LATCH_TTL_MS;
  };

  const upsertRecord = (
    playableKey: string,
    updater: (prev: StoredPlayableHlsRecord | undefined) => StoredPlayableHlsRecord,
  ) => {
    const records = loadRecords();
    records[playableKey] = updater(records[playableKey]);
    persistRecords();
  };

  return {
    notifyNetworkStateChanged(info: NetworkTransitionInfo) {
      const nextSignature = [
        info.type ?? "unknown",
        info.isConnected === false ? "offline" : "online",
        info.cellularGeneration ?? "",
        info.bssid ?? info.ssid ?? "",
      ].join("|");
      if (networkSignature !== null && networkSignature !== nextSignature) {
        serverThroughput.clear();
        slowOnCurrentNetwork.clear();
        slowServers.clear();
        recentHlsFailures.clear();
      }
      networkSignature = nextSignature;
    },

    resetNetworkMeasurements() {
      serverThroughput.clear();
      slowOnCurrentNetwork.clear();
      slowServers.clear();
      recentHlsFailures.clear();
    },

    recordThroughputSample(
      serverUrl: string | null | undefined,
      bytes: number,
      elapsedMs: number,
    ) {
      if (
        !Number.isFinite(bytes) ||
        !Number.isFinite(elapsedMs) ||
        bytes < MIN_THROUGHPUT_SAMPLE_BYTES ||
        elapsedMs < MIN_THROUGHPUT_SAMPLE_MS
      ) {
        return;
      }
      const sampleBytesPerSec = (bytes / elapsedMs) * 1000;
      if (!Number.isFinite(sampleBytesPerSec) || sampleBytesPerSec <= 0) return;
      const key = normalizePolicyServerUrl(serverUrl);
      const prev = serverThroughput.get(key);
      const timestamp = now();
      const nextBytesPerSec =
        prev && timestamp - prev.updatedAtMs <= THROUGHPUT_SAMPLE_MAX_AGE_MS
          ? prev.bytesPerSec * (1 - THROUGHPUT_EWMA_ALPHA) +
            sampleBytesPerSec * THROUGHPUT_EWMA_ALPHA
          : sampleBytesPerSec;
      serverThroughput.set(key, { bytesPerSec: nextBytesPerSec, updatedAtMs: timestamp });
      // A real measurement says more than "slower than expected".
      slowServers.delete(key);
    },

    getEstimatedBytesPerSec,
    predictDirectPlayMs,

    getStoredRecord(
      serverUrl: string | null | undefined,
      libraryItemId: string,
      episodeId?: string | null,
    ): StoredPlayableHlsRecord | null {
      const key = buildPlayableHlsKey(serverUrl, libraryItemId, episodeId);
      return loadRecords()[key] ?? null;
    },

    /** Invalidates stale file-specific memory when a file on the server was replaced. */
    reconcileObservedFile(
      serverUrl: string | null | undefined,
      libraryItemId: string,
      episodeId: string | null | undefined,
      fileKey: string | null | undefined,
    ) {
      if (!fileKey) return;
      const playableKey = buildPlayableHlsKey(serverUrl, libraryItemId, episodeId);
      const existing = loadRecords()[playableKey];
      if (existing && existing.fileKey && existing.fileKey !== fileKey) {
        upsertRecord(playableKey, () => ({
          fileKey,
          moovSizeBytes: null,
          moovAtTail: false,
          incompatibleAtMs: null,
          updatedAtMs: now(),
        }));
        const slow = slowOnCurrentNetwork.get(playableKey);
        if (slow && slow.fileKey && slow.fileKey !== fileKey) {
          slowOnCurrentNetwork.delete(playableKey);
        }
      }
    },

    /**
     * Same check for a session that streams HLS, which never attempts the file directly:
     * `fileKeys` are the item's current source files. Without this, a replaced file would stay
     * on HLS until the incompatibility verdict expired.
     */
    reconcileCurrentFiles(
      serverUrl: string | null | undefined,
      libraryItemId: string,
      episodeId: string | null | undefined,
      fileKeys: string[],
    ) {
      const existing = loadRecords()[buildPlayableHlsKey(serverUrl, libraryItemId, episodeId)];
      if (!fileKeys.length || !existing?.fileKey || fileKeys.includes(existing.fileKey)) return;
      this.reconcileObservedFile(serverUrl, libraryItemId, episodeId, fileKeys[0]);
    },

    /** HLS we chose ourselves could not start, so the next start tries DirectPlay first. */
    recordHlsFailure(
      serverUrl: string | null | undefined,
      libraryItemId: string,
      episodeId?: string | null,
    ) {
      recentHlsFailures.set(buildPlayableHlsKey(serverUrl, libraryItemId, episodeId), now());
    },

    decideInitialPlayStrategy(payload: {
      serverUrl: string | null | undefined;
      libraryItemId: string;
      episodeId?: string | null;
    }): InitialPlayDecision {
      const playableKey = buildPlayableHlsKey(
        payload.serverUrl,
        payload.libraryItemId,
        payload.episodeId,
      );
      const currentTime = now();
      const record = loadRecords()[playableKey];
      const hlsFailedAtMs = recentHlsFailures.get(playableKey);
      const hlsFailedRecently =
        hlsFailedAtMs !== undefined && currentTime - hlsFailedAtMs < HLS_FAILURE_TTL_MS;

      if (
        !hlsFailedRecently &&
        record?.incompatibleAtMs != null &&
        currentTime - record.incompatibleAtMs < DIRECT_PLAY_INCOMPATIBLE_TTL_MS
      ) {
        return {
          preferHls: true,
          reason: "incompatible_file",
          moovSizeBytes: record.moovSizeBytes,
        };
      }

      const slowEntry = slowOnCurrentNetwork.get(playableKey);
      if (slowEntry && !hlsFailedRecently) {
        if (currentTime - slowEntry.recordedAtMs < SLOW_NETWORK_LATCH_TTL_MS) {
          return {
            preferHls: true,
            reason: "slow_on_current_network",
            moovSizeBytes: record?.moovSizeBytes ?? null,
          };
        }
        slowOnCurrentNetwork.delete(playableKey);
      }

      const moovSizeBytes = record?.moovSizeBytes ?? null;
      const predictedMs = predictDirectPlayMs(payload.serverUrl, moovSizeBytes);
      if (
        !hlsFailedRecently &&
        predictedMs !== null &&
        predictedMs > PREDICTED_DIRECT_PLAY_HLS_THRESHOLD_SECONDS * 1000
      ) {
        return {
          preferHls: true,
          reason: "predicted_slow_moov",
          moovSizeBytes,
          predictedDirectPlayMs: predictedMs,
        };
      }

      if (!hlsFailedRecently && isLargeMoovOnSlowServer(payload.serverUrl, moovSizeBytes)) {
        return { preferHls: true, reason: "slow_on_current_network", moovSizeBytes };
      }

      const directPlayTimeoutMs =
        moovSizeBytes !== null && moovSizeBytes >= LARGE_MOOV_BYTES
          ? LARGE_MOOV_DIRECT_PLAY_TIMEOUT_MS
          : DIRECT_PLAY_HLS_FALLBACK_TIMEOUT_MS;

      return {
        preferHls: false,
        moovSizeBytes,
        directPlayTimeoutMs,
      };
    },

    async probeAndRecordMoovLayout(payload: {
      serverUrl: string | null | undefined;
      libraryItemId: string;
      episodeId?: string | null;
      source: PlaybackSource;
      signal?: AbortSignal;
      fetchImpl?: typeof fetch;
      timeoutMs?: number;
    }): Promise<Mp4MoovLayout | null> {
      if (!isMp4Source(payload.source)) return null;
      const playableKey = buildPlayableHlsKey(
        payload.serverUrl,
        payload.libraryItemId,
        payload.episodeId,
      );
      const fileKey = payload.source.timingKey ?? null;
      const existing = loadRecords()[playableKey];
      if (
        existing &&
        existing.moovSizeBytes !== null &&
        (!fileKey || !existing.fileKey || existing.fileKey === fileKey)
      ) {
        return {
          moovOffset: 0,
          moovSizeBytes: existing.moovSizeBytes,
          moovAtTail: existing.moovAtTail,
        };
      }

      const dedupeKey = fileKey ? `${playableKey}::${fileKey}` : playableKey;
      const active = inFlightProbes.get(dedupeKey);
      if (active) return active;

      const task = probeMp4MoovLayout(payload.source, {
        signal: payload.signal,
        fetchImpl: payload.fetchImpl,
        timeoutMs: payload.timeoutMs,
      })
        .then((layout) => {
          if (layout) {
            upsertRecord(playableKey, (prev) => ({
              fileKey: fileKey ?? prev?.fileKey ?? null,
              moovSizeBytes: layout.moovSizeBytes,
              moovAtTail: layout.moovAtTail,
              incompatibleAtMs:
                prev && fileKey && prev.fileKey && prev.fileKey !== fileKey
                  ? null
                  : prev?.incompatibleAtMs ?? null,
              updatedAtMs: now(),
            }));
          }
          return layout;
        })
        .finally(() => {
          if (inFlightProbes.get(dedupeKey) === task) {
            inFlightProbes.delete(dedupeKey);
          }
        });

      inFlightProbes.set(dedupeKey, task);
      return task;
    },

    shouldSwitchToHlsForProbedLayout(
      serverUrl: string | null | undefined,
      layout: Mp4MoovLayout | null | undefined,
    ): { switchNow: boolean; predictedDirectPlayMs: number | null; tightenedTimeoutMs: number } {
      if (!layout) {
        return {
          switchNow: false,
          predictedDirectPlayMs: null,
          tightenedTimeoutMs: DIRECT_PLAY_HLS_FALLBACK_TIMEOUT_MS,
        };
      }
      const predictedMs = predictDirectPlayMs(serverUrl, layout.moovSizeBytes);
      const switchNow =
        isLargeMoovOnSlowServer(serverUrl, layout.moovSizeBytes) ||
        (predictedMs !== null &&
          predictedMs > PREDICTED_DIRECT_PLAY_HLS_THRESHOLD_SECONDS * 1000);
      const tightenedTimeoutMs =
        layout.moovSizeBytes >= LARGE_MOOV_BYTES
          ? LARGE_MOOV_DIRECT_PLAY_TIMEOUT_MS
          : DIRECT_PLAY_HLS_FALLBACK_TIMEOUT_MS;
      return { switchNow, predictedDirectPlayMs: predictedMs, tightenedTimeoutMs };
    },

    recordDirectPlaySuccess(payload: {
      serverUrl: string | null | undefined;
      libraryItemId: string;
      episodeId?: string | null;
      fileKey?: string | null;
      nativeReadyMs?: number | null;
      bytesTransferred?: number | null;
      loadElapsedMs?: number | null;
    }) {
      const playableKey = buildPlayableHlsKey(
        payload.serverUrl,
        payload.libraryItemId,
        payload.episodeId,
      );
      slowOnCurrentNetwork.delete(playableKey);

      const existing = loadRecords()[playableKey];
      if (existing?.incompatibleAtMs != null) {
        upsertRecord(playableKey, (prev) => ({
          fileKey: payload.fileKey ?? prev?.fileKey ?? null,
          moovSizeBytes: prev?.moovSizeBytes ?? null,
          moovAtTail: prev?.moovAtTail ?? false,
          incompatibleAtMs: null,
          updatedAtMs: now(),
        }));
      }

      if (isUsableStartupSample(payload.bytesTransferred, payload.loadElapsedMs)) {
        this.recordThroughputSample(
          payload.serverUrl,
          payload.bytesTransferred!,
          startupTransferMs(payload.loadElapsedMs!),
        );
      } else if (isUsableStartupSample(existing?.moovSizeBytes, payload.nativeReadyMs)) {
        this.recordThroughputSample(
          payload.serverUrl,
          existing!.moovSizeBytes!,
          startupTransferMs(payload.nativeReadyMs!),
        );
      }
    },

    recordDirectPlayFallback(payload: {
      serverUrl: string | null | undefined;
      libraryItemId: string;
      episodeId?: string | null;
      fileKey?: string | null;
      reason: HlsFallbackReason;
      elapsedMs?: number;
    }) {
      const playableKey = buildPlayableHlsKey(
        payload.serverUrl,
        payload.libraryItemId,
        payload.episodeId,
      );
      const timestamp = now();

      if (payload.reason === "direct_play_interrupted") return;
      if (payload.reason === "direct_play_error") {
        upsertRecord(playableKey, (prev) => ({
          fileKey: payload.fileKey ?? prev?.fileKey ?? null,
          moovSizeBytes: prev?.moovSizeBytes ?? null,
          moovAtTail: prev?.moovAtTail ?? false,
          incompatibleAtMs: timestamp,
          updatedAtMs: timestamp,
        }));
        return;
      }

      // Slow DirectPlay is a property of the current network + file size, not permanent.
      slowOnCurrentNetwork.set(playableKey, {
        fileKey: payload.fileKey ?? null,
        recordedAtMs: timestamp,
      });

      // A predicted switch gives up early and proves nothing new about the network.
      const moovSizeBytes = loadRecords()[playableKey]?.moovSizeBytes;
      const elapsedMs = payload.elapsedMs ?? 0;
      if (
        !moovSizeBytes ||
        moovSizeBytes < LARGE_MOOV_BYTES ||
        elapsedMs < LARGE_MOOV_DIRECT_PLAY_TIMEOUT_MS
      ) {
        return;
      }
      // The header had not arrived, so this only gives an upper limit on the speed. Using the limit
      // as an estimate made a 2 Mbps link look like 10 Mbps. Remember "slow" instead, and drop an
      // earlier measurement that this start disproved.
      const serverKey = normalizePolicyServerUrl(payload.serverUrl);
      const estimated = serverThroughput.get(serverKey);
      if (estimated && estimated.bytesPerSec > (moovSizeBytes / elapsedMs) * 1000) {
        serverThroughput.delete(serverKey);
      }
      slowServers.set(serverKey, timestamp);
    },

    resetForTests() {
      recordsCache = {};
      networkSignature = null;
      serverThroughput.clear();
      slowOnCurrentNetwork.clear();
      slowServers.clear();
      recentHlsFailures.clear();
      inFlightProbes.clear();
      const storage = resolveStorage();
      if (storage) {
        try {
          storage.set(STORAGE_KEY, "{}");
        } catch {
          // ignore
        }
      }
    },
  };
};

export const streamHlsPolicy = createStreamHlsPolicy();
