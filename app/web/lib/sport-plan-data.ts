// Keeping the plan's runs and lifts for athletes who don't ride in plan_extras (planned_by "plan"), so
// Today, Plan, Apple Watch and logging treat them like any other session. Each load matches what's stored
// from tomorrow on to what the plan wants now; today's stay as they were once there. Ids come from the
// day, kind and run, so a computer and its phone writing the same session store one row.

import type { Plan } from "./engine/plan";
import { plannedSteps, sportSessions, type PlannedSession, type SportsPicked } from "./engine/sport-plan";
import type { createClient } from "./supabase/server";

type Supabase = Awaited<ReturnType<typeof createClient>>;

const keyOf = (s: { date: string; kind: string; run: string | null }) => `${s.date}|${s.kind}|${s.run ?? ""}`;

/** A stable UUID for a planned session. */
export async function plannedId(s: { date: string; kind: string; run: string | null }): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`lactic-plan-extra|${keyOf(s)}`))).slice(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

let running: Promise<void> = Promise.resolve();

/** Brings the stored plan sessions in line with the plan; one at a time, since several screens load at once. */
export function syncSportPlan(supabase: Supabase, userId: string, plan: Plan, trains: SportsPicked, today: string): Promise<void> {
  running = running.then(() => sync(supabase, userId, plan, trains, today)).catch((e) => console.error(e));
  return running;
}

async function sync(supabase: Supabase, userId: string, plan: Plan, trains: SportsPicked, today: string) {
  const wanted = sportSessions(plan, trains, today);
  const { data, error } = await supabase.from("plan_extras").select("id, day, kind, minutes, steps, activity_id, planned_by").gte("day", today).in("planned_by", ["plan", "removed"]);
  if (error) throw error;
  const stored = (data ?? []).map((r) => ({ ...r, run: r.kind === "run" || r.kind === "hyrox" ? ((r.steps as { id?: string } | null)?.id ?? null) : null }));
  const storedKeys = new Set(stored.map((r) => keyOf({ date: r.day, kind: r.kind, run: r.run })));
  const wantedKeys = new Set(wanted.map(keyOf));
  // Tomorrow on, sessions the plan no longer wants go (unless done); today's stay once there.
  const stale = stored.filter((r) => r.planned_by === "plan" && r.day > today && !r.activity_id && !wantedKeys.has(keyOf({ date: r.day, kind: r.kind, run: r.run })));
  if (stale.length) {
    const { error: e } = await supabase.from("plan_extras").delete().in("id", stale.map((r) => r.id));
    if (e) throw e;
  }
  const todayHas = stored.some((r) => r.day === today);
  const fresh = wanted.filter((s) => !storedKeys.has(keyOf(s)) && (s.date > today || !todayHas));
  if (!fresh.length) return;
  const rows = await Promise.all(fresh.map(async (s: PlannedSession) => {
    const run = plannedSteps(s);
    return {
      id: await plannedId(s),
      user_id: userId,
      day: s.date,
      kind: s.kind,
      minutes: s.minutes,
      position: s.position,
      via: "lactic",
      planned_by: "plan",
      ...(run ? { steps: run } : {}),
    };
  }));
  const { error: e } = await supabase.from("plan_extras").upsert(rows, { onConflict: "id", ignoreDuplicates: true });
  if (e) throw e;
}

