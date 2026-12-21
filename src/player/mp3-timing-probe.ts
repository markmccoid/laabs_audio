/**
 * Decide, per streamed audio file, whether the native player needs precise asset timing.
 *
 * AVURLAssetPreferPreciseDurationAndTimingKey makes AVFoundation download nearly a whole
 * remote MP3 before it reports ready (~170 MB for a 6h book). It only buys accuracy for
 * variable-bitrate MP3s: without it AVFoundation seeks by an estimate, which is exact for
 * constant-bitrate MP3 (and for AAC/M4B, which carry sample tables) but can land many
 * seconds off in a VBR MP3, putting Read-Along, bookmarks and clips out of step.
 *
 * Audiobookshelf's metadata cannot tell the two apart (ffprobe estimates a VBR MP3 without
 * a Xing table from its first frame, so it looks constant-bitrate). So for MP3 we read the
 * start of the file with a range request, look for an Info (CBR) / Xing / VBRI tag, and
 * otherwise compare the bitrate of the first few hundred frames. The verdict is cached per
 * file, so each file is probed once. Only a positive VBR match enables precise timing; a
 * timed-out, failed, or inconclusive probe fails open to fast start (uncached) so a slow
 * network never falls back to downloading the entire MP3 before playback can begin.
 */
import { Platform } from "react-native";
import { createMMKV } from "react-native-mmkv";
import type { PlaybackSource } from "./types";

export type Mp3Classification =
  | { kind: "need-more"; offset: number }
  | { kind: "cbr"; reason: string; frames: number }
  | { kind: "vbr"; reason: string; frames: number }
  | { kind: "unknown"; reason: string; frames: number };

export type PreciseTimingVerdict = {
  precise: boolean;
  reason: string;
  cached: boolean;
};

const FIRST_RANGE_BYTES = 128 * 1024;
const SECOND_RANGE_BYTES = 64 * 1024;
const MIN_FRAMES_FOR_CBR = 20;
const PROBE_TIMEOUT_MS = 2500;
const CACHE_VERSION = 1;

const BITRATES_V1_L3 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
const BITRATES_V2_L3 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0];
const SAMPLE_RATES: Record<number, number[]> = {
  3: [44100, 48000, 32000],
  2: [22050, 24000, 16000],
  0: [11025, 12000, 8000],
};

type FrameHeader = { size: number; bitrateIndex: number; version: number; mono: boolean };

const readFrameHeader = (bytes: Uint8Array, at: number): FrameHeader | null => {
  if (at + 4 > bytes.length) return null;
  const b1 = bytes[at + 1];
  const b2 = bytes[at + 2];
  if (bytes[at] !== 0xff || (b1 & 0xe0) !== 0xe0) return null;
  const version = (b1 >> 3) & 3;
  const layer = (b1 >> 1) & 3;
  if (version === 1 || layer !== 1) return null; // reserved version, or not Layer III
  const bitrateIndex = (b2 >> 4) & 0xf;
  const sampleRateIndex = (b2 >> 2) & 3;
  if (bitrateIndex === 0 || bitrateIndex === 15 || sampleRateIndex === 3) return null;
  const padding = (b2 >> 1) & 1;
  const sampleRate = SAMPLE_RATES[version][sampleRateIndex];
  const bitrate = (version === 3 ? BITRATES_V1_L3 : BITRATES_V2_L3)[bitrateIndex] * 1000;
  const samplesPerFrame = version === 3 ? 1152 : 576;
  const size = Math.floor(((samplesPerFrame / 8) * bitrate) / sampleRate) + padding;
  return { size, bitrateIndex, version, mono: ((bytes[at + 3] >> 6) & 3) === 3 };
};

const ascii = (bytes: Uint8Array, at: number, length: number) =>
  at + length <= bytes.length ? String.fromCharCode(...bytes.subarray(at, at + length)) : "";

