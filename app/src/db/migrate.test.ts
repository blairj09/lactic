import { describe, expect, it } from "vitest";
import { openSqlJs } from "./sqljs";
import { migrate } from "./migrate";
import { TABLES } from "./schema";

describe("migrate", () => {
  it("creates every table on a new database and changes nothing the second time", async () => {
    const db = await openSqlJs({ persist: false });
    await migrate(db);
    const tables = (await db.select("SELECT name FROM sqlite_master WHERE type = 'table'")).map((r) => r.name);
    for (const name of Object.keys(TABLES)) expect(tables).toContain(name);
    const before = await db.select("SELECT type, name, sql FROM sqlite_master ORDER BY name");
    await migrate(db);
    expect(await db.select("SELECT type, name, sql FROM sqlite_master ORDER BY name")).toEqual(before);
  });

  it("adds missing columns and indexes to an older table, keeping its rows", async () => {
    const db = await openSqlJs({ persist: false });
    await db.script(`CREATE TABLE activities (id TEXT PRIMARY KEY, source TEXT NOT NULL, started_at TEXT NOT NULL, duration_seconds INTEGER NOT NULL)`);
    await db.execute(`INSERT INTO activities (id, source, started_at, duration_seconds) VALUES ('a', 'app', '2026-12-01T10:00:00.000Z', 3600)`);
    await migrate(db);
    const cols = (await db.select(`PRAGMA table_info("activities")`)).map((r) => r.name);
    for (const col of Object.keys(TABLES.activities.columns)) expect(cols).toContain(col);
    expect(await db.select("SELECT id, duration_seconds FROM activities")).toEqual([{ id: "a", duration_seconds: 3600 }]);
    const indexes = (await db.select(`SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'activities' AND sql IS NOT NULL`)).length;
    expect(indexes).toBeGreaterThan(0);
  });
});
