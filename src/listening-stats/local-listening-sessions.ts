import { MAX_LISTEN_POSITION_DELTA_MS } from "@/progress/listening-time-tracker";
import { dayKey, startOfDay } from "./listening-days";

/**
 * Listening to downloaded audio, recorded as sessions on the device.
 *
 * A streamed book reports its time to the session the server opened for it. Downloaded audio
 * has no such session, so its time is kept here and uploaded later through
 * `/api/session/local-all` (local-listening-upload.ts). The upload carries running totals and
 * the server replaces the session with the same id, so sending one twice never double counts.
 */

/** A pause longer than this starts a new session. */
export const LOCAL_SESSION_GAP_MS = 10 * 60 * 1000;
/** How often the open session is written to storage while audio plays. */
export const OPEN_SESSION_SAVE_INTERVAL_MS = 10_000;

export type LocalListeningSession = {
  id: string;
  ownerId: string;
  libraryItemId: string;
  episodeId: string | null;
  title: string;
  author: string;
  durationSeconds: number;
  startTimeSeconds: number;
  currentTimeSeconds: number;
  /** Real (wall-clock) listening time, independent of playback rate. */
  listenedMs: number;
  startedAt: number;
  updatedAt: number;
  /** The `updatedAt` last accepted by the server; null while never uploaded. */
  uploadedUpdatedAt: number | null;
};

export type LocalListeningAdvance = {
  ownerId: string;
  libraryItemId: string;
  episodeId: string | null;
  title: string;
  author: string;
  durationMs: number;
  fromPositionMs: number;
  toPositionMs: number;
  rate: number | null | undefined;
};

type KeyValueStorage = {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
};

const OPEN_KEY = "laabs-local-listening-open";
const CLOSED_KEY = "laabs-local-listening-closed";

const randomHex = (length: number) =>
  Array.from({ length }, () => Math.floor(Math.random() * 16).toString(16)).join("");

/** The server stores session ids in a UUID column. */
export const createSessionUuid = () =>
  `${randomHex(8)}-${randomHex(4)}-4${randomHex(3)}-${(8 + Math.floor(Math.random() * 4)).toString(
    16,
  )}${randomHex(3)}-${randomHex(12)}`;

const normalizeRate = (rate: number | null | undefined) =>
  typeof rate === "number" && Number.isFinite(rate) && rate > 0 ? rate : 1;

export const listenedSeconds = (session: LocalListeningSession) =>
  Math.max(0, Math.floor(session.listenedMs / 1000));

export class LocalListeningSessionRecorder {
  private open: LocalListeningSession | null = null;
  private closed: LocalListeningSession[] = [];
  private loaded = false;
  private openSavedAt = 0;

  constructor(
    private readonly storage: KeyValueStorage,
    private readonly clock: () => number = Date.now,
  ) {}

  /** Record that downloaded audio advanced while playing. Large jumps are seeks and are ignored. */
  recordAdvance(advance: LocalListeningAdvance) {
    const deltaMs = advance.toPositionMs - advance.fromPositionMs;
    if (!(deltaMs > 0) || deltaMs > MAX_LISTEN_POSITION_DELTA_MS) return;
    this.load();

    const now = this.clock();
    const listenedMs = deltaMs / normalizeRate(advance.rate);
    if (this.open && !this.continues(this.open, advance, now)) this.closeOpenSession();

    const isNew = !this.open;
    const session: LocalListeningSession = this.open ?? {
      id: createSessionUuid(),
      ownerId: advance.ownerId,
      libraryItemId: advance.libraryItemId,
      episodeId: advance.episodeId,
      title: advance.title,
      author: advance.author,
      durationSeconds: 0,
      startTimeSeconds: Math.max(0, advance.fromPositionMs / 1000),
      currentTimeSeconds: 0,
      listenedMs: 0,
      // Never before today: a start just before midnight would end this session at the next tick.
      startedAt: Math.max(startOfDay(now).getTime(), Math.round(now - listenedMs)),
      updatedAt: now,
      uploadedUpdatedAt: null,
    };
    this.open = {
      ...session,
      durationSeconds: advance.durationMs > 0 ? advance.durationMs / 1000 : session.durationSeconds,
      currentTimeSeconds: advance.toPositionMs / 1000,
      listenedMs: session.listenedMs + listenedMs,
      updatedAt: now,
    };
    if (isNew || now - this.openSavedAt >= OPEN_SESSION_SAVE_INTERVAL_MS) this.saveOpen();
  }

