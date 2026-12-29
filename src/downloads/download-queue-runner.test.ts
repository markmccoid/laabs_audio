import type { ItemDetails } from "../api/items-api";
import { downloadProgressStore } from "./download-progress-store";
import {
  createDownloadQueueRunner,
  type DownloadBlockReason,
  type DownloadLifecycleEvent,
  type DownloadQueueRunnerDeps,
} from "./download-queue-runner";
import { downloadQueueStore, restoreDownloadQueueItems } from "./download-queue-store";

jest.mock("../store/mmkv-storage", () => ({
  mmkvStorage: { getItem: jest.fn(() => null), setItem: jest.fn(), removeItem: jest.fn() },
}));

type Transfer = {
  key: string;
  fileUri: string;
  refreshToken: boolean;
  progress: (received: number, total: number) => void;
  /** Finish with this HTTP status, writing `size` bytes. */
  finish: (status?: number, size?: number) => Promise<void>;
  fail: (error: Error) => Promise<void>;
  isCancelled: boolean;
};

const FILE_SIZE = 100;
const flush = async () => {
  for (let turn = 0; turn < 60; turn += 1) await Promise.resolve();
};

const createHarness = (filesPerBook = 1) => {
  const disk = new Map<string, number>();
  const transfers: Transfer[] = [];
  const events: DownloadLifecycleEvent[] = [];
  const downloaded = new Map<string, Parameters<DownloadQueueRunnerDeps["commitBook"]>[0]>();
  const state = {
    block: (_ownerUserId: string): DownloadBlockReason | null => null,
    freeBytes: null as number | null,
    fetchError: null as Error | null,
  };
  const onHandedOver = jest.fn();
  let conditionsChanged = () => undefined as void;

  const runner = createDownloadQueueRunner({
    getBlockReason: (item) => state.block(item.ownerUserId),
    subscribeToConditions: (listener) => {
      conditionsChanged = listener;
      return () => undefined;
    },
    waitForPlaybackStart: async () => undefined,
    fetchDetails: async (id) => {
      if (state.fetchError) throw state.fetchError;
      return {
        id,
        updatedAt: 1,
        media: { metadata: { title: `Title ${id}`, authorName: "Author" } },
        audioFiles: Array.from({ length: filesPerBook }, (_, index) => ({
          ino: `${index}`,
          duration: 10,
          metadata: { filename: `${index}.mp3`, size: FILE_SIZE },
        })),
      } as unknown as ItemDetails;
    },
    ensureBookDirectory: async (id) => `file:///docs/${id}/`,
    getFileSize: async (uri) => disk.get(uri) ?? null,
    getFreeBytes: async () => state.freeBytes,
    startTransfer: async ({ libraryItemId, ino, fileUri, refreshToken, onProgress }) => {
      let settle: (value: { status: number } | null) => void = () => undefined;
      let reject: (error: Error) => void = () => undefined;
      const done = new Promise<{ status: number } | null>((resolve, rejectPromise) => {
        settle = resolve;
        reject = rejectPromise;
      });
      const transfer: Transfer = {
        key: `${libraryItemId}/${ino}`,
        fileUri,
        refreshToken,
        progress: onProgress,
        isCancelled: false,
        finish: async (status = 200, size = FILE_SIZE) => {
          disk.set(fileUri, size);
          settle({ status });
          await flush();
        },
        fail: async (error) => {
          reject(error);
          await flush();
        },
      };
      transfers.push(transfer);
      return {
        done,
        cancel: async () => {
          transfer.isCancelled = true;
          settle(null);
        },
      };
    },
    deleteFile: async (uri) => void disk.delete(uri),
    toRelativePath: (uri) => uri.replace("file:///docs/", ""),
    downloadCover: async () => null,
    commitBook: (book) => void downloaded.set(book.item.libraryItemId, book),
    discardBook: async (id) => {
      [...disk.keys()]
        .filter((uri) => uri.startsWith(`file:///docs/${id}/`))
        .forEach((uri) => disk.delete(uri));
    },
    isBookDownloaded: (id) => downloaded.has(id),
    wait: async () => undefined,
    onHandedOver,
    onEvent: (event) => events.push(event),
  });

  return {
    runner,
    disk,
    transfers,
    onHandedOver,
    events,
    downloaded,
    state,
    changeConditions: async (block: DownloadBlockReason | null) => {
      state.block = () => block;
      conditionsChanged();
      await flush();
    },
    add: async (libraryItemId: string, ownerUserId = "user") => {
      const id = runner.enqueue({ libraryItemId, ownerUserId });
      await flush();
      return id as string;
    },
    last: () => transfers[transfers.length - 1],
  };
};

const statuses = () =>
  downloadQueueStore.getState().items.map((item) => `${item.libraryItemId}:${item.status}`);

