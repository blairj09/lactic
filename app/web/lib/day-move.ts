// What goes with a day's session when it moves to another day: riding outside, and the sessions added beside
// it (a run, lift, core or yoga, by hand or by the coach). The plan's own runs and lifts follow the plan's
// days by themselves (sport-plan-data.ts), and a session already done stays on the day it was done.

import type { createClient } from "./supabase/server";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** Swaps what sits beside the sessions on days `a` and `b`. */
export async function swapDayExtras(supabase: Supabase, a: string, b: string): Promise<void> {
  await swapOutdoor(supabase, a, b);
  const { data, error } = await supabase.from("plan_extras").select("id, day, activity_id, planned_by").in("day", [a, b]);
  if (error) throw error;
  const now = new Date().toISOString();
  for (const r of data ?? []) {
    if (r.activity_id || r.planned_by) continue;
    const { error: moved } = await supabase.from("plan_extras").update({ day: r.day === a ? b : a, updated_at: now }).eq("id", r.id);
    if (moved) throw moved;
  }
}

async function swapOutdoor(supabase: Supabase, a: string, b: string) {
  const { data, error } = await supabase.from("outdoor_rides").select("day, workout").in("day", [a, b]);
  // Nothing to carry over without the table.
  if (error || data.length === 0) return;
  const { error: removed } = await supabase.from("outdoor_rides").delete().in("day", [a, b]);
  if (removed) throw removed;
  const { error: added } = await supabase.from("outdoor_rides").insert(data.map((r) => ({ day: r.day === a ? b : a, workout: r.workout })));
  if (added) throw added;
}
