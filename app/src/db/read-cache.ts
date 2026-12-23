// Remembers what reads returned until the data changes, so screens that ask for the same rows (Today, Plan, Ride and
// the coach all load every ride) get them without another trip to the database.
//
// "Until the data changes" is SQLite's own count of changed rows (total_changes()), which counts every write on the
// app's one connection: this window's, the ride overlay's, phone sync's and the Rust core's. A cached read is used
// only while that count is the one it was read at. Asking for the count is one tiny query; the rows it saves are
// often hundreds of kilobytes.

import type { Row, Sql, SqlValue } from "./sql";

const MAX_ENTRIES = 300;

type Entry = { version: number; rows: Promise<Row[]> };

export interface CachedSql extends Sql {
  /** The database's change count: equal counts mean nothing was written in between. */
  version(): Promise<number>;
}

const isRead = (sql: string) => /^\s*select\b/i.test(sql) && !/\breturning\b/i.test(sql) && !/\b(random|changes|total_changes|last_insert_rowid)\s*\(/i.test(sql);

const copy = (rows: Row[]) => rows.map((r) => ({ ...r }));

export function cachedReads(inner: Sql): CachedSql {
  const cache = new Map<string, Entry>();
  // Bumped by every write through here, so a read that was running across one isn't kept.
  let generation = 0;
  let pending: Promise<number> | null = null;

  const version = (): Promise<number> => {
    // Reads that go out together share one count.
    if (!pending) {
      pending = inner.select("SELECT total_changes() AS n").then((r) => Number(r[0]?.n ?? NaN));
      const clear = () => (pending = null);
      pending.then(clear, clear);
    }
    return pending;
  };

  const forget = () => {
    generation++;
    cache.clear();
    pending = null;
  };

  const write = async <T>(run: () => Promise<T>): Promise<T> => {
    forget();
    try {
      return await run();
    } finally {
      forget();
    }
  };

  const select = async (sql: string, params: SqlValue[] = []): Promise<Row[]> => {
    if (!isRead(sql)) return write(() => inner.select(sql, params));
    const key = `${sql}\u0000${JSON.stringify(params)}`;
    const gen = generation;
    // The count is read before the rows, never after: rows can be newer than their count (and are then just read
    // again), never older.
    const now = await version().catch(() => NaN);
    if (Number.isNaN(now)) return inner.select(sql, params);
    const hit = cache.get(key);
    if (hit && hit.version === now && gen === generation) {
      // Most recently used last, so the oldest go first when the cache is full.
      cache.delete(key);
      cache.set(key, hit);
      return copy(await hit.rows);
    }
    const rows = inner.select(sql, params);
    if (gen === generation) {
      // Saved before it's back, so the same read sent alongside shares it.
      const entry = { version: now, rows };
      cache.set(key, entry);
      rows.catch(() => cache.get(key) === entry && cache.delete(key));
      while (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value!);
    }
    return copy(await rows);
  };

  return {
    select,
    execute: (sql, params) => write(() => inner.execute(sql, params)),
    batch: (statements) => write(() => inner.batch(statements)),
    script: (sql) => write(() => inner.script(sql)),
    version,
  };
}
