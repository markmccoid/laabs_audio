import { PLAY_INFO_REQUEST_TIMEOUT_MS, PLAY_INFO_RETRY_DELAY_MS } from "../player/playback-start-attempt";
import { AbsApiError, AbsAuthRequiredError, AbsOfflineError, AbsServerUnavailableError, absClient } from "./abs-client";
import { buildPlaybackDeviceInfo, directPlayMimeTypes, playbackApi } from "./playback-api";

jest.mock("react-native-mmkv", () => {
  const store = new Map<string, string>();
  return {
    createMMKV: () => ({
      getString: (key: string) => store.get(key),
      set: (key: string, value: string) => store.set(key, value),
      remove: (key: string) => store.delete(key),
    }),
  };
});

jest.mock("expo-constants", () => ({
  __esModule: true,
  default: { expoConfig: { version: "2.3.4" } },
}));

jest.mock("expo-device", () => ({
  manufacturer: "Apple",
  modelName: "iPhone 18 Pro",
  deviceName: "Test iPhone",
}));

jest.mock("./abs-client", () => {
  const actual = jest.requireActual("./abs-client");
  return {
    ...actual,
    absClient: {
      ...actual.absClient,
      post: jest.fn(),
    },
  };
});

describe("directPlayMimeTypes", () => {
  it("keeps the formats every platform direct-plays", () => {
    for (const os of ["ios", "android", "web"]) {
      expect(directPlayMimeTypes(os)).toEqual(
        expect.arrayContaining(["audio/flac", "audio/mpeg", "audio/mp4"]),
      );
    }
  });

  it("adds Ogg/WebM only where ExoPlayer plays them", () => {
    expect(directPlayMimeTypes("android")).toEqual(expect.arrayContaining(["audio/ogg", "audio/webm"]));
    expect(directPlayMimeTypes("ios")).not.toContain("audio/ogg");
  });

  it("never offers raw ADTS AAC, which neither player seeks reliably", () => {
    expect(directPlayMimeTypes("ios")).not.toContain("audio/aac");
    expect(directPlayMimeTypes("android")).not.toContain("audio/aac");
  });
});

describe("parallel sessions", () => {
  it("uses a separate, stable device so the server keeps the current session open", async () => {
    const post = jest.mocked(absClient.post);
    post.mockReset();
    post.mockResolvedValue({ id: "session" } as never);
    await playbackApi.getPlayInfo("book");
    await playbackApi.getPlayInfo("book", { forceTranscode: true, parallelSession: true });
    await playbackApi.getPlayInfo("book", { forceTranscode: true, parallelSession: true });
    const [current, warm, warmAgain] = post.mock.calls.map(
      ([, body]) => (body as { deviceInfo: { deviceId: string } }).deviceInfo.deviceId,
    );
    expect(warm).not.toBe(current);
    expect(warmAgain).toBe(warm);
  });
});

describe("playbackApi play-info timeout and retry", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("passes the 25s play-info request timeout and retries once on transient server unavailability", async () => {
    const session = { id: "session-1", playMethod: 0 };
    jest
      .mocked(absClient.post)
      .mockRejectedValueOnce(new AbsServerUnavailableError("timeout"))
      .mockResolvedValueOnce(session as any);
    const onRetry = jest.fn();

    const promise = playbackApi.getPlayInfo("book-1", { onRetry });
    await Promise.resolve();
    await jest.advanceTimersByTimeAsync(PLAY_INFO_RETRY_DELAY_MS);
    const result = await promise;

    expect(result).toBe(session);
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(absClient.post).toHaveBeenCalledTimes(2);
    expect(absClient.post).toHaveBeenCalledWith(
      "/api/items/book-1/play",
      expect.any(Object),
      expect.objectContaining({ timeoutMs: PLAY_INFO_REQUEST_TIMEOUT_MS }),
    );
  });

  it("stops after 1 retry when transient failures persist", async () => {
    jest
      .mocked(absClient.post)
      .mockRejectedValue(new AbsServerUnavailableError("unreachable"));

    const promise = playbackApi.getEpisodePlayInfo("pod-1", "ep-2");
    const expectation = expect(promise).rejects.toBeInstanceOf(AbsServerUnavailableError);
    await Promise.resolve();
    await jest.advanceTimersByTimeAsync(PLAY_INFO_RETRY_DELAY_MS);
    await expectation;
    expect(absClient.post).toHaveBeenCalledTimes(2);
  });

  it("does not retry on offline, auth, 404, or aborted errors", async () => {
    for (const error of [
      new AbsOfflineError(),
      new AbsAuthRequiredError(),
      new AbsApiError("Not Found", 404),
    ]) {
      jest.mocked(absClient.post).mockReset().mockRejectedValueOnce(error);
      await expect(playbackApi.getPlayInfo("book-1")).rejects.toBe(error);
      expect(absClient.post).toHaveBeenCalledTimes(1);
    }

    const controller = new AbortController();
    controller.abort();
    jest
      .mocked(absClient.post)
      .mockReset()
      .mockRejectedValueOnce(new AbsServerUnavailableError());
    await expect(
      playbackApi.getPlayInfo("book-1", { signal: controller.signal }),
    ).rejects.toBeInstanceOf(AbsServerUnavailableError);
    expect(absClient.post).toHaveBeenCalledTimes(1);
  });

  it("sends Audiobookshelf deviceInfo, mediaPlayer, and optional forceTranscode/forceDirectPlay flags", async () => {
    const session = { id: "session-hls", playMethod: 2 };
    jest.mocked(absClient.post).mockResolvedValueOnce(session as any);

    const firstDeviceInfo = buildPlaybackDeviceInfo();
    const secondDeviceInfo = buildPlaybackDeviceInfo();
    expect(firstDeviceInfo.deviceId).toBe(secondDeviceInfo.deviceId);
    expect(firstDeviceInfo).toMatchObject({
      clientName: "LAABS Audio",
      clientVersion: "2.3.4",
      manufacturer: "Apple",
      model: "iPhone 18 Pro",
    });

    await playbackApi.getPlayInfo("book-1", { forceTranscode: true });
    expect(absClient.post).toHaveBeenCalledWith(
      "/api/items/book-1/play",
      expect.objectContaining({
        mediaPlayer: expect.any(String),
        forceDirectPlay: false,
        forceTranscode: true,
        deviceInfo: expect.objectContaining({
          deviceId: firstDeviceInfo.deviceId,
          clientName: "LAABS Audio",
          clientVersion: "2.3.4",
          manufacturer: "Apple",
          model: "iPhone 18 Pro",
        }),
      }),
      expect.objectContaining({ timeoutMs: PLAY_INFO_REQUEST_TIMEOUT_MS }),
    );
  });
});
