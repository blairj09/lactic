// Writes a Lactic backup (.db) of a made-up rider, the one lactic.fit's demo shows: twelve weeks of
// rides, sleep and weight, a plan and an event, with AI apps allowed to connect. For trying Lactic,
// or its Claude plugin, without your own data: setup's "Bring your data across" opens it. Dates run
// up to today, so make a fresh one (main attaches one to each Lactic Preview build).
//
//   npm run sample-rider -- Lactic-sample-rider.db

process.env.TZ ??= "America/Denver";

import { writeFileSync } from "node:fs";
import initSqlJs from "sql.js";
import { migrate } from "~/db/migrate";
import { setSql } from "~/db/sql";
import { wrapDatabase } from "~/db/sqljs";

// What the app's modules expect of a window.
const kept = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) },
  window: new EventTarget(),
});

const to = process.argv.at(-1);
if (!to?.endsWith(".db")) throw new Error("Say where to save it: npm run sample-rider -- Lactic-sample-rider.db");

const db = new (await initSqlJs()).Database();
const sql = wrapDatabase(db);
await migrate(sql);
setSql(sql);

const { setupDemo } = await import("~/demo/setup");
const { createLocalClient } = await import("~/db/supa");
const { setSetting } = await import("~/settings/store");
const { DEFAULT_SETUP } = await import("~/ai/settings");
await setupDemo();
const raceDay = new Date(Date.now() + 42 * 86_400_000).toISOString().slice(0, 10);
const { error } = await createLocalClient().from("training_goals").insert({ name: "Sample Gran Fondo", event_date: raceDay, priority: "A", kind: "gran_fondo" });
if (error) throw new Error(error.message);
// The coach is an AI app, so Lactic's tools answer right away.
await setSetting("coach.setup", { ...DEFAULT_SETUP, mode: "external" });

writeFileSync(to, db.export());
console.log(`Saved ${to}`);
process.exit(0);
