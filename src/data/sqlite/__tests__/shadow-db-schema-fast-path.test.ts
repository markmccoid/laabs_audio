import type { DatabaseSync } from "node:sqlite";

/**
 * Cold-start schema fast path: `initializeShadowDatabaseInternal` skips the DDL, the column
 * migrations, the effective_progress view rebuild and the FTS5 probe when app_metadata already
 * holds this build's schema fingerprint. Uses the same node:sqlite-backed expo-sqlite adapter as
 * the transcript watermark suite so the real schema runs.
 */

const mockOpenedDatabases: DatabaseSync[] = [];
const mockExecutedSql: string[] = [];
let mockSeed: ((db: DatabaseSync) => void) | null = null;

jest.mock("expo-sqlite", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { DatabaseSync: NodeDatabaseSync } = require("node:sqlite");
  const toParams = (params: unknown[] | undefined) => (params ?? []) as never[];

  return {
    openDatabaseAsync: async () => {
      const db = new NodeDatabaseSync(":memory:") as DatabaseSync;
      mockSeed?.(db);
      mockOpenedDatabases.push(db);
      return {
        execAsync: async (sql: string) => {
          mockExecutedSql.push(sql);
          db.exec(sql);
        },
        runAsync: async (sql: string, params?: unknown[]) => {
          mockExecutedSql.push(sql);
          const result = db.prepare(sql).run(...toParams(params));
          return {
            lastInsertRowId: Number(result.lastInsertRowid),
            changes: Number(result.changes),
          };
        },
        getAllAsync: async (sql: string, params?: unknown[]) => {
          mockExecutedSql.push(sql);
          return db.prepare(sql).all(...toParams(params));
        },
        getFirstAsync: async (sql: string, params?: unknown[]) => {
          mockExecutedSql.push(sql);
          return db.prepare(sql).get(...toParams(params)) ?? null;
        },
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

type CoreModule = typeof import("../shadow-db-core");
// eslint-disable-next-line @typescript-eslint/no-require-imports -- fresh module per test after resetModules
const loadCore = () => require("../shadow-db-core") as CoreModule;

const didRunFullInit = () =>
  mockExecutedSql.some((sql) => sql.includes("CREATE TABLE IF NOT EXISTS app_metadata")) ||
  mockExecutedSql.some((sql) => sql.includes("ALTER TABLE"));

const readMetadata = (key: string) =>
  (
    mockOpenedDatabases[0]
      .prepare(`SELECT value FROM app_metadata WHERE key = ?`)
      .get(key) as { value: string } | undefined
  )?.value ?? null;

/** Simulates a new app launch against the same database connection. */
const relaunch = (core: CoreModule) => {
  core.shadowSqliteRuntimeState.schemaInitPromise = null;
  core.shadowSqliteRuntimeState.didEnsureEffectiveProgressView = false;
  mockExecutedSql.length = 0;
};

describe("shadow DB schema fast path", () => {
  beforeEach(() => {
    mockOpenedDatabases.length = 0;
    mockExecutedSql.length = 0;
    mockSeed = null;
    jest.resetModules();
    delete (globalThis as Record<string, unknown>).__laabsShadowSqliteRuntimeState;
  });

  it("runs the full init on a fresh install and records the fingerprint", async () => {
    const core = loadCore();
    await core.initializeShadowDatabaseInternal();

    expect(didRunFullInit()).toBe(true);
    expect(readMetadata("schema_fingerprint")).toBe(core.getShadowSchemaFingerprint());
    expect(readMetadata("schema_version")).toBe("10");
  });

  it("skips DDL, migrations, view rebuild and FTS probe when the fingerprint matches", async () => {
    const core = loadCore();
    await core.initializeShadowDatabaseInternal();
    relaunch(core);

    await core.initializeShadowDatabaseInternal();

    expect(didRunFullInit()).toBe(false);
    expect(mockExecutedSql.some((sql) => sql.includes("CREATE VIEW effective_progress"))).toBe(
      false,
    );
    expect(mockExecutedSql.some((sql) => sql.includes("MATCH"))).toBe(false);
    // The idempotent media_type backfill still runs every launch.
    expect(mockExecutedSql.some((sql) => sql.includes("SET media_type = 'book'"))).toBe(true);
    expect(core.shadowSqliteRuntimeState.didEnsureEffectiveProgressView).toBe(true);
    // The view is still usable on the fast path.
    expect(() =>
      mockOpenedDatabases[0].prepare("SELECT * FROM effective_progress LIMIT 1").all(),
    ).not.toThrow();
  });

  it("re-runs the full init when the stored fingerprint differs (schema changed)", async () => {
    const core = loadCore();
    await core.initializeShadowDatabaseInternal();
    mockOpenedDatabases[0]
      .prepare(`UPDATE app_metadata SET value = ? WHERE key = ?`)
      .run("10:stale", "schema_fingerprint");
    relaunch(core);

    await core.initializeShadowDatabaseInternal();

    expect(didRunFullInit()).toBe(true);
    expect(readMetadata("schema_fingerprint")).toBe(core.getShadowSchemaFingerprint());
  });

  it("runs the full init on an upgraded install that only has schema_version", async () => {
    mockSeed = (db) => {
      db.exec(`
        CREATE TABLE app_metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL);
        INSERT INTO app_metadata (key, value, updated_at) VALUES ('schema_version', '10', 0);
      `);
    };
    const core = loadCore();
    await core.initializeShadowDatabaseInternal();

    expect(didRunFullInit()).toBe(true);
    expect(readMetadata("schema_fingerprint")).toBe(core.getShadowSchemaFingerprint());
  });

  it("does not record the fingerprint when the full init fails", async () => {
    mockSeed = (db) => {
      // A conflicting object named like the view makes the view rebuild throw.
      db.exec(`CREATE TABLE effective_progress (x INTEGER);`);
    };
    const core = loadCore();

    await expect(core.initializeShadowDatabaseInternal()).rejects.toThrow();
    const row = mockOpenedDatabases[0]
      .prepare(`SELECT value FROM app_metadata WHERE key = 'schema_fingerprint'`)
      .get();
    expect(row).toBeUndefined();
  });
});
