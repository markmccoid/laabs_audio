import { createEmptyUserServerState, meApi } from "@/api/me-api";
import { authStore } from "@/auth/auth-store";
import { hasUnsyncedListening } from "@/player/listening-position-policy";
import { playbackStore } from "@/player/playback-store";
import {
  getEpisodeProgressSyncIntent,
  recordEpisodeProgressSyncIntent,
} from "@/podcast/episode-progress-intent-store";
import { episodeProgressStore } from "@/podcast/episode-progress-store";
import { syncPendingEpisodeProgressIntents } from "@/podcast/episode-progress-sync-service";
import { queryClient } from "@/query/query-client";
import { queryKeys } from "@/query/query-keys";
import { deviceBooksStore } from "@/store/device-books-store";
import { nativeListeningPosition } from "./native-listening-position";
import { queueUnsyncedListening } from "./queue-unsynced-listening";

let mockRecord: any;
jest.mock("@/store/mmkv-storage", () => ({
  mmkvStorage: { getItem: jest.fn(() => null), setItem: jest.fn(), removeItem: jest.fn() },
}));
jest.mock("@/data/sqlite/touched-episodes", () => ({
  deleteEpisodePendingProgressIntent: jest.fn(async () => undefined),
  upsertEpisodePendingProgressIntent: jest.fn(async () => undefined),
  upsertTouchedEpisodeProgress: jest.fn(async () => undefined),
}));
jest.mock("@/data/sqlite/server-progress-projection", () => ({
  upsertShadowServerProgressProjection: jest.fn(async () => undefined),
}));
jest.mock("@/data/sqlite/overlay-writes", () => ({
  ...jest.requireActual("@/data/sqlite/overlay-writes"),
  deleteShadowPendingProgressIntent: jest.fn(async () => undefined),
  upsertShadowPendingProgressIntent: jest.fn(async () => undefined),
}));
jest.mock("./native-listening-position", () => ({
  nativeListeningPosition: { capability: jest.fn(), get: jest.fn(), acknowledge: jest.fn() },
}));

const native = nativeListeningPosition as jest.Mocked<typeof nativeListeningPosition>;
const ownerId = "listener-a";
const unsynced = (positionMs: number, overrides = {}) => ({
  positionMs, durationMs: 9_000_000, positionRevision: 1, sequence: 1902, syncedThroughSequence: 1881,
  evidenceSequence: 1902, isFinished: false, ...overrides,
});

const cases = [
  {
    name: "books",
    item: { libraryItemId: "book-a", episodeId: null as string | null },
    update: () => jest.spyOn(meApi, "updateProgress"),
    sent: (send: jest.SpyInstance) => send.mock.calls.map((call) => Math.floor(call[1].currentTime)),
    queue: (currentTime: number) => {
      deviceBooksStore.getState().actions.queueProgressSync(
        "book-a", { currentTime, duration: 9000, isFinished: false }, { userKey: ownerId, trigger: "interval" });
    },
    flush: () => deviceBooksStore.getState().actions.syncPendingProgress({ userKey: ownerId }),
    pending: () => deviceBooksStore.getState().pendingProgressByUser[ownerId]?.["book-a"] ?? null,
  },
  {
    name: "podcast episodes",
    item: { libraryItemId: "podcast-a", episodeId: "episode-a" as string | null },
    update: () => jest.spyOn(meApi, "updateEpisodeProgress"),
    sent: (send: jest.SpyInstance) => send.mock.calls.map((call) => Math.floor(call[2].currentTime)),
    queue: (currentTimeSeconds: number) => {
      recordEpisodeProgressSyncIntent({ libraryItemId: "podcast-a", episodeId: "episode-a", userKey: ownerId,
        currentTimeSeconds, durationSeconds: 9000, isFinished: false, trigger: "interval" });
    },
    flush: () => syncPendingEpisodeProgressIntents({ userKey: ownerId }),
    pending: () => getEpisodeProgressSyncIntent("podcast-a", "episode-a", ownerId),
  },
];

