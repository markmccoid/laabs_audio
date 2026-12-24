import { type Db, getDb, initializeShadowDatabaseInternal, runInTransaction, withWriteGuard } from "./shadow-db-core";
import type { BindValues } from "./shadow-shared";

export type ListeningSessionOrigin = "server" | "local";

export type ListeningSessionWrite = {
  id: string;
  origin: ListeningSessionOrigin;
  libraryId: string | null;
  libraryItemId: string | null;
  episodeId: string | null;
  mediaType: "book" | "podcast";
  title: string;
  author: string;
  authors: string[];
  narrators: string[];
  genres: string[];
  durationSeconds: number;
  startTimeSeconds: number;
  currentTimeSeconds: number;
  timeListeningSeconds: number;
  startedAt: number;
  updatedAt: number;
  playMethod: number | null;
  deviceName: string | null;
};

/** One stored session, as the stat functions read it. */
export type ListeningSessionRow = {
  id: string;
  libraryItemId: string | null;
  title: string;
  author: string;
  durationSeconds: number;
  startTimeSeconds: number;
  currentTimeSeconds: number;
  timeListeningSeconds: number;
  startedAt: number;
  updatedAt: number;
  playMethod: number | null;
  deviceName: string | null;
};

type SqlRow = {
  session_id: string;
  library_item_id: string | null;
  title: string;
  author: string;
  duration: number;
  start_time: number;
  position: number;
  time_listening: number;
  started_at: number;
  updated_at: number;
  play_method: number | null;
  device_name: string | null;
};

const COLUMN_COUNT = 20;
const WRITE_CHUNK_SIZE = 40;
const ROW_PLACEHOLDER = `(${Array.from({ length: COLUMN_COUNT }, () => "?").join(", ")})`;

// CURRENT_TIME is an SQL keyword, so every read of the column must quote it.
const SELECT_ROWS = `SELECT session_id, library_item_id, title, author, duration, start_time,
  "current_time" AS position, time_listening, started_at, updated_at, play_method, device_name
  FROM listening_sessions`;

const toBindValues = (userId: string, session: ListeningSessionWrite): BindValues => [
  userId,
  session.id,
  session.origin,
  session.libraryId,
  session.libraryItemId,
  session.episodeId,
  session.mediaType,
  session.title,
  session.author,
  JSON.stringify(session.authors),
  JSON.stringify(session.narrators),
  JSON.stringify(session.genres),
  session.durationSeconds,
  session.startTimeSeconds,
  session.currentTimeSeconds,
  session.timeListeningSeconds,
  session.startedAt,
  session.updatedAt,
  session.playMethod,
  session.deviceName,
];

// A server row never replaces newer local listening from the same session, but it does take
// over the row once it has caught up.
const upsertRows = async (db: Db, userId: string, sessions: readonly ListeningSessionWrite[]) => {
  for (let index = 0; index < sessions.length; index += WRITE_CHUNK_SIZE) {
    const chunk = sessions.slice(index, index + WRITE_CHUNK_SIZE);
    await db.runAsync(
      `INSERT INTO listening_sessions (
        user_id, session_id, origin, library_id, library_item_id, episode_id, media_type, title,
        author, authors_json, narrators_json, genres_json, duration, start_time, "current_time",
        time_listening, started_at, updated_at, play_method, device_name
      ) VALUES ${chunk.map(() => ROW_PLACEHOLDER).join(",\n")}
      ON CONFLICT(user_id, session_id) DO UPDATE SET
        origin = excluded.origin,
        library_id = COALESCE(excluded.library_id, library_id),
        library_item_id = COALESCE(excluded.library_item_id, library_item_id),
        episode_id = excluded.episode_id,
        media_type = excluded.media_type,
        title = excluded.title,
        author = excluded.author,
        authors_json = excluded.authors_json,
        narrators_json = excluded.narrators_json,
        genres_json = excluded.genres_json,
        duration = excluded.duration,
        start_time = excluded.start_time,
        "current_time" = excluded."current_time",
        time_listening = excluded.time_listening,
        started_at = excluded.started_at,
        updated_at = excluded.updated_at,
        play_method = excluded.play_method,
        device_name = COALESCE(excluded.device_name, device_name)
      WHERE excluded.updated_at > updated_at
        OR (excluded.origin = 'server' AND excluded.updated_at = updated_at)`,
      chunk.flatMap((session) => toBindValues(userId, session)),
    );
  }
};

