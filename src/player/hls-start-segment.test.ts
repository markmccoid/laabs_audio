import {
  buildHlsSegmentUrl,
  resolveMissingStartSegment,
  waitForHlsStartSegment,
} from "./hls-start-segment";

const URL = "https://abs.test/hls/session/output-3.ts";
const responses = (...statuses: number[]) => {
  let index = 0;
  return jest.fn(async () => ({ status: statuses[Math.min(index++, statuses.length - 1)] })) as any;
};

describe("resolveMissingStartSegment", () => {
  it.each([
    ["the failed Invasion start: app at 21 s, server at 54 s", 21_016, 54, 3],
    ["positions that agree", 192_000, 192, null],
    ["an Auto Rewind inside the server's 30 s lead", 170_000, 192, null],
    ["the last segment before the transcode", 23_999, 54, 3],
    ["the first transcoded segment", 24_000, 54, null],
    ["the app ahead of the server", 500_000, 54, null],
    ["a server start inside its own lead", 0, 30, null],
    ["an unknown server position", 21_016, undefined, null],
  ])("handles %s", (_name, positionMs, serverSeconds, expected) => {
    expect(resolveMissingStartSegment(positionMs, serverSeconds)).toBe(expected);
  });
});

describe("buildHlsSegmentUrl", () => {
  it("points beside the playlist without repeating the token", () => {
    expect(buildHlsSegmentUrl("https://abs.test/sub/hls/id/output.m3u8?token=secret", 3))
      .toBe("https://abs.test/sub/hls/id/output-3.ts");
  });

  it("ignores anything that is not an Audiobookshelf playlist", () => {
    expect(buildHlsSegmentUrl("https://abs.test/other.m3u8", 3)).toBeNull();
    expect(buildHlsSegmentUrl(undefined, 3)).toBeNull();
  });
});

describe("waitForHlsStartSegment", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it("polls with HEAD until the segment exists", async () => {
    const fetchImpl = responses(404, 404, 200);
    const waiting = waitForHlsStartSegment({ url: URL, fetchImpl });
    await jest.advanceTimersByTimeAsync(500);
    await expect(waiting).resolves.toEqual({ outcome: "ready", waitedMs: 500, requests: 3 });
    expect(fetchImpl).toHaveBeenCalledWith(URL, expect.objectContaining({ method: "HEAD" }));
  });

  it("gives up at the time limit", async () => {
    const waiting = waitForHlsStartSegment({ url: URL, fetchImpl: responses(404), timeoutMs: 1_000 });
    await jest.advanceTimersByTimeAsync(1_000);
    await expect(waiting).resolves.toMatchObject({ outcome: "timeout" });
  });

  it("cuts off a request that never answers", async () => {
    const fetchImpl = jest.fn((_url: string, init: any) => new Promise((_resolve, reject) => {
      init.signal.addEventListener("abort", () => reject(new Error("aborted")));
    })) as any;
    const waiting = waitForHlsStartSegment({ url: URL, fetchImpl, timeoutMs: 1_000 });
    await jest.advanceTimersByTimeAsync(1_000);
    await expect(waiting).resolves.toMatchObject({ outcome: "unavailable", requests: 1 });
  });

  it.each([401, 405, 500])("does not poll after status %s", async (status) => {
    const fetchImpl = responses(status);
    await expect(waitForHlsStartSegment({ url: URL, fetchImpl })).resolves.toMatchObject({ outcome: "unavailable" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("stops polling when the start is cancelled", async () => {
    const controller = new AbortController();
    const fetchImpl = responses(404);
    const waiting = waitForHlsStartSegment({ url: URL, fetchImpl, signal: controller.signal });
    await jest.advanceTimersByTimeAsync(100);
    controller.abort();
    await expect(waiting).resolves.toMatchObject({ outcome: "aborted" });
    await jest.advanceTimersByTimeAsync(5_000);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
