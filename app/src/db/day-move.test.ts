// Moving a day's session carries what sits beside it: added runs, lifts, core or yoga, and riding outside.
// The plan's own sessions and ones already done stay put.
import { beforeAll, describe, expect, it } from "vitest";
import { openSqlJs } from "./sqljs";
import { setSql } from "./sql";
import { migrate } from "./migrate";
import { localClient } from "./supabase-client";
import { swapDayExtras } from "@/lib/day-move";

beforeAll(async () => {
  const db = await openSqlJs({ persist: false });
  await migrate(db);
  setSql(db);
});

describe("moving a day", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = localClient as any;
  const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;

  it("swaps added sessions and riding outside between the two days", async () => {
    const ride = "11111111-1111-4111-8111-111111111111";
    await db.from("activities").insert({ id: ride, source: "app", name: "Core", started_at: "2026-12-24T18:00:00Z", duration_seconds: 900 });
    await db.from("plan_extras").insert([
      { id: id(1), day: "2026-12-24", kind: "core", minutes: 15, via: "fitness_plus", position: "after" },
      { id: id(2), day: "2026-12-26", kind: "yoga", minutes: 20, position: "before" },
      { id: id(3), day: "2026-12-24", kind: "strength", minutes: 40, planned_by: "plan" },
      { id: id(4), day: "2026-12-24", kind: "core", minutes: 10, activity_id: ride },
    ]);
    await db.from("outdoor_rides").upsert({ day: "2026-12-24", workout: null }, { onConflict: "user_id,day" });

    await swapDayExtras(db, "2026-12-24", "2026-12-26");

    const { data } = await db.from("plan_extras").select("id, day").order("id");
    expect(Object.fromEntries(data.map((r: { id: string; day: string }) => [r.id, r.day]))).toEqual({
      [id(1)]: "2026-12-26",
      [id(2)]: "2026-12-24",
      [id(3)]: "2026-12-24",
      [id(4)]: "2026-12-24",
    });
    const { data: outdoor } = await db.from("outdoor_rides").select("day");
    expect(outdoor.map((r: { day: string }) => r.day)).toEqual(["2026-12-26"]);
  });
});