const openDb = async () => {
  await initializeShadowDatabaseInternal();
  return getDb();
};

const syncStateKey = (userId: string) => `listening_sessions_sync:${userId}`;

export type ListeningSyncState = {
  /** Newest `updatedAt` seen in a finished sync. */
  watermark: number;
  /** Server total minus stored server rows after the last full import. */
  countDrift: number;
};

export const listeningSessionsRepository = {
  upsert(userId: string, sessions: readonly ListeningSessionWrite[]) {
    if (sessions.length === 0) return Promise.resolve();
    return withWriteGuard(async () => {
      const db = await openDb();
      await runInTransaction(db, () => upsertRows(db, userId, sessions));
    });
  },

  /** Remove server rows the server no longer has, after a full import listed them all. */
  deleteServerRowsExcept(userId: string, keepIds: ReadonlySet<string>) {
    return withWriteGuard(async () => {
      const db = await openDb();
      const rows = await db.getAllAsync<{ session_id: string }>(
        `SELECT session_id FROM listening_sessions WHERE user_id = ? AND origin = 'server'`,
        [userId],
      );
      const stale = rows.map((row) => row.session_id).filter((id) => !keepIds.has(id));
      if (stale.length === 0) return;
      await runInTransaction(db, async () => {
        for (let index = 0; index < stale.length; index += 400) {
          const chunk = stale.slice(index, index + 400);
          await db.runAsync(
            `DELETE FROM listening_sessions
             WHERE user_id = ? AND session_id IN (${chunk.map(() => "?").join(",")})`,
            [userId, ...chunk],
          );
        }
      });
    });
  },

  async countServerRows(userId: string, libraryItemId?: string) {
    const db = await openDb();
    const row = await db.getFirstAsync<{ count: number }>(
      `SELECT COUNT(*) AS count FROM listening_sessions
       WHERE user_id = ? AND origin = 'server'${libraryItemId ? " AND library_item_id = ?" : ""}`,
      libraryItemId ? [userId, libraryItemId] : [userId],
    );
    return row?.count ?? 0;
  },

  /** Audiobook sessions, oldest first. Podcast sessions are stored but never listed. */
  async listBookSessions(userId: string, libraryItemId?: string): Promise<ListeningSessionRow[]> {
    const db = await openDb();
    const rows = await db.getAllAsync<SqlRow>(
      `${SELECT_ROWS} WHERE user_id = ? AND media_type = 'book'${
        libraryItemId ? " AND library_item_id = ?" : ""
      } ORDER BY started_at ASC`,
      libraryItemId ? [userId, libraryItemId] : [userId],
    );
    return rows.map((row) => ({
      id: row.session_id,
      libraryItemId: row.library_item_id,
      title: row.title,
      author: row.author,
      durationSeconds: row.duration,
      startTimeSeconds: row.start_time,
      currentTimeSeconds: row.position,
      timeListeningSeconds: row.time_listening,
      startedAt: row.started_at,
      updatedAt: row.updated_at,
      playMethod: row.play_method,
      deviceName: row.device_name,
    }));
  },

  async getSyncState(userId: string): Promise<ListeningSyncState | null> {
    const db = await openDb();
    const row = await db.getFirstAsync<{ value: string | null }>(
      `SELECT value FROM app_metadata WHERE key = ?`,
      [syncStateKey(userId)],
    );
    try {
      return row?.value ? (JSON.parse(row.value) as ListeningSyncState) : null;
    } catch {
      return null;
    }
  },

  setSyncState(userId: string, state: ListeningSyncState) {
    return withWriteGuard(async () => {
      const db = await openDb();
      await db.runAsync(
        `INSERT OR REPLACE INTO app_metadata (key, value, updated_at) VALUES (?, ?, ?)`,
        [syncStateKey(userId), JSON.stringify(state), Date.now()],
      );
    });
  },
};
