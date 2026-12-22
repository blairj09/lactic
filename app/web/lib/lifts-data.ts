// Strength sessions logged set by set (lift_sets), as the engine's PastLift list.

import type { PastLift, LiftSet } from "./engine/lifts";
import type { createClient } from "./supabase/server";

type Supabase = Awaited<ReturnType<typeof createClient>>;

interface SetRow {
  activity_id: string;
  exercise: string;
  position: number;
  kg: number | string;
  reps: number;
  seconds: number | null;
  metres: number | string | null;
}

/** Logged sessions, oldest first, from `since` on; `before` leaves out one session and anything after it. */
export async function loadLiftHistory(supabase: Supabase, options: { since?: Date; before?: Date } = {}): Promise<(PastLift & { activityId: string })[]> {
  let query = supabase.from("activities").select("id, started_at").eq("stress_method", "effort");
  if (options.since) query = query.gte("started_at", options.since.toISOString());
  if (options.before) query = query.lt("started_at", options.before.toISOString());
  const { data: sessions, error } = await query;
  if (error) throw error;
  const list = (sessions ?? []) as { id: string; started_at: string }[];
  if (!list.length) return [];
  const sets = await loadSets(supabase, list.map((s) => s.id));
  return list
    .map((s) => ({ activityId: s.id, at: new Date(s.started_at).toISOString(), sets: sets.get(s.id) ?? [] }))
    .filter((s) => s.sets.length)
    .sort((a, b) => a.at.localeCompare(b.at));
}

/** Each session's sets, in the order they were done. */
export async function loadSets(supabase: Supabase, activityIds: string[]): Promise<Map<string, LiftSet[]>> {
  const out = new Map<string, LiftSet[]>();
  for (let i = 0; i < activityIds.length; i += 200) {
    const { data, error } = await supabase.from("lift_sets").select("activity_id, exercise, position, kg, reps, seconds, metres").in("activity_id", activityIds.slice(i, i + 200));
    if (error) throw error;
    for (const r of ((data ?? []) as SetRow[]).sort((a, b) => a.position - b.position)) {
      const list = out.get(r.activity_id) ?? [];
      list.push({ exercise: r.exercise, kg: Number(r.kg), reps: r.reps, ...(r.seconds ? { seconds: Number(r.seconds) } : {}), ...(r.metres ? { metres: Number(r.metres) } : {}) });
      out.set(r.activity_id, list);
    }
  }
  return out;
}
