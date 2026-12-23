import {
  DIRECT_PLAY_HLS_FALLBACK_TIMEOUT_MS,
  PlaybackCancelledError,
  PlaybackStorageFailureError,
} from "./playback-start-attempt";
import {
  buildPlayableHlsKey,
  createStreamHlsPolicy,
  DIRECT_PLAY_INCOMPATIBLE_TTL_MS,
  HLS_FAILURE_TTL_MS,
  inspectMp4Boxes,
  isMp4Source,
  LARGE_MOOV_DIRECT_PLAY_TIMEOUT_MS,
  parseContentRangeHeader,
  parseMp4BoxHeader,
  probeMp4MoovLayout,
  resolveHlsFallbackReason,
  SLOW_NETWORK_LATCH_TTL_MS,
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

describe("streamHlsPolicy regressions", () => {
  const serverUrl = "https://abs.test";
  const probe = (
    policy: ReturnType<typeof createStreamHlsPolicy>,
    libraryItemId: string,
    moovSizeBytes: number,
  ) =>
    policy.probeAndRecordMoovLayout({
      serverUrl,
      libraryItemId,
      source: { uri: `https://abs.test/${libraryItemId}.m4b`, mimeType: "audio/mp4", timingKey: libraryItemId },
      fetchImpl: jest.fn(async () => ({
        status: 206,
        headers: { get: () => "bytes 0-4095/600000000" },
        arrayBuffer: async () => concat(padTo(box("ftyp", 32), 32), box("moov", moovSizeBytes)).buffer,
      })) as unknown as typeof fetch,
    });

  it("remembers nothing about a file after an interrupted DirectPlay", () => {
    const policy = createStreamHlsPolicy({ storage: makeMemoryStorage() });
    policy.recordDirectPlayFallback({
      serverUrl, libraryItemId: "book", fileKey: "a", reason: "direct_play_interrupted", elapsedMs: 5_000,
    });
    expect(policy.getStoredRecord(serverUrl, "book")).toBeNull();
    expect(policy.decideInitialPlayStrategy({ serverUrl, libraryItemId: "book" })).toMatchObject({ preferHls: false });
  });

  it("clears an incompatible verdict when an HLS session shows the file was replaced", () => {
    const policy = createStreamHlsPolicy({ storage: makeMemoryStorage() });
    policy.recordDirectPlayFallback({ serverUrl, libraryItemId: "book", fileKey: "part2", reason: "direct_play_error" });
    policy.reconcileCurrentFiles(serverUrl, "book", null, []);
    policy.reconcileCurrentFiles(serverUrl, "book", null, ["part1", "part2"]);
    expect(policy.decideInitialPlayStrategy({ serverUrl, libraryItemId: "book" })).toMatchObject({ preferHls: true });
    policy.reconcileCurrentFiles(serverUrl, "book", null, ["part1", "part2-new"]);
    expect(policy.decideInitialPlayStrategy({ serverUrl, libraryItemId: "book" })).toMatchObject({ preferHls: false });
  });

  it("does not infer a slow network from a small header's startup time", async () => {
    const policy = createStreamHlsPolicy({ storage: makeMemoryStorage() });
    await probe(policy, "small", 300 * 1024);
    await probe(policy, "large", 2.5 * 1024 * 1024);
    policy.recordDirectPlaySuccess({ serverUrl, libraryItemId: "small", nativeReadyMs: 1_000 });
    policy.recordDirectPlaySuccess({
      serverUrl, libraryItemId: "small", bytesTransferred: 300 * 1024, loadElapsedMs: 1_000,
    });
    expect(policy.getEstimatedBytesPerSec(serverUrl)).toBeNull();
    expect(policy.decideInitialPlayStrategy({ serverUrl, libraryItemId: "large" })).toMatchObject({ preferHls: false });
  });

  it("learns a slow network from a small header that was clearly slow to download", async () => {
    const policy = createStreamHlsPolicy({ storage: makeMemoryStorage() });
    await probe(policy, "small", 500 * 1024);
    await probe(policy, "large", 2.5 * 1024 * 1024);
    // 500 KB at 2 Mbps takes about 2 seconds, plus setup.
    policy.recordDirectPlaySuccess({ serverUrl, libraryItemId: "small", nativeReadyMs: 2_500 });
    expect(policy.decideInitialPlayStrategy({ serverUrl, libraryItemId: "large" })).toMatchObject({
      preferHls: true, reason: "predicted_slow_moov",
    });
  });

  it("sends other large books straight to HLS after a large header times out", async () => {
    let clock = 1_000;
    const policy = createStreamHlsPolicy({ storage: makeMemoryStorage(), now: () => clock });
    const decide = (libraryItemId: string) => policy.decideInitialPlayStrategy({ serverUrl, libraryItemId });
    // Sizes and timing from a real 2 Mbps start: The Institute, then Invasion.
    await probe(policy, "institute", 12_184_240);
    await probe(policy, "invasion", 5_818_249);
    await probe(policy, "small", 300 * 1024);
    policy.notifyNetworkStateChanged({ type: "wifi", isConnected: true });
    policy.recordThroughputSample(serverUrl, 15_000_000, 1_000);
    const timeOut = (elapsedMs: number) => policy.recordDirectPlayFallback({
      serverUrl, libraryItemId: "institute", reason: "slow_direct_play", elapsedMs,
    });

    timeOut(900);
    expect(decide("invasion")).toMatchObject({ preferHls: false });
    timeOut(6_012);
    expect(policy.getEstimatedBytesPerSec(serverUrl)).toBeNull();
    expect(decide("invasion")).toMatchObject({ preferHls: true, reason: "slow_on_current_network" });
    expect(decide("small")).toMatchObject({ preferHls: false });
    expect(policy.shouldSwitchToHlsForProbedLayout(serverUrl, {
      moovOffset: 0, moovSizeBytes: 5_818_249, moovAtTail: false,
    })).toMatchObject({ switchNow: true });

    clock += SLOW_NETWORK_LATCH_TTL_MS;
    expect(decide("invasion")).toMatchObject({ preferHls: false });
    timeOut(6_012);
    policy.recordThroughputSample(serverUrl, 15_000_000, 1_000);
    expect(decide("invasion")).toMatchObject({ preferHls: false });
    timeOut(6_012);
    policy.notifyNetworkStateChanged({ type: "cellular", isConnected: true });
    expect(decide("invasion")).toMatchObject({ preferHls: false });
  });

  it("ignores a tiny header however long it took", async () => {
    const policy = createStreamHlsPolicy({ storage: makeMemoryStorage() });
    await probe(policy, "tiny", 100 * 1024);
    policy.recordDirectPlaySuccess({ serverUrl, libraryItemId: "tiny", nativeReadyMs: 4_000 });
    expect(policy.getEstimatedBytesPerSec(serverUrl)).toBeNull();
  });

  it("carries header sizes over from v1 without its incompatible verdicts or replacing newer records", () => {
    const storage = makeMemoryStorage();
    const record = (moovSizeBytes: number | null, incompatibleAtMs: number | null = null) => ({
      fileKey: "file", moovSizeBytes, moovAtTail: false, incompatibleAtMs, updatedAtMs: 1,
    });
    const key = (id: string) => buildPlayableHlsKey(serverUrl, id);
    storage.set("stream-hls-policy:v1", JSON.stringify({
      [key("known")]: record(12_000_000, Date.now()),
      [key("unknown")]: record(null, Date.now()),
      [key("newer")]: record(3_000_000),
    }));
    storage.set("stream-hls-policy:v2", JSON.stringify({ [key("newer")]: record(4_000_000) }));

    createStreamHlsPolicy({ storage }).getStoredRecord(serverUrl, "known");
    // A second launch reads the migrated copy, not v1.
    expect(storage.get("stream-hls-policy:v1")).toBe("{}");
    const policy = createStreamHlsPolicy({ storage });
    expect(policy.decideInitialPlayStrategy({ serverUrl, libraryItemId: "known" })).toEqual({
      preferHls: false, moovSizeBytes: 12_000_000, directPlayTimeoutMs: LARGE_MOOV_DIRECT_PLAY_TIMEOUT_MS,
    });
    expect(policy.getStoredRecord(serverUrl, "unknown")).toBeNull();
    expect(policy.getStoredRecord(serverUrl, "newer")?.moovSizeBytes).toBe(4_000_000);
  });

  it("still finds the header size when the probe takes 3 seconds on a slow link", async () => {
    jest.useFakeTimers();
    try {
      const policy = createStreamHlsPolicy({ storage: makeMemoryStorage() });
      const probing = policy.probeAndRecordMoovLayout({
        serverUrl, libraryItemId: "slow-probe",
        source: { uri: "https://abs.test/slow.m4b", mimeType: "audio/mp4" },
        fetchImpl: ((_url: string, init: RequestInit) => new Promise((resolve, reject) => {
          init.signal?.addEventListener("abort", () => reject(new Error("aborted")));
          setTimeout(() => resolve({
            status: 206,
            headers: { get: () => "bytes 0-4095/600000000" },
            arrayBuffer: async () => concat(padTo(box("ftyp", 32), 32), box("moov", 12_000_000)).buffer,
          }), 3_000);
        })) as unknown as typeof fetch,
      });
      await jest.advanceTimersByTimeAsync(3_000);
      expect((await probing)?.moovSizeBytes).toBe(12_000_000);
    } finally {
      jest.useRealTimers();
    }
  });

  it("still learns a slow network from a large header", async () => {
    const policy = createStreamHlsPolicy({ storage: makeMemoryStorage() });
    await probe(policy, "medium", 1.5 * 1024 * 1024);
    await probe(policy, "large", 8 * 1024 * 1024);
    policy.recordDirectPlaySuccess({ serverUrl, libraryItemId: "medium", nativeReadyMs: 5_500 });
    expect(policy.decideInitialPlayStrategy({ serverUrl, libraryItemId: "large" })).toMatchObject({
      preferHls: true, reason: "predicted_slow_moov",
    });
  });

  it("tries DirectPlay first for a while after HLS fails, until the network changes", () => {
    let clock = 1_000;
    const policy = createStreamHlsPolicy({ storage: makeMemoryStorage(), now: () => clock });
    const decide = () => policy.decideInitialPlayStrategy({ serverUrl, libraryItemId: "book" }).preferHls;
    policy.notifyNetworkStateChanged({ type: "wifi", isConnected: true });
    policy.recordDirectPlayFallback({ serverUrl, libraryItemId: "book", fileKey: "a", reason: "direct_play_error" });
    policy.recordHlsFailure(serverUrl, "book", null);
    expect(decide()).toBe(false);
    clock += HLS_FAILURE_TTL_MS;
    expect(decide()).toBe(true);
    policy.recordHlsFailure(serverUrl, "book", null);
    policy.notifyNetworkStateChanged({ type: "cellular", isConnected: true });
    expect(decide()).toBe(true);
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
    ).toBe("direct_play_interrupted");
  });

  it.each([
    ["NSURLErrorDomain -1005", "The network connection was lost."],
    ["NSURLErrorDomain -1009", "The Internet connection appears to be offline."],
    ["NSURLErrorDomain -1004", "Could not connect to the server."],
    ["AVFoundationErrorDomain -11800", "The operation could not be completed"],
  ])("does not blame the file for %s", (code, description) => {
    expect(
      resolveHlsFallbackReason(new Error(`Player item failed (${code}): ${description}`)),
    ).toBe("direct_play_interrupted");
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
