import { AbsApiError } from "@/api/abs-client";
import { createEmptyUserServerState, meApi, type UserServerState } from "@/api/me-api";
import { authStore } from "@/auth/auth-store";
import { hasUnsyncedListening, resolveNativeResumePosition } from "@/player/listening-position-policy";
import { recordEpisodeProgressSyncIntent, getEpisodeProgressSyncIntent } from "@/podcast/episode-progress-intent-store";
import { syncPendingEpisodeProgressIntents } from "@/podcast/episode-progress-sync-service";
import { queryClient } from "@/query/query-client";
import { queryKeys } from "@/query/query-keys";
import { fetchReconciledUserServerState } from "@/query/user-server-state-reconcile";
import { recordResumeSnapshotForOwner } from "@/carplay/carplay-resume-snapshot-store";
import { deviceBooksStore } from "@/store/device-books-store";
import { nativeListeningPosition } from "./native-listening-position";

let mockRecord: any;
jest.mock("@/store/mmkv-storage", () => ({
  mmkvStorage: { getItem: jest.fn(() => null), setItem: jest.fn(), removeItem: jest.fn() },
}));
jest.mock("@/carplay/carplay-resume-snapshot-store", () => ({ recordResumeSnapshotForOwner: jest.fn() }));
jest.mock("@/data/sqlite/touched-episodes", () => ({
  deleteEpisodePendingProgressIntent: jest.fn(async () => undefined),
  upsertEpisodePendingProgressIntent: jest.fn(async () => undefined),
  upsertTouchedEpisodeProgress: jest.fn(async () => undefined),
}));
jest.mock("@/data/sqlite/server-progress-projection", () => ({
  upsertShadowServerProgressProjection: jest.fn(async () => undefined),
}));
jest.mock("./native-listening-position", () => ({
  nativeListeningPosition: { capability: jest.fn(), get: jest.fn(), acknowledge: jest.fn() },
}));

const native = nativeListeningPosition as jest.Mocked<typeof nativeListeningPosition>;
const ownerId = "listener-a";
const unsyncedRecord = (positionMs: number, overrides = {}) => ({
  positionMs, durationMs: 9_000_000, positionRevision: 1, sequence: 1902, syncedThroughSequence: 1881, isFinished: false, ...overrides,
});
/** What the native ledger does: only the submitted save is covered. */
const applyAcknowledgement = async (_scope: unknown, sequence: number) => {
  mockRecord = { ...mockRecord, syncedThroughSequence: sequence };
  return mockRecord;
};

const cases = [
  {
    name: "books",
    scope: { ownerId, libraryItemId: "book-a", episodeId: null },
    update: () => jest.spyOn(meApi, "updateProgress"),
    queue: (currentTime: number, isFinished = false) =>
      deviceBooksStore.getState().actions.queueProgressSync(
        "book-a", { currentTime, duration: 9000, isFinished }, { userKey: ownerId, trigger: "pause" }),
    flush: () => deviceBooksStore.getState().actions.syncPendingProgress({ userKey: ownerId }),
    pending: () => deviceBooksStore.getState().pendingProgressByUser[ownerId]?.["book-a"] ?? null,
  },
  {
    name: "podcast episodes",
    scope: { ownerId, libraryItemId: "podcast-a", episodeId: "episode-a" },
    update: () => jest.spyOn(meApi, "updateEpisodeProgress"),
    queue: (currentTimeSeconds: number, isFinished = false) =>
      recordEpisodeProgressSyncIntent({ libraryItemId: "podcast-a", episodeId: "episode-a", userKey: ownerId,
        currentTimeSeconds, durationSeconds: 9000, isFinished, trigger: "pause" }),
    flush: () => syncPendingEpisodeProgressIntents({ userKey: ownerId }),
    pending: () => getEpisodeProgressSyncIntent("podcast-a", "episode-a", ownerId),
  },
];

