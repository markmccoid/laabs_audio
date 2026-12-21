import {
  classifyMp3Bytes,
  id3TagSize,
  isMp3Source,
  resetPreciseTimingProbeForTests,
  resolvePreciseTiming,
} from "./mp3-timing-probe";
import type { PlaybackSource } from "./types";

jest.mock("react-native-mmkv", () => ({
  createMMKV: () => {
    throw new Error("tests must inject a store");
  },
}));

// MPEG-1 Layer III, 44.1 kHz, stereo. Bitrate index 5 = 64 kbps (208-byte frames), 9 = 128 kbps (417).
const frame = (bitrateIndex: number, fill = 0) => {
  const size = Math.floor((144 * [0, 32, 40, 48, 56, 64, 80, 96, 112, 128][bitrateIndex] * 1000) / 44100);
  const bytes = new Uint8Array(size).fill(fill);
  bytes.set([0xff, 0xfb, bitrateIndex << 4, 0x00]);
  return bytes;
};

const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
};

const id3 = (bodySize: number) => {
  const tag = new Uint8Array(10 + bodySize);
  tag.set([0x49, 0x44, 0x33, 3, 0, 0,
    (bodySize >> 21) & 0x7f, (bodySize >> 14) & 0x7f, (bodySize >> 7) & 0x7f, bodySize & 0x7f]);
  return tag;
};

const frames = (count: number, pick: (i: number) => number) =>
  concat(...Array.from({ length: count }, (_, i) => frame(pick(i))));

const taggedFrame = (tag: "Xing" | "Info") => {
  const f = frame(5);
  f.set([...tag].map((c) => c.charCodeAt(0)), 4 + 32);
  return f;
};

describe("classifyMp3Bytes", () => {
  it("calls a constant-bitrate stream CBR", () => {
    expect(classifyMp3Bytes(frames(50, () => 5))).toMatchObject({ kind: "cbr" });
  });

  it("calls a stream whose frame bitrates differ VBR", () => {
    expect(classifyMp3Bytes(frames(50, (i) => (i % 7 === 3 ? 9 : 5)))).toMatchObject({ kind: "vbr" });
  });

  it("trusts an Info tag as CBR and a Xing tag as VBR", () => {
    expect(classifyMp3Bytes(concat(taggedFrame("Info"), frames(5, () => 5)))).toMatchObject({ kind: "cbr", reason: "Info tag" });
    expect(classifyMp3Bytes(concat(taggedFrame("Xing"), frames(5, () => 5)))).toMatchObject({ kind: "vbr", reason: "Xing tag" });
  });

  it("skips an ID3 tag before the first frame", () => {
    const bytes = concat(id3(5000), frames(40, () => 5));
    expect(id3TagSize(bytes)).toBe(5010);
    expect(classifyMp3Bytes(bytes)).toMatchObject({ kind: "cbr" });
  });

  it("asks for more bytes when the ID3 tag is bigger than the first range", () => {
    const head = id3(300_000).subarray(0, 128 * 1024);
    expect(classifyMp3Bytes(head)).toEqual({ kind: "need-more", offset: 300_010 });
  });

  it("is unsure with too few frames, and when there is no audio", () => {
    expect(classifyMp3Bytes(frames(5, () => 5))).toMatchObject({ kind: "unknown" });
    expect(classifyMp3Bytes(new Uint8Array(4096))).toMatchObject({ kind: "unknown" });
  });

  it("ignores a cut-off last frame", () => {
    const bytes = frames(30, () => 5);
    expect(classifyMp3Bytes(bytes.subarray(0, bytes.length - 100))).toMatchObject({ kind: "cbr", frames: 29 });
  });
});

describe("isMp3Source", () => {
  it("uses codec first, then mime type, then the file extension", () => {
    expect(isMp3Source({ codec: "mp3" })).toBe(true);
    expect(isMp3Source({ codec: "aac", mimeType: "audio/mpeg" })).toBe(false);
    expect(isMp3Source({ mimeType: "audio/mpeg" })).toBe(true);
    expect(isMp3Source({ uri: "https://x/a.MP3?token=t" })).toBe(true);
    expect(isMp3Source({ uri: "https://x/a.m4b" })).toBe(false);
  });
});

