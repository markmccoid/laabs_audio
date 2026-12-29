import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { useCoverImageSource } from "./cover-image";

const mockStore = <T extends object>(state: T) => {
  const listeners = new Set<(state: T, previous: T) => void>();
  return {
    getState: () => state,
    subscribe: (listener: (state: T, previous: T) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    set: (updates: Partial<T>) => {
      const previous = { ...state };
      Object.assign(state, updates);
      listeners.forEach((listener) => listener(state, previous));
    },
    listeners,
  };
};
const mockPlayback = mockStore({ playbackState: "loading", isPreparingPlayback: false });
const mockAuth = mockStore({
  isOnline: true as boolean | null,
  accessToken: null,
  serverUrl: "https://abs.example.test",
});

jest.mock("@/components/downloads/cover-download-badge", () => ({
  CoverBadgeFrame: jest.fn(),
  CoverDownloadBadge: jest.fn(),
}));

jest.mock("@/player/playback-store", () => ({
  get playbackStore() {
    return mockPlayback;
  },
}));
jest.mock("../../auth/auth-store", () => ({
  get authStore() {
    return mockAuth;
  },
  useAuthStore: (selector: (state: object) => unknown) => selector(mockAuth.getState()),
}));
jest.mock("../../store/settings-store", () => ({
  useSettingsStore: (selector: (state: object) => unknown) =>
    selector({ useTokenWithCoverImages: false }),
}));
jest.mock("../../theme/use-app-theme", () => ({ useThemeColors: jest.fn() }));

const COVER = "https://abs.example.test/api/items/book/cover?format=webp";

describe("cover retry after a failed download", () => {
  let renderer: ReactTestRenderer | undefined;
  let latest: ReturnType<typeof useCoverImageSource>;
  function Probe({ libraryItemId }: { libraryItemId: string }) {
    latest = useCoverImageSource({ libraryItemId });
    return null;
  }
  const render = (libraryItemId = "book") =>
    act(() => {
      renderer = create(React.createElement(Probe, { libraryItemId }));
    });
  const isRemote = () => (latest.source as { uri?: string })?.uri === COVER;
  const fail = () => act(() => latest.onError({ error: "timed out" }));
  const wait = (ms: number) =>
    act(() => {
      jest.advanceTimersByTime(ms);
    });

  beforeEach(() => {
    jest.useFakeTimers();
    mockPlayback.set({ playbackState: "loading", isPreparingPlayback: false });
    mockAuth.set({ isOnline: true });
  });
  afterEach(() => {
    act(() => renderer?.unmount());
    renderer = undefined;
    expect(mockPlayback.listeners.size).toBe(0);
    expect(mockAuth.listeners.size).toBe(0);
    jest.useRealTimers();
  });

  it("shows the default cover, then tries the real one again", () => {
    render();
    expect(isRemote()).toBe(true);
    fail();
    expect(isRemote()).toBe(false);
    wait(5_000);
    expect(isRemote()).toBe(true);
  });

  it("does nothing while the cover loads normally", () => {
    render();
    expect(mockPlayback.listeners.size).toBe(0);
    wait(120_000);
    expect(isRemote()).toBe(true);
  });

  it("stops after a few timed tries, then tries again when audio starts", () => {
    render();
    fail();
    for (const delay of [5_000, 20_000, 60_000]) {
      wait(delay);
      expect(isRemote()).toBe(true);
      fail();
    }
    wait(600_000);
    expect(isRemote()).toBe(false);
    act(() => mockPlayback.set({ playbackState: "playing" }));
    wait(2_000);
    expect(isRemote()).toBe(true);
  });

  it("leaves the connection to the audio while a book is starting", () => {
    mockPlayback.set({ isPreparingPlayback: true });
    render();
    fail();
    wait(30_000);
    expect(isRemote()).toBe(false);
    act(() => mockPlayback.set({ playbackState: "playing", isPreparingPlayback: false }));
    wait(2_000);
    expect(isRemote()).toBe(true);
  });

  it("waits for the network to return", () => {
    mockAuth.set({ isOnline: false });
    render();
    fail();
    wait(120_000);
    expect(isRemote()).toBe(false);
    act(() => mockAuth.set({ isOnline: true }));
    wait(1_000);
    expect(isRemote()).toBe(true);
  });
});
