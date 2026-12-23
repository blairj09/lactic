import { beforeEach, describe, expect, it } from "vitest";
import { openSqlJs } from "./sqljs";
import { cachedReads, type CachedSql } from "./read-cache";
import type { Row, Sql, SqlValue } from "./sql";

let raw: Sql;
let db: CachedSql;
let reads: string[];

beforeEach(async () => {
  raw = await openSqlJs({ persist: false });
  await raw.script("CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)");
  await raw.execute("INSERT INTO t (v) VALUES ('a')");
  reads = [];
  const counting: Sql = {
    ...raw,
    select: (sql: string, params?: SqlValue[]): Promise<Row[]> => {
      if (!/total_changes/.test(sql)) reads.push(sql);
      return raw.select(sql, params);
    },
  };
  db = cachedReads(counting);
});

describe("cachedReads", () => {
  it("answers a repeated read from memory while nothing changed", async () => {
    expect(await db.select("SELECT v FROM t")).toEqual([{ v: "a" }]);
    expect(await db.select("SELECT v FROM t")).toEqual([{ v: "a" }]);
    expect(reads).toHaveLength(1);
  });

  it("shares one read between identical reads sent together", async () => {
    const [a, b] = await Promise.all([db.select("SELECT v FROM t WHERE id = ?", [1]), db.select("SELECT v FROM t WHERE id = ?", [1])]);
    expect(a).toEqual(b);
    expect(reads).toHaveLength(1);
  });

  it("keeps reads with different parameters apart", async () => {
    await db.select("SELECT v FROM t WHERE id = ?", [1]);
    expect(await db.select("SELECT v FROM t WHERE id = ?", [2])).toEqual([]);
    expect(reads).toHaveLength(2);
  });

  it("reads again after a write through it", async () => {
    await db.select("SELECT v FROM t");
    await db.execute("UPDATE t SET v = 'b'");
    expect(await db.select("SELECT v FROM t")).toEqual([{ v: "b" }]);
  });

  it("reads again after a write that went around it (another window, phone sync, the Rust core)", async () => {
    await db.select("SELECT v FROM t");
    await raw.execute("UPDATE t SET v = 'c'");
    expect(await db.select("SELECT v FROM t")).toEqual([{ v: "c" }]);
  });

  it("treats a select with RETURNING as a write", async () => {
    await db.select("SELECT v FROM t");
    expect(await db.select("UPDATE t SET v = 'd' RETURNING v")).toEqual([{ v: "d" }]);
    expect(await db.select("SELECT v FROM t")).toEqual([{ v: "d" }]);
  });

  it("hands out copies, so a caller changing rows can't change the next answer", async () => {
    const first = await db.select("SELECT v FROM t");
    first[0].v = "changed";
    expect(await db.select("SELECT v FROM t")).toEqual([{ v: "a" }]);
  });

  it("doesn't keep a read that was running across a write", async () => {
    const running = db.select("SELECT v FROM t");
    await db.execute("UPDATE t SET v = 'e'");
    await running;
    expect(await db.select("SELECT v FROM t")).toEqual([{ v: "e" }]);
  });

  it("doesn't keep a failed read", async () => {
    await expect(db.select("SELECT nope FROM t")).rejects.toThrow();
    await expect(db.select("SELECT nope FROM t")).rejects.toThrow();
    expect(reads).toHaveLength(2);
  });

  it("never caches random()", async () => {
    await db.select("SELECT random() AS r");
    await db.select("SELECT random() AS r");
    expect(reads).toHaveLength(2);
  });
});
