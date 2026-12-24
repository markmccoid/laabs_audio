import { listeningSessionsApi } from "@/api/listening-sessions-api";
import { listeningSessionsRepository } from "@/data/sqlite/listening-sessions-repository";
import { localListeningRecorder } from "./local-listening-recorder";
import { uploadLocalListening } from "./local-listening-upload";

let mockAuth: Record<string, unknown>;
let mockPendingProgress: unknown = null;
const mockValues = new Map<string, string>();
jest.mock("@/store/mmkv-storage", () => ({
  mmkvStorage: {
    getItem: (key: string) => mockValues.get(key) ?? null,
    setItem: (key: string, value: string) => mockValues.set(key, value),
    removeItem: (key: string) => mockValues.delete(key),
  },
}));
jest.mock("@/auth/auth-store", () => ({ authStore: { getState: () => mockAuth } }));
jest.mock("@/api/abs-client", () => ({ AbsApiError: class AbsApiError extends Error {} }));
jest.mock("@/api/playback-api", () => ({ buildPlaybackDeviceInfo: () => ({ model: "iPhone" }) }));
jest.mock("@/api/listening-sessions-api", () => ({
  listeningSessionsApi: { uploadLocal: jest.fn() },
}));
jest.mock("@/data/sqlite/listening-sessions-repository", () => ({
  listeningSessionsRepository: { upsert: jest.fn(async () => undefined) },
}));
jest.mock("@/player/playback-preparation-yield", () => ({
  waitUntilPlaybackNotPreparing: async () => undefined,
}));
jest.mock("@/podcast/episode-progress-intent-store", () => ({
  getEpisodeProgressSyncIntent: () => null,
}));
jest.mock("@/progress/progress-sync-intent-store", () => ({
  getPendingProgressSyncIntent: () => mockPendingProgress,
}));

const upload = jest.mocked(listeningSessionsApi.uploadLocal);
const pending = () => localListeningRecorder.listPending("user-1");
const listen = (libraryItemId: string) =>
  localListeningRecorder.recordAdvance({
    ownerId: "user-1",
    libraryItemId,
    episodeId: null,
    title: "Book",
    author: "Author",
    durationMs: 3_600_000,
    fromPositionMs: 0,
    toPositionMs: 4000,
    rate: 1,
  });

beforeEach(() => {
  jest.clearAllMocks();
  mockPendingProgress = null;
  mockAuth = { status: "authenticated", isOnline: true, activeLibraryUserKey: "user-1" };
  for (const session of pending()) localListeningRecorder.settle(session.id, session.updatedAt);
  upload.mockImplementation(async (sessions) => ({
    results: sessions.map((session) => ({ id: session.id, success: true })),
  }));
});

describe("uploadLocalListening", () => {
  it("saves sessions for stats, uploads them, and does not send them twice", async () => {
    listen("book-ok");
    await uploadLocalListening();
    expect(listeningSessionsRepository.upsert).toHaveBeenCalled();
    expect(upload.mock.calls[0][0][0]).toMatchObject({
      libraryItemId: "book-ok",
      timeListening: 4,
      currentTime: 4,
      playMethod: 3,
    });
    await uploadLocalListening();
    expect(upload).toHaveBeenCalledTimes(1);
  });

  it("keeps sessions queued when the request fails", async () => {
    listen("book-fail");
    upload.mockRejectedValueOnce(new Error("offline"));
    await uploadLocalListening();
    expect(pending()).toHaveLength(1);
    await uploadLocalListening();
    expect(pending()).toHaveLength(0);
  });

  it("drops a session whose book is gone but retries other refusals", async () => {
    listen("book-gone");
    listen("book-error");
    upload.mockImplementationOnce(async (sessions) => ({
      results: sessions.map((session) => ({
        id: session.id,
        success: false,
        error: session.libraryItemId === "book-gone" ? "Media item not found" : "Database locked",
      })),
    }));
    await uploadLocalListening();
    expect(pending().map((session) => session.libraryItemId)).toEqual(["book-error"]);
  });

  it("waits while the book's position is still unsent", async () => {
    listen("book-waiting");
    mockPendingProgress = { currentTime: 10 };
    await uploadLocalListening();
    expect(upload).not.toHaveBeenCalled();
    expect(pending()).toHaveLength(1);
  });

  it("never sends one listener's sessions as another", async () => {
    listen("book-1");
    mockAuth = { ...mockAuth, activeLibraryUserKey: "user-2" };
    await uploadLocalListening();
    expect(upload).not.toHaveBeenCalled();
  });
});