describe("download queue runner", () => {
  beforeEach(() => {
    downloadQueueStore.setState({ items: [] });
    downloadProgressStore.setState({ progressById: {} });
  });

  it("downloads one book at a time, in the order they were added", async () => {
    const h = createHarness();
    h.runner.start();
    await h.add("a");
    await h.add("b");
    expect(h.transfers.map((transfer) => transfer.key)).toEqual(["a/0"]);
    expect(statuses()).toEqual(["a:downloading", "b:queued"]);

    await h.last().finish();
    expect([...h.downloaded.keys()]).toEqual(["a"]);
    expect(h.last().key).toBe("b/0");
    await h.last().finish();
    expect(statuses()).toEqual([]);
    expect(h.events.map((event) => event.status)).toEqual(["completed", "completed"]);
    expect(downloadProgressStore.getState().progressById).toEqual({});
  });

  it("adds a book once, however often it is asked for", async () => {
    const h = createHarness();
    h.runner.start();
    expect(await h.add("a")).toBe(await h.add("a"));
    expect(statuses()).toEqual(["a:downloading"]);
    await h.last().finish();
    expect(await h.add("a")).toBeNull();
  });

  it("hands over every file at once and adds the book only when all have arrived", async () => {
    const h = createHarness(5);
    h.runner.start();
    h.onHandedOver.mockClear();
    const id = await h.add("a");
    expect(h.transfers).toHaveLength(5);
    expect(h.onHandedOver).toHaveBeenCalledTimes(1);
    await h.transfers[0].finish();
    expect(h.downloaded.size).toBe(0);
    expect(downloadProgressStore.getState().progressById[id]).toMatchObject({
      percent: 20,
      completedFiles: 1,
      totalFiles: 5,
    });
    for (let index = 1; index < 5; index += 1) await h.transfers[index].finish();
    expect(h.downloaded.get("a")?.audioTracks.map((track) => track.relativePath)).toEqual([
      "a/0.mp3",
      "a/1.mp3",
      "a/2.mp3",
      "a/3.mp3",
      "a/4.mp3",
    ]);
  });

  it("lets iOS suspend the app again once the queue is empty", async () => {
    const h = createHarness();
    h.runner.start();
    await h.add("a");
    h.onHandedOver.mockClear();
    await h.last().finish();
    expect(h.onHandedOver).toHaveBeenCalledTimes(1);
  });

  it("restarts the running book without losing finished files", async () => {
    const h = createHarness(2);
    h.runner.start();
    await h.add("a");
    await h.transfers[0].finish();
    h.runner.restartCurrent();
    await flush();
    expect(h.transfers[1].isCancelled).toBe(true);
    expect(h.transfers.slice(2).map((transfer) => transfer.key)).toEqual(["a/1"]);
  });

  it("cancels the running book, deletes its files and moves on", async () => {
    const h = createHarness(2);
    h.runner.start();
    const id = await h.add("a");
    await h.add("b");
    await h.transfers[0].finish();
    await h.runner.cancel(id);
    await flush();
    expect(h.transfers[1].isCancelled).toBe(true);
    expect([...h.disk.keys()]).toEqual([]);
    expect(statuses()).toEqual(["b:downloading"]);
    expect(h.events).toEqual([]);
  });

  it("removes a waiting book without touching the running one", async () => {
    const h = createHarness();
    h.runner.start();
    await h.add("a");
    const id = await h.add("b");
    await h.runner.cancel(id);
    expect(statuses()).toEqual(["a:downloading"]);
    expect(h.transfers[0].isCancelled).toBe(false);
  });

  it("downloads again from scratch when a cancelled book is re-added at once", async () => {
    const h = createHarness(2);
    h.runner.start();
    const id = await h.add("a");
    await h.transfers[0].finish();
    const cancelled = h.runner.cancel(id);
    await cancelled;
    await h.add("a");
    expect(h.transfers.slice(2).map((transfer) => transfer.key)).toEqual(["a/0", "a/1"]);
  });

  it("sets a failed book aside, starts the next, and retries from the finished files", async () => {
    const h = createHarness(2);
    h.runner.start();
    const id = await h.add("a");
    await h.add("b");
    await h.transfers[0].finish();
    await h.transfers[1].finish(404);
    expect(statuses()).toEqual(["a:failed", "b:downloading"]);
    expect(h.events).toMatchObject([{ status: "failed", item: { libraryItemId: "a" } }]);
    // The error page the server sent must not be mistaken for audio.
    expect(h.disk.has("file:///docs/a/1.mp3")).toBe(false);

    h.runner.retry(id);
    await h.transfers[2].finish();
    await h.transfers[3].finish();
    expect(h.transfers.slice(4).map((transfer) => transfer.key)).toEqual(["a/1"]);
    await h.last().finish();
    expect(h.downloaded.has("a")).toBe(true);
  });

  it("downloads a file again when the copy on disk is the wrong size", async () => {
    const h = createHarness();
    h.disk.set("file:///docs/a/0.mp3", FILE_SIZE - 1);
    h.runner.start();
    await h.add("a");
    expect(h.transfers).toHaveLength(1);
  });

  it("tries a dropped file three times before failing the book", async () => {
    const h = createHarness();
    h.runner.start();
    await h.add("a");
    await h.last().fail(new Error("connection lost"));
    await h.last().fail(new Error("connection lost"));
    expect(statuses()).toEqual(["a:downloading"]);
    await h.last().fail(new Error("connection lost"));
    expect(h.transfers).toHaveLength(3);
    expect(downloadQueueStore.getState().items[0]).toMatchObject({
      status: "failed",
      failure: { kind: "network" },
    });
  });

  it("asks for a new access token once when the server refuses the old one", async () => {
    const h = createHarness();
    h.runner.start();
    await h.add("a");
    await h.last().finish(401);
    expect(h.last().refreshToken).toBe(true);
    await h.last().finish(401);
    expect(h.transfers).toHaveLength(2);
    expect(statuses()).toEqual(["a:failed"]);
  });

  it("holds the queue until downloading is allowed", async () => {
    const h = createHarness();
    h.state.block = () => "offline";
    h.runner.start();
    await h.add("a");
    expect(h.transfers).toHaveLength(0);
    await h.changeConditions(null);
    expect(h.transfers).toHaveLength(1);
  });

  it("lets a transfer ride out a short connection drop", async () => {
    const h = createHarness();
    h.runner.start();
    await h.add("a");
    await h.changeConditions("offline");
    expect(h.last().isCancelled).toBe(false);
    // If it does fail while offline, the book waits rather than failing.
    await h.last().fail(new Error("connection lost"));
    await h.last().fail(new Error("connection lost"));
    await h.last().fail(new Error("connection lost"));
    expect(statuses()).toEqual(["a:queued"]);
    expect(h.events).toEqual([]);
  });

  it.each(["other-user", "signed-out", "waiting-for-wifi"] as const)(
    "pauses the running book when it becomes %s, keeping finished files",
    async (reason) => {
      const h = createHarness(2);
      h.runner.start();
      await h.add("a");
      await h.transfers[0].finish();
      await h.changeConditions(reason);
      expect(h.transfers[1].isCancelled).toBe(true);
      expect(statuses()).toEqual(["a:queued"]);
      await h.changeConditions(null);
      expect(h.transfers.slice(2).map((transfer) => transfer.key)).toEqual(["a/1"]);
    },
  );

  it("skips another user's books and runs the current user's", async () => {
    const h = createHarness();
    h.state.block = (owner) => (owner === "user" ? null : "other-user");
    h.runner.start();
    await h.add("a", "someone-else");
    await h.add("b");
    expect(statuses()).toEqual(["a:queued", "b:downloading"]);
  });

  it("retries network failures when the connection returns, but not other failures", async () => {
    const h = createHarness();
    h.runner.start();
    await h.add("a");
    for (let attempt = 0; attempt < 3; attempt += 1) await h.last().fail(new Error("lost"));
    await h.add("b");
    await h.last().finish(404);
    expect(statuses()).toEqual(["a:failed", "b:failed"]);
    // An unrelated change must not cause a retry loop.
    await h.changeConditions(null);
    expect(statuses()).toEqual(["a:failed", "b:failed"]);
    await h.changeConditions("offline");
    await h.changeConditions(null);
    expect(statuses()).toEqual(["b:failed", "a:downloading"]);
  });

  it("fails before downloading when the book will not fit", async () => {
    const h = createHarness();
    h.state.freeBytes = 50 * 1024 * 1024;
    h.runner.start();
    await h.add("a");
    expect(h.transfers).toHaveLength(0);
    expect(downloadQueueStore.getState().items[0].failure?.kind).toBe("storage");
  });

  it("hands the latest transcription choice to the finished event", async () => {
    const h = createHarness();
    h.runner.start();
    const id = await h.add("a");
    downloadQueueStore.getState().actions.update(id, { transcribeLocale: "en-US" });
    await h.last().finish();
    expect(h.events[0].item.transcribeLocale).toBe("en-US");
  });
});

describe("restoreDownloadQueueItems", () => {
  it("puts an interrupted book back in line and keeps failures", () => {
    const base = { libraryItemId: "a", ownerUserId: "u" };
    expect(
      restoreDownloadQueueItems([
        { ...base, status: "downloading" },
        {
          ...base,
          libraryItemId: "b",
          status: "failed",
          failure: { kind: "server", message: "Gone" },
        },
        { libraryItemId: "no-owner" },
      ]).map((item) => [item.id, item.status, item.failure?.message]),
    ).toEqual([
      ["u:a", "queued", undefined],
      ["u:b", "failed", "Gone"],
    ]);
  });

  it("ignores anything that is not a list", () => {
    expect(restoreDownloadQueueItems(undefined)).toEqual([]);
  });
});
