import type { DatabaseSync } from "node:sqlite";
import { buildSearchExpression } from "../search-expression";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { DatabaseSync: NodeDatabaseSync } = require("node:sqlite");

describe("author search filter", () => {
  let db: DatabaseSync;

  beforeAll(() => {
    db = new NodeDatabaseSync(":memory:") as DatabaseSync;
    db.exec(`CREATE TABLE library_catalog_items (
      user_id TEXT, library_id TEXT, library_item_id TEXT, author TEXT,
      is_missing INTEGER, num_audio_files INTEGER, added_at INTEGER)`);
    const insert = db.prepare(
      "INSERT INTO library_catalog_items VALUES ('user', 'library', ?, ?, 0, 1, 0)",
    );
    insert.run("solo", "Neil Gaiman");
    insert.run("first", "Neil Gaiman, Terry Pratchett");
    insert.run("last", "Terry Pratchett, Neil Gaiman");
    insert.run("longer-name", "Neil Gaimanson");
    insert.run("wildcard", "Neil_Gaiman");
    insert.run("none", null);
  });

  afterAll(() => db.close());

  const findIds = (author: string) => {
    const { fromSql, whereSql, orderSql, bindings } = buildSearchExpression(
      { userId: "user", libraryId: "library" },
      { author },
    );
    return db
      .prepare(`SELECT item.library_item_id AS id ${fromSql} WHERE ${whereSql} ${orderSql}`)
      .all(...(bindings as string[]))
      .map((row) => row.id);
  };

  it("finds an author's solo and co-authored books, and nobody else's", () => {
    expect(findIds("Neil Gaiman")).toEqual(["first", "last", "solo"]);
  });

  it("finds a pair of authors by their joined text", () => {
    expect(findIds("Neil Gaiman, Terry Pratchett")).toEqual(["first"]);
  });
});
