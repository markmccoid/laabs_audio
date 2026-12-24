import type { DatabaseSync } from "node:sqlite";
import { listeningSessionsApi, type ServerListeningSession } from "@/api/listening-sessions-api";
import { listeningSessionsRepository } from "@/data/sqlite/listening-sessions-repository";
import {
  SESSIONS_PAGE_SIZE,
  syncAllListeningSessions,
  syncItemListeningSessions,
} from "./listening-session-sync";

// The real schema and SQL run on Node's SQLite, as in the transcript watermark suite.
jest.mock("expo-sqlite", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { DatabaseSync: NodeDatabaseSync } = require("node:sqlite");
  const toParams = (params: unknown[] | undefined) => (params ?? []) as never[];
  return {
    openDatabaseAsync: async () => {
      const db = new NodeDatabaseSync(":memory:") as DatabaseSync;
      return {
        execAsync: async (sql: string) => db.exec(sql),
        runAsync: async (sql: string, params?: unknown[]) => db.prepare(sql).run(...toParams(params)),
        getAllAsync: async (sql: string, params?: unknown[]) => db.prepare(sql).all(...toParams(params)),
        getFirstAsync: async (sql: string, params?: unknown[]) =>
          db.prepare(sql).get(...toParams(params)) ?? null,
        withTransactionAsync: async (task: () => Promise<void>) => {
          db.exec("BEGIN");
          try {
            await task();
            db.exec("COMMIT");
          } catch (error) {
            db.exec("ROLLBACK");
            throw error;
          }
        },
      };
    },
  };
});
let mockUserKey = "";
jest.mock("@/auth/auth-store", () => ({
  authStore: { getState: () => ({ activeLibraryUserKey: mockUserKey }) },
}));
jest.mock("@/api/listening-sessions-api", () => ({
  listeningSessionsApi: { getAll: jest.fn(), getForItem: jest.fn() },
}));
jest.mock("@/player/playback-preparation-yield", () => ({
  waitUntilPlaybackNotPreparing: async () => undefined,
}));

const START = Date.UTC(2026, 10, 1);
const DAY = 86_400_000;
const session = (index: number, overrides: Partial<ServerListeningSession> = {}): ServerListeningSession => ({
  id: `s${index}`,
  libraryItemId: "book-1",
  mediaType: "book",
  displayTitle: "Book",
  displayAuthor: "Author",
  timeListening: 600,
  startTime: 0,
  currentTime: 600,
  startedAt: START + index * DAY,
  updatedAt: START + index * DAY + 600_000,
  ...overrides,
});

let server: ServerListeningSession[] = [];
const page = (sessions: ServerListeningSession[], index: number, size: number) => {
  const sorted = [...sessions].sort((a, b) => b.updatedAt - a.updatedAt);
  return {
    total: sorted.length,
    numPages: Math.ceil(sorted.length / size),
    page: index,
    itemsPerPage: size,
    sessions: sorted.slice(index * size, (index + 1) * size),
  };
};
const getAll = jest.mocked(listeningSessionsApi.getAll);
const getForItem = jest.mocked(listeningSessionsApi.getForItem);
let userCount = 0;

beforeEach(() => {
  jest.clearAllMocks();
  mockUserKey = `user-${(userCount += 1)}`;
  server = [];
  getAll.mockImplementation(async (index, size) => page(server, index, size));
  getForItem.mockImplementation(async (id, index, size) =>
    page(server.filter((entry) => (entry.libraryItemId ?? id) === id), index, size),
  );
});

const stored = () => listeningSessionsRepository.listBookSessions(mockUserKey);

describe("listening session sync", () => {
  it("imports everything once, then reads only recent pages", async () => {
    server = Array.from({ length: SESSIONS_PAGE_SIZE * 2 + 5 }, (_, index) => session(index));
    await syncAllListeningSessions(mockUserKey);
    expect(getAll).toHaveBeenCalledTimes(3);
    const rows = await stored();
    expect(rows).toHaveLength(server.length);
    expect(rows[0]).toMatchObject({ id: "s0", currentTimeSeconds: 600, timeListeningSeconds: 600 });

    server.push(session(300));
    getAll.mockClear();
    await syncAllListeningSessions(mockUserKey);
    expect(getAll).toHaveBeenCalledTimes(1);
    expect(await stored()).toHaveLength(server.length);
  });

  it("removes deleted sessions and finds ones uploaded late by another device", async () => {
    server = Array.from({ length: SESSIONS_PAGE_SIZE + 50 }, (_, index) => session(index));
    await syncAllListeningSessions(mockUserKey);
    server = server.filter((entry) => entry.id !== "s3");
    await syncAllListeningSessions(mockUserKey);
    expect((await stored()).some((row) => row.id === "s3")).toBe(false);
    server.push(session(5, { id: "late" }));
    await syncAllListeningSessions(mockUserKey);
    expect((await stored()).some((row) => row.id === "late")).toBe(true);
  });

  it("keeps newer local listening until the server catches up, and survives pruning", async () => {
    const local = {
      id: "s1", origin: "local" as const, libraryId: null, libraryItemId: "book-1", episodeId: null,
      mediaType: "book" as const, title: "Book", author: "Author", authors: [], narrators: [],
      genres: [], durationSeconds: 3600, startTimeSeconds: 0, currentTimeSeconds: 900,
      timeListeningSeconds: 900, startedAt: START + DAY, updatedAt: START + DAY + 900_000,
      playMethod: 3, deviceName: "iPhone",
    };
    await listeningSessionsRepository.upsert(mockUserKey, [local, { ...local, id: "only-local" }]);
    server = [session(1)];
    await syncAllListeningSessions(mockUserKey);
    expect((await stored()).map((row) => [row.id, row.timeListeningSeconds])).toEqual([
      ["s1", 900],
      ["only-local", 900],
    ]);
    server = [session(1, { timeListening: 900, updatedAt: local.updatedAt })];
    await syncAllListeningSessions(mockUserKey);
    expect(await listeningSessionsRepository.countServerRows(mockUserKey)).toBe(1);
  });

  it("stores podcasts without listing them as book listening", async () => {
    server = [session(1), session(2, { mediaType: "podcast", episodeId: "episode-1" })];
    await syncAllListeningSessions(mockUserKey);
    expect((await stored()).map((row) => row.id)).toEqual(["s1"]);
  });

  it("syncs one book, including old sessions that lost their item id", async () => {
    server = [session(1), session(2, { libraryItemId: null }), session(3, { libraryItemId: "book-2" })];
    await syncItemListeningSessions(mockUserKey, "book-1");
    const rows = await listeningSessionsRepository.listBookSessions(mockUserKey, "book-1");
    expect(rows.map((row) => row.id)).toEqual(["s1", "s2"]);
  });

  it("does not file a response under a listener who has since changed", async () => {
    const requestedBy = mockUserKey;
    getAll.mockImplementation(async (index, size) => {
      mockUserKey = "someone-else";
      return page([session(1)], index, size);
    });
    await expect(syncAllListeningSessions(requestedBy)).rejects.toThrow();
    expect(await listeningSessionsRepository.listBookSessions(requestedBy)).toEqual([]);
    expect(await listeningSessionsRepository.listBookSessions("someone-else")).toEqual([]);
  });
});
