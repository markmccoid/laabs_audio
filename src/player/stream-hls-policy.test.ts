import {
  DIRECT_PLAY_HLS_FALLBACK_TIMEOUT_MS,
  PlaybackCancelledError,
  PlaybackStorageFailureError,
} from "./playback-start-attempt";
import {
  createStreamHlsPolicy,
  DIRECT_PLAY_INCOMPATIBLE_TTL_MS,
  inspectMp4Boxes,
  isMp4Source,
  LARGE_MOOV_DIRECT_PLAY_TIMEOUT_MS,
  parseContentRangeHeader,
  parseMp4BoxHeader,
  probeMp4MoovLayout,
  resolveHlsFallbackReason,
} from "./stream-hls-policy";
import type { PlaybackSource } from "./types";

jest.mock("react-native-mmkv", () => ({
  createMMKV: () => {
    throw new Error("tests should inject storage");
  },
}));

const box = (type: string, totalSize: number, extended = false): Uint8Array => {
  const headerSize = extended ? 16 : 8;
  const out = new Uint8Array(headerSize);
  const view = new DataView(out.buffer);
  if (extended) {
    view.setUint32(0, 1, false);
    for (let i = 0; i < 4; i += 1) out[4 + i] = type.charCodeAt(i);
    const hi = Math.floor(totalSize / 0x100000000);
    const lo = totalSize >>> 0;
    view.setUint32(8, hi, false);
    view.setUint32(12, lo, false);
  } else {
    view.setUint32(0, totalSize, false);
    for (let i = 0; i < 4; i += 1) out[4 + i] = type.charCodeAt(i);
  }
  return out;
};

const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
};

const padTo = (bytes: Uint8Array, size: number) => {
  const out = new Uint8Array(size);
  out.set(bytes);
  return out;
};

const makeMemoryStorage = () => {
  const map = new Map<string, string>();
  return {
    get: (key: string) => map.get(key),
    set: (key: string, value: string) => {
      map.set(key, value);
    },
  };
};