/** Size of a leading ID3v2 tag (0 when there is none). */
export const id3TagSize = (bytes: Uint8Array): number => {
  if (ascii(bytes, 0, 3) !== "ID3" || bytes.length < 10) return 0;
  const size = ((bytes[6] & 0x7f) << 21) | ((bytes[7] & 0x7f) << 14) | ((bytes[8] & 0x7f) << 7) | (bytes[9] & 0x7f);
  const hasFooter = (bytes[5] & 0x10) !== 0;
  return 10 + size + (hasFooter ? 10 : 0);
};

/**
 * Classify the start of an MP3. `afterId3` means the buffer already starts past the ID3 tag
 * (the second range request); otherwise a tag larger than the buffer asks for more bytes.
 */
export const classifyMp3Bytes = (bytes: Uint8Array, options: { afterId3?: boolean } = {}): Mp3Classification => {
  let start = 0;
  if (!options.afterId3) {
    start = id3TagSize(bytes);
    if (start + 4 > bytes.length) return { kind: "need-more", offset: start };
  }

  // First frame: a valid header whose following frame is also valid (rules out stray 0xFF bytes).
  let first = -1;
  for (let at = start; at + 4 <= bytes.length; at += 1) {
    const header = readFrameHeader(bytes, at);
    if (!header) continue;
    const next = at + header.size;
    if (next + 4 > bytes.length || readFrameHeader(bytes, next)) {
      first = at;
      break;
    }
  }
  if (first < 0) return { kind: "unknown", reason: "no MPEG audio frame found", frames: 0 };

  const firstHeader = readFrameHeader(bytes, first)!;
  const sideInfo = firstHeader.version === 3 ? (firstHeader.mono ? 17 : 32) : (firstHeader.mono ? 9 : 17);
  const tag = ascii(bytes, first + 4 + sideInfo, 4);
  if (tag === "Info") return { kind: "cbr", reason: "Info tag", frames: 1 };
  if (tag === "Xing") return { kind: "vbr", reason: "Xing tag", frames: 1 };
  if (ascii(bytes, first + 36, 4) === "VBRI") return { kind: "vbr", reason: "VBRI tag", frames: 1 };

  const bitrates = new Set<number>();
  let frames = 0;
  let at = first;
  while (at + 4 <= bytes.length) {
    const header = readFrameHeader(bytes, at);
    if (!header) break;
    if (at + header.size > bytes.length) break; // last frame is cut off by the range
    bitrates.add(header.bitrateIndex);
    frames += 1;
    at += header.size;
  }
  if (bitrates.size > 1) return { kind: "vbr", reason: "bitrate varies between frames", frames };
  if (frames < MIN_FRAMES_FOR_CBR) return { kind: "unknown", reason: "too few frames to judge", frames };
  return { kind: "cbr", reason: "constant bitrate across frames", frames };
};

export const isMp3Source = (source: PlaybackSource) => {
  const codec = source.codec?.toLowerCase();
  if (codec) return codec === "mp3";
  if (source.mimeType) return source.mimeType === "audio/mpeg" || source.mimeType === "audio/mp3";
  return /\.mp3(\?|$)/i.test(source.uri ?? "");
};

type VerdictStore = {
  get: (key: string) => string | undefined;
  set: (key: string, value: string) => void;
};

let defaultStore: VerdictStore | null = null;
const getDefaultStore = (): VerdictStore => {
  if (!defaultStore) {
    const storage = createMMKV({ id: "mp3-timing-probe" });
    defaultStore = { get: (key) => storage.getString(key), set: (key, value) => storage.set(key, value) };
  }
  return defaultStore;
};

const inFlight = new Map<string, Promise<PreciseTimingVerdict>>();

type ProbeDeps = {
  /** Only AVFoundation honours precise timing; ExoPlayer ignores the option. */
  isIOS?: boolean;
  fetchImpl?: typeof fetch;
  store?: VerdictStore;
  timeoutMs?: number;
};