describe("resolvePreciseTiming", () => {
  const source = (over: Partial<PlaybackSource> = {}): PlaybackSource => ({
    uri: "https://abs.test/api/items/1/file/2?token=t",
    headers: { Authorization: "Bearer t" },
    codec: "mp3",
    timingKey: "item-1|book.mp3|170|1",
    ...over,
  });
  const memoryStore = () => {
    const map = new Map<string, string>();
    return { map, get: (k: string) => map.get(k), set: (k: string, v: string) => void map.set(k, v) };
  };
  const rangeResponse = (bytes: Uint8Array, status = 206) =>
    ({ status, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) }) as unknown as Response;

  beforeEach(() => resetPreciseTimingProbeForTests());

  it("skips the probe where the native player ignores precise timing", async () => {
    const fetchImpl = jest.fn();
    await expect(
      resolvePreciseTiming(
        { uri: "https://abs.test/book.mp3", codec: "mp3", timingKey: "ino-1" },
        { isIOS: false, fetchImpl: fetchImpl as unknown as typeof fetch },
      ),
    ).resolves.toMatchObject({ precise: false });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("skips the probe for non-MP3, HLS and local sources", async () => {
    const fetchImpl = jest.fn();
    const store = memoryStore();
    await expect(resolvePreciseTiming(source({ codec: "aac" }), { fetchImpl, store })).resolves.toMatchObject({ precise: false });
    await expect(resolvePreciseTiming(source({ mimeType: "application/vnd.apple.mpegurl" }), { fetchImpl, store })).resolves.toMatchObject({ precise: false });
    await expect(resolvePreciseTiming(source({ isLocal: true }), { fetchImpl, store })).resolves.toMatchObject({ precise: true });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("turns precise timing off for a CBR MP3, with one range request, and caches it", async () => {
    const store = memoryStore();
    const fetchImpl = jest.fn(async () => rangeResponse(concat(id3(2000), frames(100, () => 5))));
    await expect(resolvePreciseTiming(source(), { fetchImpl, store })).resolves.toEqual({
      precise: false, reason: "cbr: constant bitrate across frames", cached: false,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl.mock.calls[0][1]).toMatchObject({
      headers: { Authorization: "Bearer t", Range: "bytes=0-131071" },
    });
    await expect(resolvePreciseTiming(source(), { fetchImpl, store })).resolves.toMatchObject({ precise: false, cached: true });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("keeps precise timing for a VBR MP3", async () => {
    const store = memoryStore();
    const fetchImpl = jest.fn(async () => rangeResponse(frames(60, (i) => (i % 2 ? 9 : 5))));
    await expect(resolvePreciseTiming(source(), { fetchImpl, store })).resolves.toMatchObject({ precise: true });
    expect([...store.map.values()]).toEqual(["precise"]);
  });

  it("reads past a large ID3 tag with a second range request", async () => {
    const fetchImpl = jest.fn()
      .mockResolvedValueOnce(rangeResponse(id3(300_000).subarray(0, 128 * 1024)))
      .mockResolvedValueOnce(rangeResponse(frames(60, () => 5)));
    await expect(resolvePreciseTiming(source(), { fetchImpl, store: memoryStore() })).resolves.toMatchObject({ precise: false });
    expect(fetchImpl.mock.calls[1][1].headers.Range).toBe("bytes=300010-365545");
  });

  it("fails open to fast start, uncached, when the server ignores Range or the probe fails", async () => {
    const store = memoryStore();
    await expect(resolvePreciseTiming(source(), { fetchImpl: jest.fn(async () => rangeResponse(new Uint8Array(0), 200)), store }))
      .resolves.toMatchObject({ precise: false });
    await expect(resolvePreciseTiming(source(), { fetchImpl: jest.fn(async () => { throw new Error("offline"); }), store }))
      .resolves.toMatchObject({ precise: false, reason: "probe failed: offline" });
    expect(store.map.size).toBe(0);
  });

  it("gives up after the timeout and fails open to fast start without caching", async () => {
    jest.useFakeTimers();
    try {
      const store = memoryStore();
      const fetchImpl = jest.fn((_url: string, init: RequestInit) => new Promise<Response>((_, reject) => {
        init.signal!.addEventListener("abort", () => reject(new Error("aborted")));
      }));
      const verdict = resolvePreciseTiming(source(), { fetchImpl: fetchImpl as unknown as typeof fetch, store, timeoutMs: 100 });
      jest.advanceTimersByTime(150);
      await expect(verdict).resolves.toMatchObject({ precise: false, cached: false });
      expect(store.map.size).toBe(0);
    } finally {
      jest.useRealTimers();
    }
  });

  it("shares one probe between concurrent loads of the same file", async () => {
    const fetchImpl = jest.fn(async () => rangeResponse(frames(60, () => 5)));
    const store = memoryStore();
    await Promise.all([resolvePreciseTiming(source(), { fetchImpl, store }), resolvePreciseTiming(source(), { fetchImpl, store })]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