describe("MP4 moov inspection and probing", () => {
  it("detects MP4/M4B sources and ignores local, MP3, and HLS sources", () => {
    expect(isMp4Source({ uri: "https://abs.test/a.m4b", mimeType: "audio/mp4" })).toBe(true);
    expect(isMp4Source({ uri: "https://abs.test/stream/book.m4b?token=x" })).toBe(true);
    expect(isMp4Source({ uri: "https://abs.test/a.mp3", mimeType: "audio/mpeg" })).toBe(false);
    expect(isMp4Source({ uri: "https://abs.test/out.m3u8", mimeType: "application/vnd.apple.mpegurl" })).toBe(false);
    expect(isMp4Source({ uri: "file:///local.m4b", mimeType: "audio/mp4", isLocal: true })).toBe(false);
  });

  it("reads standard, 64-bit extended, and size-to-EOF box headers", () => {
    const ftyp = box("ftyp", 32);
    expect(parseMp4BoxHeader(ftyp, 0)).toEqual({ type: "ftyp", headerSize: 8, boxSize: 32 });

    const bigMdat = box("mdat", 5_000_000_000, true);
    expect(parseMp4BoxHeader(bigMdat, 0)).toEqual({
      type: "mdat",
      headerSize: 16,
      boxSize: 5_000_000_000,
    });

    const eofBox = box("moov", 0);
    expect(parseMp4BoxHeader(eofBox, 0, 500_000_000, 512_000_000)).toEqual({
      type: "moov",
      headerSize: 8,
      boxSize: 12_000_000,
    });
  });

  it("finds a faststart moov immediately inside the first 4 KB", () => {
    const ftyp = padTo(box("ftyp", 32), 32);
    const moov = box("moov", 12_400_000);
    const head = concat(ftyp, moov);
    expect(inspectMp4Boxes(head, 0)).toEqual({
      kind: "found",
      moovOffset: 32,
      moovSizeBytes: 12_400_000,
      moovAtTail: false,
    });
  });

  it("requests a jump past mdat for tail-moov files and rejects non-MP4 bytes", () => {
    const ftyp = padTo(box("ftyp", 32), 32);
    const mdat = box("mdat", 540_000_000);
    expect(inspectMp4Boxes(concat(ftyp, mdat), 0, 552_000_000)).toEqual({
      kind: "jump",
      nextOffset: 540_000_032,
      sawMdat: true,
    });

    const mp3Bytes = new Uint8Array([0x49, 0x44, 0x33, 0x03, 0, 0, 0, 0, 0, 0]);
    expect(inspectMp4Boxes(mp3Bytes, 0)).toEqual({ kind: "not-mp4" });
  });

  it("parses Content-Range headers", () => {
    expect(parseContentRangeHeader("bytes 0-4095/552000000")).toEqual({
      start: 0,
      end: 4095,
      total: 552_000_000,
    });
    expect(parseContentRangeHeader("bytes 0-4095/*")).toEqual({
      start: 0,
      end: 4095,
      total: undefined,
    });
    expect(parseContentRangeHeader("invalid")).toBeNull();
  });

  it("probes a tail-moov M4B in two tiny 206 range requests", async () => {
    const ftyp = padTo(box("ftyp", 32), 32);
    const mdat = box("mdat", 500_000_000);
    const tailMoov = box("moov", 11_500_000);
    const fetchMock = jest.fn(async (_url: unknown, init?: RequestInit) => {
      const range = (init?.headers as Record<string, string>)?.Range;
      if (range === "bytes=0-4095") {
        return {
          status: 206,
          headers: { get: () => "bytes 0-4095/511500032" },
          arrayBuffer: async () => concat(ftyp, mdat).buffer,
        } as unknown as Response;
      }
      if (range === "bytes=500000032-500000047") {
        return {
          status: 206,
          headers: { get: () => "bytes 500000032-500000047/511500032" },
          arrayBuffer: async () => tailMoov.buffer,
        } as unknown as Response;
      }
      throw new Error(`unexpected range: ${range}`);
    });

    const source: PlaybackSource = {
      uri: "https://abs.test/api/items/inst/file/1?token=t",
      mimeType: "audio/mp4",
      headers: { Authorization: "Bearer t" },
    };
    const layout = await probeMp4MoovLayout(source, { fetchImpl: fetchMock as unknown as typeof fetch });
    expect(layout).toEqual({
      moovOffset: 500_000_032,
      moovSizeBytes: 11_500_000,
      moovAtTail: true,
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("fails open and aborts if the server replies 200 instead of 206", async () => {
    let aborted = false;
    const fetchMock = jest.fn(async (_url: unknown, init?: RequestInit) => {
      init?.signal?.addEventListener("abort", () => {
        aborted = true;
      });
      return {
        status: 200,
        headers: { get: () => null },
        arrayBuffer: async () => new ArrayBuffer(0),
      } as unknown as Response;
    });
    const layout = await probeMp4MoovLayout(
      { uri: "https://abs.test/a.m4b", mimeType: "audio/mp4" },
      { fetchImpl: fetchMock as unknown as typeof fetch },
    );
    expect(layout).toBeNull();
    expect(aborted).toBe(true);
  });
});

describe("streamHlsPolicy decisions and expiry", () => {
  it("predicts HLS up front for a large moov on a slow link, and stays DirectPlay on fast Wi-Fi", async () => {
    let clock = 1_000_000;
    const policy = createStreamHlsPolicy({ storage: makeMemoryStorage(), now: () => clock });
    const ftyp = padTo(box("ftyp", 32), 32);
    const moov = box("moov", 12_000_000);
    const fetchMock = jest.fn(async () => ({
      status: 206,
      headers: { get: () => "bytes 0-4095/600000000" },
      arrayBuffer: async () => concat(ftyp, moov).buffer,
    }));

    const layout = await policy.probeAndRecordMoovLayout({
      serverUrl: "https://abs.test",
      libraryItemId: "the-institute",
      source: {
        uri: "https://abs.test/book.m4b",
        mimeType: "audio/mp4",
        timingKey: "the-institute|book.m4b|600000000|1000|72000000",
      },
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    expect(layout?.moovSizeBytes).toBe(12_000_000);

    // Cold throughput: keeps DirectPlay with tightened 6s cutoff for large moov.
    expect(
      policy.decideInitialPlayStrategy({
        serverUrl: "https://abs.test",
        libraryItemId: "the-institute",
      }),
    ).toEqual({
      preferHls: false,
      moovSizeBytes: 12_000_000,
      directPlayTimeoutMs: LARGE_MOOV_DIRECT_PLAY_TIMEOUT_MS,
    });

    // Slow cellular sample: 250 KB/s (2 Mbps) → 12 MB takes 48s → prefer HLS immediately.
    policy.notifyNetworkStateChanged({ type: "cellular", isConnected: true, cellularGeneration: "4g" });
    policy.recordThroughputSample("https://abs.test", 250_000, 1_000);
    expect(
      policy.decideInitialPlayStrategy({
        serverUrl: "https://abs.test",
        libraryItemId: "the-institute",
      }),
    ).toMatchObject({
      preferHls: true,
      reason: "predicted_slow_moov",
      moovSizeBytes: 12_000_000,
    });

    // Walking home onto Wi-Fi resets throughput and slow latches immediately (no 24h Wi-Fi poisoning).
    policy.notifyNetworkStateChanged({ type: "wifi", isConnected: true, ssid: "HomeWiFi" });
    expect(
      policy.decideInitialPlayStrategy({
        serverUrl: "https://abs.test",
        libraryItemId: "the-institute",
      }),
    ).toEqual({
      preferHls: false,
      moovSizeBytes: 12_000_000,
      directPlayTimeoutMs: LARGE_MOOV_DIRECT_PLAY_TIMEOUT_MS,
    });

    // Fast home Wi-Fi sample (15 MB/s) → 12 MB takes 0.8s → stays DirectPlay.
    policy.recordThroughputSample("https://abs.test", 15_000_000, 1_000);
    expect(
      policy.decideInitialPlayStrategy({
        serverUrl: "https://abs.test",
        libraryItemId: "the-institute",
      }),
    ).toEqual({
      preferHls: false,
      moovSizeBytes: 12_000_000,
      directPlayTimeoutMs: LARGE_MOOV_DIRECT_PLAY_TIMEOUT_MS,
    });

    // Small-header book on slow link still stays DirectPlay.
    policy.notifyNetworkStateChanged({ type: "cellular", isConnected: true, cellularGeneration: "3g" });
    policy.recordThroughputSample("https://abs.test", 250_000, 1_000);
    expect(
      policy.decideInitialPlayStrategy({
        serverUrl: "https://abs.test",
        libraryItemId: "small-book",
      }),
    ).toEqual({
      preferHls: false,
      moovSizeBytes: null,
      directPlayTimeoutMs: DIRECT_PLAY_HLS_FALLBACK_TIMEOUT_MS,
    });
    clock += 1;
  });

  it("persists incompatible DirectPlay files across networks until TTL expires or file changes", () => {
    let clock = 10_000;
    const storage = makeMemoryStorage();
    const policy = createStreamHlsPolicy({ storage, now: () => clock });
    policy.notifyNetworkStateChanged({ type: "wifi", isConnected: true, ssid: "Hotel" });

    policy.recordDirectPlayFallback({
      serverUrl: "https://abs.test",
      libraryItemId: "bad-codec",
      fileKey: "bad-codec|a.m4b|100|1|1000",
      reason: "direct_play_error",
    });

    // Survives network transition (incompatible container/codec won't magically work on home Wi-Fi).
    policy.notifyNetworkStateChanged({ type: "wifi", isConnected: true, ssid: "Home" });
    expect(
      policy.decideInitialPlayStrategy({ serverUrl: "https://abs.test", libraryItemId: "bad-codec" }),
    ).toMatchObject({ preferHls: true, reason: "incompatible_file" });

    // Replacing the file on the server invalidates the incompatibility immediately.
    policy.reconcileObservedFile("https://abs.test", "bad-codec", null, "bad-codec|a.m4b|200|2|1000");
    expect(
      policy.decideInitialPlayStrategy({ serverUrl: "https://abs.test", libraryItemId: "bad-codec" }),
    ).toMatchObject({ preferHls: false });

    // Re-record and verify 30-day TTL expiry.
    policy.recordDirectPlayFallback({
      serverUrl: "https://abs.test",
      libraryItemId: "bad-codec",
      fileKey: "bad-codec|a.m4b|200|2|1000",
      reason: "direct_play_error",
    });
    clock += DIRECT_PLAY_INCOMPATIBLE_TTL_MS + 1;
    expect(
      policy.decideInitialPlayStrategy({ serverUrl: "https://abs.test", libraryItemId: "bad-codec" }),
    ).toMatchObject({ preferHls: false });
  });

  it("clears same-network slow latch when switching networks", () => {
    const policy = createStreamHlsPolicy({ storage: makeMemoryStorage() });
    policy.notifyNetworkStateChanged({ type: "wifi", isConnected: true, ssid: "HotelWiFi" });
    policy.recordDirectPlayFallback({
      serverUrl: "https://abs.test",
      libraryItemId: "slow-book",
      reason: "slow_direct_play",
      elapsedMs: 12_000,
    });
    expect(
      policy.decideInitialPlayStrategy({ serverUrl: "https://abs.test", libraryItemId: "slow-book" }),
    ).toMatchObject({ preferHls: true, reason: "slow_on_current_network" });

    policy.notifyNetworkStateChanged({ type: "wifi", isConnected: true, ssid: "HomeWiFi" });
    expect(
      policy.decideInitialPlayStrategy({ serverUrl: "https://abs.test", libraryItemId: "slow-book" }),
    ).toMatchObject({ preferHls: false });
  });
});

describe("resolveHlsFallbackReason error classification", () => {
  it("classifies native timeout and seek errors containing 'saved listening position retained' for HLS fallback", () => {
    expect(
      resolveHlsFallbackReason(
        new Error("Audio did not become ready; saved listening position retained"),
      ),
    ).toBe("slow_direct_play");
    expect(
      resolveHlsFallbackReason(
        new Error("Audio seek did not complete; saved listening position retained"),
      ),
    ).toBe("direct_play_error");
  });

  it("allows media/codec errors containing 'required' to fall back to HLS", () => {
    expect(
      resolveHlsFallbackReason(
        new Error("Player item failed (AVFoundationErrorDomain -11828): A required codec is unavailable"),
      ),
    ).toBe("direct_play_error");
  });

  it("never falls back on auth, storage/protection, or explicit cancellation errors", () => {
    expect(resolveHlsFallbackReason(new PlaybackCancelledError())).toBeNull();
    expect(resolveHlsFallbackReason(new PlaybackStorageFailureError())).toBeNull();
    expect(
      resolveHlsFallbackReason(
        Object.assign(new Error("Unauthorized"), { name: "AbsApiError", status: 401 }),
      ),
    ).toBeNull();
    expect(
      resolveHlsFallbackReason(
        Object.assign(new Error("Forbidden"), { name: "AbsApiError", status: 403 }),
      ),
    ).toBeNull();
    expect(
      resolveHlsFallbackReason(
        Object.assign(new Error("Audio missing"), { name: "ImportedAudioUnavailableError" }),
      ),
    ).toBeNull();
    expect(
      resolveHlsFallbackReason(
        new Error("Listening Position protection requires a new native build. Rebuild the app before playing."),
      ),
    ).toBeNull();
    expect(
      resolveHlsFallbackReason(
        new Error("Unable to save listening position. Playback paused to preserve your place."),
      ),
    ).toBeNull();
    expect(resolveHlsFallbackReason(new Error("Audio load was superseded"))).toBeNull();
    expect(resolveHlsFallbackReason(new Error("Play confirmation cancelled by pause"))).toBeNull();
  });
});