beforeEach(() => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
  jest.spyOn(console, "warn").mockImplementation(() => undefined);
  authStore.setState({ status: "authenticated", isOnline: true, activeLibraryUserKey: ownerId,
    storedUserId: ownerId, serverUrl: "https://abs-a.test" });
  deviceBooksStore.setState({ pendingProgressByUser: {} });
  episodeProgressStore.setState({ pendingByUser: {} });
  native.capability.mockReturnValue("native");
  native.get.mockImplementation(async () => mockRecord);
  native.acknowledge.mockImplementation((async (_scope: unknown, sequence: number) => {
    mockRecord = { ...mockRecord, syncedThroughSequence: sequence };
    return mockRecord;
  }) as any);
});
afterEach(() => queryClient.clear());

describe.each(cases)("queueing a saved position the server never received: $name", (
  { item, update, sent, queue, flush, pending },
) => {
  beforeEach(() => {
    mockRecord = unsynced(1_233_400);
    playbackStore.setState({ ...item, ownerId, playbackState: "idle", queue: [] });
  });

  it("sends and settles the last stretch after the app was killed while playing offline", async () => {
    const send = update().mockResolvedValue(undefined as never);
    queue(1200);
    await queueUnsyncedListening(ownerId);
    await flush();
    expect(native.get).toHaveBeenCalledWith({ ownerId, ...item });
    expect(sent(send)).toEqual([1233]);
    expect(hasUnsyncedListening(mockRecord)).toBe(false);
    expect(pending()).toBeNull();
  });

  it("sends a seek back made while paused offline, with nothing queued or an older entry", async () => {
    const send = update().mockResolvedValue(undefined as never);
    mockRecord = unsynced(900_000, { positionRevision: 4 });
    await queueUnsyncedListening(ownerId);
    await flush();
    mockRecord = unsynced(600_000, { positionRevision: 5 });
    queue(900);
    await queueUnsyncedListening(ownerId);
    await flush();
    expect(sent(send)).toEqual([900, 600]);
    expect(hasUnsyncedListening(mockRecord)).toBe(false);
  });

  it("keeps an entry that already has this position", async () => {
    queue(1233.4);
    const before = pending();
    await queueUnsyncedListening(ownerId);
    expect(pending()).toBe(before);
  });

  it.each([
    ["it is already synced", () => { mockRecord = unsynced(1_233_400, { syncedThroughSequence: 1902 }); }],
    ["an older build saved it", () => { mockRecord = unsynced(1_233_400, { evidenceSequence: undefined }); }],
    ["nothing is saved", () => { mockRecord = null; }],
    ["it is playing", () => { playbackStore.setState({ playbackState: "playing" }); }],
    ["it belongs to another listener", () => { playbackStore.setState({ ownerId: "listener-b" }); }],
    ["native storage fails", () => { native.get.mockRejectedValue(new Error("SQLite busy")); }],
    ["there is no native storage", () => { native.capability.mockReturnValue("web"); }],
  ])("queues nothing when %s", async (_name, arrange) => {
    arrange();
    await expect(queueUnsyncedListening(ownerId)).resolves.toBeUndefined();
    expect(pending()).toBeNull();
  });
});

it("sends a book moved back to the start while offline, despite an older entry and cached progress", async () => {
  const send = jest.spyOn(meApi, "updateProgress").mockResolvedValue(undefined as never);
  queryClient.setQueryData(queryKeys.userServerState(ownerId), {
    ...createEmptyUserServerState(ownerId),
    progressByLibraryItemId: { "book-a": { progressId: "p", libraryItemId: "book-a", duration: 9000,
      progressPercent: 0.13, currentTime: 1200, isFinished: false, hideFromContinueListening: false,
      startedAt: 1, finishedAt: null, lastUpdate: 1 } },
  });
  playbackStore.setState({ libraryItemId: "book-a", episodeId: null, ownerId, playbackState: "paused" });
  mockRecord = unsynced(0, { positionRevision: 4 });
  cases[0].queue(1200);
  await queueUnsyncedListening(ownerId);
  await cases[0].flush();
  expect(cases[0].sent(send)).toEqual([0]);
  expect(hasUnsyncedListening(mockRecord)).toBe(false);
});

it.each([null, "imp_book"])("does not read the ledger when the last item is %s", async (libraryItemId) => {
  playbackStore.setState({ libraryItemId, episodeId: null, ownerId, playbackState: "idle" });
  await queueUnsyncedListening(ownerId);
  expect(native.get).not.toHaveBeenCalled();
});
