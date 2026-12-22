import { waitUntilPlaybackNotPreparing } from "./playback-preparation-yield";
import { playbackStore } from "./playback-store";

jest.mock("react-native-mmkv", () => ({
  createMMKV: () => ({
    getString: jest.fn(),
    set: jest.fn(),
    remove: jest.fn(),
  }),
}));

describe("waitUntilPlaybackNotPreparing", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    playbackStore.getState().actions.reset();
  });

  afterEach(() => {
    playbackStore.getState().actions.reset();
    jest.useRealTimers();
  });

  it("resolves immediately when playback is not preparing", async () => {
    playbackStore.getState().actions.setIsPreparingPlayback(false);
    let resolved = false;
    await waitUntilPlaybackNotPreparing().then(() => {
      resolved = true;
    });
    expect(resolved).toBe(true);
  });

  it("waits until isPreparingPlayback flips to false", async () => {
    playbackStore.getState().actions.setIsPreparingPlayback(true);
    let resolved = false;
    const waitPromise = waitUntilPlaybackNotPreparing().then(() => {
      resolved = true;
    });

    await Promise.resolve();
    expect(resolved).toBe(false);

    playbackStore.getState().actions.setIsPreparingPlayback(false);
    await waitPromise;
    expect(resolved).toBe(true);
  });

  it("resolves promptly on abort or maxWaitMs cap", async () => {
    playbackStore.getState().actions.setIsPreparingPlayback(true);
    const controller = new AbortController();
    let abortedResolved = false;
    const abortWait = waitUntilPlaybackNotPreparing({ signal: controller.signal }).then(() => {
      abortedResolved = true;
    });
    controller.abort();
    await abortWait;
    expect(abortedResolved).toBe(true);

    let cappedResolved = false;
    const cappedWait = waitUntilPlaybackNotPreparing({ maxWaitMs: 5_000 }).then(() => {
      cappedResolved = true;
    });
    await jest.advanceTimersByTimeAsync(4_999);
    expect(cappedResolved).toBe(false);
    await jest.advanceTimersByTimeAsync(1);
    await cappedWait;
    expect(cappedResolved).toBe(true);
  });
});
