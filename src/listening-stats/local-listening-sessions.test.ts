import { LocalListeningSessionRecorder, type LocalListeningAdvance } from "./local-listening-sessions";

const createStorage = () => {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  };
};

const setup = (at = new Date(2026, 11, 22, 12, 0, 0)) => {
  let now = at.getTime();
  const storage = createStorage();
  const recorder = new LocalListeningSessionRecorder(storage, () => now);
  let positionMs = 100_000;
  return {
    recorder,
    storage,
    reopen: () => new LocalListeningSessionRecorder(storage, () => now),
    wait: (ms: number) => {
      now += ms;
    },
    /** Play for `seconds` real seconds, one status tick per second. */
    listen: (seconds: number, overrides: Partial<LocalListeningAdvance> = {}) => {
      const rate = overrides.rate ?? 1;
      for (let tick = 0; tick < seconds; tick += 1) {
        now += 1000;
        recorder.recordAdvance({
          ownerId: "user-1",
          libraryItemId: "book-1",
          episodeId: null,
          title: "Book",
          author: "Author",
          durationMs: 3_600_000,
          fromPositionMs: positionMs,
          toPositionMs: positionMs + 1000 * rate,
          rate,
          ...overrides,
        });
        positionMs += 1000 * rate;
      }
    },
  };
};

describe("LocalListeningSessionRecorder", () => {
  it("records real time, not book time, for downloaded audio", () => {
    const { recorder, listen } = setup();
    listen(60, { rate: 2 });
    const [session] = recorder.listPending("user-1");
    expect(session.listenedMs).toBe(60_000);
    expect(session.startTimeSeconds).toBe(100);
    expect(session.currentTimeSeconds).toBe(220);
    expect(session.updatedAt - session.startedAt).toBe(60_000);
    expect(session.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it("ignores seeks and backward moves", () => {
    const { recorder, listen } = setup();
    listen(1, { fromPositionMs: 0, toPositionMs: 60_000 });
    listen(1, { fromPositionMs: 60_000, toPositionMs: 30_000 });
    expect(recorder.listPending("user-1")).toEqual([]);
  });

  it("continues after a short pause and starts a new session after a long one", () => {
    const { recorder, listen, wait } = setup();
    listen(30);
    wait(9 * 60_000);
    listen(30);
    expect(recorder.listPending("user-1")).toHaveLength(1);
    wait(11 * 60_000);
    listen(30);
    expect(recorder.listPending("user-1").map((session) => session.listenedMs)).toEqual([
      60_000, 30_000,
    ]);
  });

  it("splits a session at local midnight", () => {
    const { recorder, listen } = setup(new Date(2026, 11, 22, 23, 59, 30));
    listen(60);
    const sessions = recorder.listPending("user-1");
    expect(sessions).toHaveLength(2);
    expect(sessions[0].listenedMs + sessions[1].listenedMs).toBe(60_000);
  });

  it("starts a new session for another book and keeps listeners apart", () => {
    const { recorder, listen } = setup();
    listen(10);
    listen(10, { libraryItemId: "book-2" });
    listen(10, { ownerId: "user-2" });
    expect(recorder.listPending("user-1").map((session) => session.libraryItemId)).toEqual([
      "book-1",
      "book-2",
    ]);
    expect(recorder.listPending("user-2")).toHaveLength(1);
  });

  it("survives an app restart", () => {
    const { recorder, listen, reopen } = setup();
    listen(10);
    listen(25, { libraryItemId: "book-2" });
    recorder.save();
    expect(reopen().listPending("user-1").map((session) => session.listenedMs)).toEqual([
      10_000, 25_000,
    ]);
  });

  it("keeps listening recorded while an upload was in flight pending", () => {
    const { recorder, listen } = setup();
    listen(20);
    const [sent] = recorder.listPending("user-1");
    listen(5);
    recorder.settle(sent.id, sent.updatedAt);
    expect(recorder.listPending("user-1")).toHaveLength(1);
    const [latest] = recorder.listPending("user-1");
    expect(latest.id).toBe(sent.id);
    expect(latest.listenedMs).toBe(25_000);
    recorder.settle(latest.id, latest.updatedAt);
    expect(recorder.listPending("user-1")).toEqual([]);
  });

  it("ends at the end of the book when finished, even if the time was already sent", () => {
    const { recorder, listen } = setup();
    listen(20);
    const [sent] = recorder.listPending("user-1");
    recorder.settle(sent.id, sent.updatedAt);
    recorder.finish({ ownerId: "user-1", libraryItemId: "book-1", episodeId: null });
    recorder.settle(sent.id, sent.updatedAt);
    const [finished] = recorder.listPending("user-1");
    expect(finished).toMatchObject({ id: sent.id, currentTimeSeconds: 3600, listenedMs: 20_000 });
  });

  it("does not end another book's session when a book is finished", () => {
    const { recorder, listen } = setup();
    listen(20);
    recorder.finish({ ownerId: "user-1", libraryItemId: "book-2", episodeId: null });
    expect(recorder.listPending("user-1")[0].currentTimeSeconds).toBe(120);
  });
});
