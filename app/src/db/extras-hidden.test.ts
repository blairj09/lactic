// Runs and Hyrox sessions added while they were offered, now that they're hidden (web/lib/sports.ts).
import { beforeAll, expect, it } from "vitest";
import { openSqlJs } from "./sqljs";
import { setSql } from "./sql";
import { migrate } from "./migrate";
import { localClient } from "./supabase-client";
import { loadExtras } from "@shared/extras-data";
import { hyroxById, HYROX_LIBRARY } from "@shared/engine/hyrox-workouts";
import { runById } from "@shared/engine/run-workouts";

const day = "2026-12-29";

beforeAll(async () => {
  const db = await openSqlJs({ persist: false });
  await migrate(db);
  setSql(db);
  const { data } = await localClient
    .from("activities")
    .insert({ source: "app", external_id: "run", sport: "run", name: "Run", started_at: `${day}T18:00:00Z`, duration_seconds: 2400 })
    .select("id")
    .single();
  const add = (row: object) => localClient.from("plan_extras").insert({ minutes: 40, position: "before", via: "lactic", ...row });
  await add({ day, kind: "run", steps: runById("easy-40"), activity_id: (data as { id: string }).id });
  await add({ day: "2026-12-30", kind: "run", steps: runById("easy-40") });
  await add({ day: "2026-12-30", kind: "hyrox", steps: hyroxById(HYROX_LIBRARY[0].id) });
  await add({ day: "2026-12-30", kind: "strength" });
});

it("hides runs and Hyrox sessions not done, keeps done ones, and deletes nothing", async () => {
  const shown = await loadExtras(localClient as never, day, "2026-12-31", "UTC");
  expect(shown.map((e) => [e.kind, e.done])).toEqual([["run", true], ["strength", false]]);
  const { data } = await localClient.from("plan_extras").select("id");
  expect(data).toHaveLength(4);
});
