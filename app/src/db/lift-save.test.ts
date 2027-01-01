// A finished lift is saved once, with its sets, or not at all.
import { beforeEach, describe, expect, it } from "vitest";
import { finishLift } from "@/app/lift/actions";
import { finishHyrox } from "@/app/hyrox/actions";
import { HYROX_LIBRARY } from "@/lib/engine/hyrox-workouts";
import { migrate } from "./migrate";
import { setSql, type Sql } from "./sql";
import { openSqlJs } from "./sqljs";
import { localClient } from "./supabase-client";

let db: Sql;
let failSets = false;

beforeEach(async () => {
  db = await openSqlJs({ persist: false });
  await migrate(db);
  failSets = false;
  const broken = (sql: string) => failSets && /insert into "?lift_sets/i.test(sql);
  setSql({
    ...db,
    select: (s, p) => (broken(s) ? Promise.reject(new Error("disk full")) : db.select(s, p)),
    batch: (list) => db.batch(list.map((x) => (broken(x.sql) ? { sql: "INSERT INTO no_such_table VALUES (1)" } : x))),
  });
});

const count = async (table: string) => Number((await db.select(`SELECT COUNT(*) AS n FROM ${table}`))[0].n);
const lift = (more: object = {}) => ({
  name: "Strength",
  startedAt: new Date(Date.now() - 3_600_000).toISOString(),
  seconds: 2400,
  effort: 6,
  sets: [
    { exercise: "Back squat", kg: 60, reps: 5 },
    { exercise: "Back squat", kg: 65, reps: 5 },
  ],
  ...more,
});

describe("saving a lift", () => {
  it("is saved once when the Watch sends it twice at the same moment", async () => {
    const [a, b] = await Promise.all([finishLift(lift({ watchId: "w1" })), finishLift(lift({ watchId: "w1" }))]);
    expect(a.ok && b.ok && a.id === b.id).toBe(true);
    expect([await count("activities"), await count("lift_sets")]).toEqual([1, 2]);
  });

  it("leaves nothing behind when the sets can't be saved, so the next try saves it whole", async () => {
    failSets = true;
    expect((await finishLift(lift({ watchId: "w2" }))).ok).toBe(false);
    expect(await count("activities")).toBe(0);
    failSets = false;
    expect((await finishLift(lift({ watchId: "w2" }))).ok).toBe(true);
    expect([await count("activities"), await count("lift_sets")]).toEqual([1, 2]);
  });

  it("links the planned session, and adds the sets to the workout Health already sent", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const client = localClient as any;
    const extra = "22222222-2222-4222-8222-222222222222";
    const health = "33333333-3333-4333-8333-333333333333";
    await client.from("plan_extras").insert({ id: extra, day: "2027-01-01", kind: "strength", minutes: 40 });
    await client.from("activities").insert({ id: health, source: "apple_health", external_id: "h1", sport: "strength", name: "Strength", started_at: new Date().toISOString(), duration_seconds: 2400, details: { averageHr: 110 } });
    const r = await finishLift(lift({ watchId: "w3", healthId: "h1", extraId: extra }));
    expect(r).toEqual({ ok: true, id: health });
    const { data } = await client.from("activities").select("details").eq("id", health).single();
    expect(data.details).toMatchObject({ averageHr: 110, watchId: "w3", effort: 6 });
    expect((await client.from("plan_extras").select("activity_id").eq("id", extra).single()).data.activity_id).toBe(health);
    expect(await count("lift_sets")).toBe(2);
  });

  it("saves a Hyrox session from the Watch once", async () => {
    const workout = HYROX_LIBRARY[0];
    const record = { workout, goalSeconds: null, splits: [{ step: 0, seconds: 300 }] };
    const input = { startedAt: new Date(Date.now() - 3_600_000).toISOString(), effort: 7, record, watchId: "x1" };
    const [a, b] = await Promise.all([finishHyrox(input), finishHyrox(input)]);
    expect(a.ok && b.ok && a.id === b.id).toBe(true);
    expect(await count("activities")).toBe(1);
  });
});