  /** Write the open session now; call when playback pauses. */
  save() {
    if (this.open) this.saveOpen();
  }

  /**
   * End the open session because its book was marked finished. It ends at the end of the book:
   * the upload carries a position, and one from before the end could reopen the book.
   */
  finish(target: { ownerId: string | null; libraryItemId: string; episodeId: string | null }) {
    this.load();
    const open = this.open;
    if (
      !open ||
      open.ownerId !== target.ownerId ||
      open.libraryItemId !== target.libraryItemId ||
      open.episodeId !== target.episodeId
    ) {
      return;
    }
    if (open.durationSeconds > 0) {
      this.open = {
        ...open,
        currentTimeSeconds: open.durationSeconds,
        // A new version, so it is uploaded even if the listening time was already sent.
        updatedAt: open.updatedAt + 1,
      };
    }
    this.closeOpenSession();
  }

  /** Every session still held on the device for this listener, oldest first. */
  list(ownerId: string): LocalListeningSession[] {
    this.load();
    return [...this.closed, ...(this.open ? [this.open] : [])].filter(
      (session) => session.ownerId === ownerId && listenedSeconds(session) > 0,
    );
  }

  /** Sessions the server has not seen in their current form. */
  listPending(ownerId: string) {
    return this.list(ownerId).filter((session) => session.uploadedUpdatedAt !== session.updatedAt);
  }

  /** Mark one uploaded version as settled. Listening recorded since stays pending. */
  settle(id: string, updatedAt: number) {
    this.load();
    if (this.open?.id === id) {
      this.open = { ...this.open, uploadedUpdatedAt: updatedAt };
      this.saveOpen();
      return;
    }
    const remaining = this.closed.filter(
      (session) => session.id !== id || session.updatedAt !== updatedAt,
    );
    if (remaining.length === this.closed.length) return;
    this.closed = remaining;
    this.saveClosed();
  }

  private continues(open: LocalListeningSession, advance: LocalListeningAdvance, now: number) {
    return (
      open.ownerId === advance.ownerId &&
      open.libraryItemId === advance.libraryItemId &&
      open.episodeId === advance.episodeId &&
      now >= open.updatedAt &&
      now - open.updatedAt <= LOCAL_SESSION_GAP_MS &&
      dayKey(open.startedAt) === dayKey(now)
    );
  }

  private closeOpenSession() {
    const open = this.open;
    this.open = null;
    if (open && listenedSeconds(open) > 0 && open.uploadedUpdatedAt !== open.updatedAt) {
      this.closed = [...this.closed, open];
      // Closed list first: a crash in between leaves a duplicate id, which load() removes.
      this.saveClosed();
    }
    this.storage.removeItem(OPEN_KEY);
  }

  private load() {
    if (this.loaded) return;
    this.loaded = true;
    this.closed = this.read<LocalListeningSession[]>(CLOSED_KEY) ?? [];
    const open = this.read<LocalListeningSession>(OPEN_KEY);
    this.open = open && !this.closed.some((session) => session.id === open.id) ? open : null;
  }

  private read<T>(key: string): T | null {
    try {
      const value = this.storage.getItem(key);
      return value ? (JSON.parse(value) as T) : null;
    } catch {
      return null;
    }
  }

  private saveOpen() {
    this.openSavedAt = this.clock();
    this.storage.setItem(OPEN_KEY, JSON.stringify(this.open));
  }

  private saveClosed() {
    if (this.closed.length === 0) this.storage.removeItem(CLOSED_KEY);
    else this.storage.setItem(CLOSED_KEY, JSON.stringify(this.closed));
  }
}