describe.each(cases)("sending queued listening on reconnect: $name", ({ scope, update, queue, flush, pending }) => {
  beforeEach(() => {
    jest.restoreAllMocks();
    jest.clearAllMocks();
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
    authStore.setState({ status: "authenticated", isOnline: true, activeLibraryUserKey: ownerId,
      storedUserId: ownerId, serverUrl: "https://abs-a.test" });
    deviceBooksStore.setState({ pendingProgressByUser: {} });
    mockRecord = unsyncedRecord(1_431_218);
    native.capability.mockReturnValue("native");
    native.get.mockImplementation(async () => mockRecord);
    native.acknowledge.mockImplementation(applyAcknowledgement as any);
  });

  it("marks the device position synced, so newer server progress can win later", async () => {
    const send = update().mockResolvedValue(undefined as never);
    queue(1431.218);
    expect(hasUnsyncedListening(mockRecord)).toBe(true);
    await flush();
    expect(send).toHaveBeenCalledTimes(1);
    expect(native.get).toHaveBeenCalledWith(scope);
    expect(native.acknowledge).toHaveBeenCalledWith(scope, 1902, "synced");
    expect(hasUnsyncedListening(mockRecord)).toBe(false);
    expect(pending()).toBeNull();
  });

  it("keeps listening or a seek made during the request unsynced", async () => {
    update().mockImplementation((async () => {
      mockRecord = unsyncedRecord(600_000, { positionRevision: 2, sequence: 1910 });
    }) as never);
    queue(1431.218);
    await flush();
    expect(native.acknowledge).not.toHaveBeenCalled();
    expect(hasUnsyncedListening(mockRecord)).toBe(true);
  });

  it.each([
    ["the device has listened further", () => unsyncedRecord(1_440_000), false],
    ["the device finished it since", () => unsyncedRecord(1_431_218, { isFinished: true }), false],
    ["the device has no saved position", () => null, false],
  ])("does not mark anything synced when %s", async (_name, record, isFinished) => {
    const send = update().mockResolvedValue(undefined as never);
    mockRecord = record();
    queue(1431.218, isFinished);
    await flush();
    expect(send).toHaveBeenCalledTimes(1);
    expect(native.acknowledge).not.toHaveBeenCalled();
  });

  it("keeps the position unsynced and queued when the server did not accept it", async () => {
    update().mockRejectedValue(new Error("offline"));
    queue(1431.218);
    await flush();
    expect(native.acknowledge).not.toHaveBeenCalled();
    expect(pending()).not.toBeNull();
  });

  it("does not mark anything synced after a server switch during the request", async () => {
    update().mockImplementation((async () => {
      authStore.setState({ serverUrl: "https://abs-b.test" });
    }) as never);
    queue(1431.218);
    await flush();
    expect(native.acknowledge).not.toHaveBeenCalled();
  });

  it("still sends once, and clears the queue, when the ledger fails", async () => {
    const send = update().mockResolvedValue(undefined as never);
    native.get.mockRejectedValueOnce(new Error("SQLite busy"));
    queue(1431.218);
    await flush();
    expect(pending()).toBeNull();
    expect(native.acknowledge).not.toHaveBeenCalled();
    native.acknowledge.mockRejectedValueOnce(new Error("SQLite busy"));
    queue(1431.218);
    await flush();
    expect(pending()).toBeNull();
    expect(send).toHaveBeenCalledTimes(2);
  });
});