const fetchRange = async (
  source: PlaybackSource,
  from: number,
  length: number,
  fetchImpl: typeof fetch,
  signal: AbortSignal,
): Promise<Uint8Array | null> => {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal.addEventListener("abort", abort, { once: true });
  try {
    const response = await fetchImpl(source.uri!, {
      headers: { ...(source.headers ?? {}), Range: `bytes=${from}-${from + length - 1}` },
      signal: controller.signal,
    });
    // A 200 would be the whole file: abandon it rather than download the book.
    if (response.status !== 206) {
      controller.abort();
      return null;
    }
    return new Uint8Array(await response.arrayBuffer());
  } finally {
    signal.removeEventListener("abort", abort);
  }
};

const probe = async (source: PlaybackSource, deps: Required<Pick<ProbeDeps, "fetchImpl" | "timeoutMs">>): Promise<{ precise: boolean; reason: string; definitive: boolean }> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), deps.timeoutMs);
  try {
    const head = await fetchRange(source, 0, FIRST_RANGE_BYTES, deps.fetchImpl, controller.signal);
    if (!head) return { precise: false, reason: "server did not honour the range request", definitive: false };
    let result = classifyMp3Bytes(head);
    if (result.kind === "need-more") {
      const rest = await fetchRange(source, result.offset, SECOND_RANGE_BYTES, deps.fetchImpl, controller.signal);
      if (!rest) return { precise: false, reason: "server did not honour the range request", definitive: false };
      result = classifyMp3Bytes(rest, { afterId3: true });
    }
    if (result.kind === "need-more") return { precise: false, reason: "header not found", definitive: false };
    return {
      precise: result.kind === "vbr",
      reason: `${result.kind}: ${result.reason}`,
      definitive: result.kind !== "unknown",
    };
  } catch (error) {
    return { precise: false, reason: `probe failed: ${error instanceof Error ? error.message : String(error)}`, definitive: false };
  } finally {
    clearTimeout(timer);
  }
};

/**
 * Whether the native player should open this streamed source with precise timing.
 * Never rejects; failed, timed-out, or inconclusive probes fail open (`precise: false`,
 * uncached) so slow networks can still start playback without scanning the entire file.
 */
export const resolvePreciseTiming = (source: PlaybackSource, deps: ProbeDeps = {}): Promise<PreciseTimingVerdict> => {
  if (source.isLocal || !source.uri) return Promise.resolve({ precise: true, reason: "local file", cached: false });
  if (!(deps.isIOS ?? Platform.OS === "ios")) {
    return Promise.resolve({ precise: false, reason: "platform ignores precise timing", cached: false });
  }
  if (source.mimeType === "application/vnd.apple.mpegurl") {
    return Promise.resolve({ precise: false, reason: "HLS stream", cached: false });
  }
  if (!isMp3Source(source)) return Promise.resolve({ precise: false, reason: `not MP3 (${source.codec ?? source.mimeType ?? "unknown"})`, cached: false });
  if (!source.timingKey) return Promise.resolve({ precise: true, reason: "no file identity to cache against", cached: false });

  const store = deps.store ?? getDefaultStore();
  const key = `v${CACHE_VERSION}|${source.timingKey}`;
  const stored = store.get(key);
  if (stored === "precise" || stored === "fast") {
    return Promise.resolve({ precise: stored === "precise", reason: "cached", cached: true });
  }
  const existing = inFlight.get(key);
  if (existing) return existing;

  const run = probe(source, {
    fetchImpl: deps.fetchImpl ?? fetch,
    timeoutMs: deps.timeoutMs ?? PROBE_TIMEOUT_MS,
  }).then((result) => {
    if (result.definitive) store.set(key, result.precise ? "precise" : "fast");
    return { precise: result.precise, reason: result.reason, cached: false };
  }).finally(() => inFlight.delete(key));
  inFlight.set(key, run);
  return run;
};

/** Test-only. */
export const resetPreciseTimingProbeForTests = () => {
  inFlight.clear();
  defaultStore = null;
};
