import NetInfo from "@react-native-community/netinfo";
import { AppState } from "react-native";
import { uploadLocalListening } from "../../listening-stats/local-listening-upload";
import { playerService } from "../../player/player-service";
import { queueUnsyncedListening } from "../../progress/queue-unsynced-listening";
import { deviceBooksStore } from "../../store/device-books-store";
import { authStore } from "../auth-store";
import { startSessionRuntime } from "../session-runtime";

const mockRecovery = { checkNow: jest.fn(), stop: jest.fn() };

jest.mock("@react-native-community/netinfo", () => ({
  __esModule: true,
  default: { addEventListener: jest.fn() },
}));
jest.mock("../server-recovery", () => ({ startServerRecovery: () => mockRecovery }));
jest.mock("@/store/mmkv-storage", () => ({
  mmkvStorage: { getItem: jest.fn(() => null), setItem: jest.fn(), removeItem: jest.fn() },
}));
jest.mock("../../player/player-service", () => ({
  playerService: { reconcileNativePlayback: jest.fn(async () => undefined) },
}));
jest.mock("../../player/stream-hls-policy", () => ({
  streamHlsPolicy: { notifyNetworkStateChanged: jest.fn() },
}));
jest.mock("../../bookmark-sidecar/sidecar-sync", () => ({
  flushBookmarkSidecars: jest.fn(async () => undefined),
  startBookmarkSidecarSync: jest.fn(() => jest.fn()),
}));
jest.mock("../../bookmark-sidecar/journal-sync", () => ({
  flushJournalSidecars: jest.fn(async () => undefined),
}));
jest.mock("../../listening-stats/local-listening-upload", () => ({
  uploadLocalListening: jest.fn(async () => undefined),
}));
jest.mock("../../podcast/episode-progress-sync-service", () => ({
  syncPendingEpisodeProgressIntents: jest.fn(async () => undefined),
}));
jest.mock("../../podcast/podcast-playlist-sync", () => ({
  replayPendingPodcastPlaylistOperations: jest.fn(async () => undefined),
}));
jest.mock("../../progress/queue-unsynced-listening", () => ({
  queueUnsyncedListening: jest.fn(async () => undefined),
}));

const flush = async () => {
  for (let i = 0; i < 40; i += 1) await Promise.resolve();
};

describe("session runtime", () => {
  let reportNetwork: (isConnected: boolean | null) => void;
  let changeAppState: (next: string) => void;
  let refreshSession: jest.Mock;
  let syncPendingProgress: jest.Mock;
  let stop: () => void;
  const realAuthActions = authStore.getState().actions;
  const realBookActions = deviceBooksStore.getState().actions;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, "log").mockImplementation(() => undefined);
    // What the car does: timers are accepted and never fire.
    jest.spyOn(global, "setTimeout").mockImplementation((() => 0) as unknown as typeof setTimeout);
    jest.mocked(NetInfo.addEventListener).mockImplementation((listener: any) => {
      reportNetwork = (isConnected) => listener({ type: "cellular", isConnected, details: null });
      return jest.fn();
    });
    jest.spyOn(AppState, "addEventListener").mockImplementation(((_: string, listener: any) => {
      changeAppState = listener;
      return { remove: jest.fn() };
    }) as any);
    refreshSession = jest.fn(async () => "token");
    syncPendingProgress = jest.fn(async () => undefined);
    authStore.setState({
      status: "authenticated",
      isOnline: null,
      serverConnectionStatus: "unknown",
      refreshToken: "refresh",
      activeLibraryUserKey: "listener",
      storedUserId: "listener",
      actions: {
        ...realAuthActions,
        refreshSession: refreshSession as never,
        hydrateFromStorage: jest.fn(async () => undefined),
      },
    });
    deviceBooksStore.setState({
      actions: {
        ...realBookActions,
        syncPendingProgress: syncPendingProgress as never,
        syncPendingBookmarks: jest.fn(async () => undefined),
        syncPendingBookmarkDeletes: jest.fn(async () => undefined),
        syncPendingPlaylistOps: jest.fn(async () => undefined),
      },
    });
    stop = startSessionRuntime();
  });
  afterEach(() => {
    stop();
    authStore.setState({ actions: realAuthActions });
    deviceBooksStore.setState({ actions: realBookActions });
    jest.restoreAllMocks();
  });

  it("starts once, however many surfaces ask for it", () => {
    expect(startSessionRuntime()).toBe(stop);
    expect(NetInfo.addEventListener).toHaveBeenCalledTimes(1);
  });

  it("sends nothing until the network is known, then signs in and sends what was saved", async () => {
    await flush();
    expect(refreshSession).not.toHaveBeenCalled();
    expect(syncPendingProgress).not.toHaveBeenCalled();

    reportNetwork(true);
    await flush();
    expect(authStore.getState().isOnline).toBe(true);
    expect(refreshSession).toHaveBeenCalled();
    expect(queueUnsyncedListening).toHaveBeenCalledWith("listener");
    expect(syncPendingProgress).toHaveBeenCalledTimes(1);
    expect(uploadLocalListening).toHaveBeenCalledTimes(1);
  });

  it("notices the network dropping and sends again when it returns", async () => {
    reportNetwork(true);
    await flush();
    reportNetwork(false);
    await flush();
    expect(authStore.getState().isOnline).toBe(false);
    expect(syncPendingProgress).toHaveBeenCalledTimes(1);

    reportNetwork(true);
    await flush();
    expect(syncPendingProgress).toHaveBeenCalledTimes(2);
    expect(mockRecovery.checkNow).toHaveBeenCalledTimes(3);
  });

  it("sends again once an unreachable server answers", async () => {
    reportNetwork(true);
    await flush();
    authStore.getState().actions.setServerConnectionStatus("unreachable");
    await flush();
    expect(syncPendingProgress).toHaveBeenCalledTimes(1);
    authStore.getState().actions.setServerConnectionStatus("reachable");
    await flush();
    expect(syncPendingProgress).toHaveBeenCalledTimes(2);
  });

  it("does not resend for changes that do not matter, such as a repeated network report", async () => {
    reportNetwork(true);
    await flush();
    reportNetwork(true);
    authStore.getState().actions.setServerConnectionStatus("reachable");
    await flush();
    expect(syncPendingProgress).toHaveBeenCalledTimes(1);
  });

  it("waits for the stored sign-in before sending", async () => {
    stop();
    authStore.setState({ status: "hydrating", isOnline: null, refreshToken: null });
    stop = startSessionRuntime();
    reportNetwork(true);
    await flush();
    expect(syncPendingProgress).not.toHaveBeenCalled();
    authStore.setState({ status: "authenticated", refreshToken: "refresh" });
    await flush();
    expect(refreshSession).toHaveBeenCalled();
    expect(syncPendingProgress).toHaveBeenCalledTimes(1);
  });

  it("checks playback against native when the app comes to the front", () => {
    changeAppState("active");
    expect(playerService.reconcileNativePlayback).toHaveBeenCalledTimes(1);
  });

  it("does nothing after it is stopped", async () => {
    stop();
    authStore.setState({ isOnline: true });
    await flush();
    expect(syncPendingProgress).not.toHaveBeenCalled();
  });
});