describe("a book seek back sent on reconnect", () => {
  const key = queryKeys.userServerState(ownerId);
  const cached = () => queryClient.getQueryData<UserServerState>(key)!.progressByLibraryItemId["book-a"];
  const serverState = (currentTime: number, lastUpdate: number): UserServerState => ({
    ...createEmptyUserServerState(ownerId),
    progressByLibraryItemId: { "book-a": { progressId: "p", libraryItemId: "book-a", duration: 9000,
      progressPercent: currentTime / 9000, currentTime, isFinished: false, hideFromContinueListening: false,
      startedAt: 1, finishedAt: null, lastUpdate } },
  });
  const seekBack = () => {
    mockRecord = unsyncedRecord(1_300_000);
    cases[0].queue(1300);
  };

  beforeEach(() => {
    jest.restoreAllMocks();
    jest.clearAllMocks();
    authStore.setState({ status: "authenticated", isOnline: true, activeLibraryUserKey: ownerId,
      storedUserId: ownerId, serverUrl: "https://abs-a.test" });
    deviceBooksStore.setState({ pendingProgressByUser: {} });
    queryClient.setQueryData(key, serverState(1541, 1_000));
    native.capability.mockReturnValue("native");
    native.get.mockImplementation(async () => mockRecord);
    native.acknowledge.mockImplementation(applyAcknowledgement as any);
  });
  afterEach(() => queryClient.clear());

  it("replaces the old cached position before the device position counts as synced", async () => {
    jest.spyOn(meApi, "updateProgress").mockResolvedValue(undefined as never);
    let cachedAtAcknowledgement: number | null = null;
    native.acknowledge.mockImplementation((async (scope: unknown, sequence: number) => {
      cachedAtAcknowledgement = cached().currentTime;
      return applyAcknowledgement(scope, sequence);
    }) as any);
    seekBack();
    await cases[0].flush();
    expect(cachedAtAcknowledgement).toBe(1300);
    // CarPlay's own copy must follow too, for the account the position belongs to.
    expect(recordResumeSnapshotForOwner).toHaveBeenCalledWith(
      expect.objectContaining({ libraryItemId: "book-a", currentTimeSeconds: 1300 }), ownerId);
    expect(hasUnsyncedListening(mockRecord)).toBe(false);
    expect(resolveNativeResumePosition({ fallbackPositionMs: cached().currentTime * 1000, nativeResume: mockRecord }))
      .toBe(1_300_000);
  });

  it("stays unsynced, so the device still wins, when the cache cannot be updated", async () => {
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
    jest.spyOn(meApi, "updateProgress").mockResolvedValue(undefined as never);
    jest.spyOn(queryClient, "setQueryData").mockImplementationOnce(() => { throw new Error("cache"); });
    seekBack();
    await cases[0].flush();
    expect(native.acknowledge).not.toHaveBeenCalled();
    expect(hasUnsyncedListening(mockRecord)).toBe(true);
  });

  it("is not undone by a server refresh that started before the send", async () => {
    jest.spyOn(meApi, "updateProgress").mockResolvedValue(undefined as never);
    let respond!: (state: UserServerState) => void;
    jest.spyOn(meApi, "getUserServerState").mockReturnValue(new Promise((resolve) => { respond = resolve; }));
    const refresh = fetchReconciledUserServerState(queryClient, ownerId);
    seekBack();
    await cases[0].flush();
    respond(serverState(1541, 2_000));
    expect((await refresh).progressByLibraryItemId["book-a"].currentTime).toBe(1300);
  });
});

describe("sending an old queued position with no cached server progress", () => {
  const queuedAt = 1_000_000;
  const queueInterval = () =>
    deviceBooksStore.setState({
      pendingProgressByUser: {
        [ownerId]: {
          "book-a": { libraryItemId: "book-a", currentTime: 100, duration: 9000, isFinished: false,
            updatedAt: queuedAt, trigger: "sync:interval" } as never,
        },
      },
    });
  const flush = () => deviceBooksStore.getState().actions.syncPendingProgress({ userKey: ownerId });
  const pending = () => deviceBooksStore.getState().pendingProgressByUser[ownerId]?.["book-a"] ?? null;
  let send: jest.SpyInstance;

  beforeEach(() => {
    jest.restoreAllMocks();
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
    queryClient.clear();
    authStore.setState({ status: "authenticated", isOnline: true, activeLibraryUserKey: ownerId,
      storedUserId: ownerId, serverUrl: "https://abs-a.test" });
    native.capability.mockReturnValue("unavailable" as never);
    send = jest.spyOn(meApi, "updateProgress").mockResolvedValue(undefined as never);
    queueInterval();
  });

  it("drops it when the server has newer listening further ahead", async () => {
    jest.spyOn(meApi, "getProgress").mockResolvedValue({ currentTime: 500, lastUpdate: queuedAt + 1 } as never);
    await flush();
    expect(send).not.toHaveBeenCalled();
    expect(pending()).toBeNull();
  });

  it("sends a seek back that is newer than the server's position", async () => {
    jest.spyOn(meApi, "getProgress").mockResolvedValue({ currentTime: 500, lastUpdate: queuedAt - 1 } as never);
    await flush();
    expect(send).toHaveBeenCalledWith("book-a", { currentTime: 100, isFinished: false });
    expect(pending()).toBeNull();
  });

  it("sends it when the server has no progress for the book", async () => {
    jest.spyOn(meApi, "getProgress").mockRejectedValue(new AbsApiError("Not found", 404));
    await flush();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("keeps it for later when the server cannot be asked", async () => {
    jest.spyOn(meApi, "getProgress").mockRejectedValue(new Error("Network request failed"));
    await flush();
    expect(send).not.toHaveBeenCalled();
    expect(pending()).not.toBeNull();
  });
});
