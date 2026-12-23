// Brings the database up to schema.ts: creates missing tables and adds missing columns. Only
// additive changes happen here, so a rider's data is never dropped or rewritten by an update.
//
// It runs before the first screen, and in the app every query is a trip to the Rust core, so it
// asks two questions (which tables, which columns) and sends everything to do as one script.

import { columnSql, createTableSql, TABLES, type Column } from "./schema";
import type { Sql } from "./sql";

export async function migrate(db: Sql): Promise<void> {
  const [tables, columns] = await Promise.all([
    db.select("SELECT name FROM sqlite_master WHERE type = 'table'"),
    db.select("SELECT m.name AS tbl, p.name AS col FROM sqlite_master m JOIN pragma_table_info(m.name) p WHERE m.type = 'table'"),
  ]);
  const existing = new Set(tables.map((r) => String(r.name)));
  const have = new Map<string, Set<string>>();
  for (const r of columns) {
    const name = String(r.tbl);
    if (!have.has(name)) have.set(name, new Set());
    have.get(name)!.add(String(r.col));
  }
  const statements: string[] = [];
  for (const [name, table] of Object.entries(TABLES)) {
    if (!existing.has(name)) {
      statements.push(...createTableSql(name, table));
      continue;
    }
    const cols = have.get(name) ?? new Set<string>();
    for (const [col, c] of Object.entries(table.columns)) {
      if (cols.has(col)) continue;
      // SQLite can only add a column with a constant default; "now" ones start empty.
      const addable: Column = c.default === "now" || c.default === "uuid" ? { type: c.type } : c;
      statements.push(`ALTER TABLE "${name}" ADD COLUMN ${columnSql(col, addable)}`);
    }
    statements.push(...createTableSql(name, table).slice(1));
  }
  if (statements.length) await db.script(statements.map((s) => s.trim().replace(/;$/, "")).join(";\n"));
}
