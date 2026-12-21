// Loading the sessions beside each day's ride (plan_extras) with whether each is done and whether it sits
// badly in the plan (engine/extras.ts).

import { localDate } from "./engine/activity";
import { extraWarning, matchExtras, readExtra, type ExtraWarning, type PlanExtra } from "./engine/extras";
import type { Plan } from "./engine/plan";
import type { RunDetails } from "./engine/runs";
import type { createClient } from "./supabase/server";

type Supabase = Awaited<ReturnType<typeof createClient>>;

export type DayExtra = PlanExtra & { done: boolean; warning: ExtraWarning | null };

/** Extras from `from` through `through`, matched to that span's activities. Empty (and logged) if the table isn't there yet. */
export async function loadExtras(supabase: Supabase, from: string, through: string, timeZone: string, plan?: Plan): Promise<DayExtra[]> {
  const { data, error } = await supabase
    .from("plan_extras")
    .select("id, day, kind, minutes, effort, position, via, note, activity_id, steps")
    .gte("day", from)
    .lte("day", through)
    .order("created_at");
  if (error) return (console.error(error), []);
  const extras = data.flatMap((r) => readExtra(r) ?? []);
  if (!extras.length) return [];
  // A day's activities in local time; a day either side covers any time zone.
  const start = new Date(Date.parse(`${from}T00:00:00Z`) - 86_400_000).toISOString();
  const end = new Date(Date.parse(`${through}T00:00:00Z`) + 2 * 86_400_000).toISOString();
  const { data: rows, error: activityError } = await supabase
    .from("activities")
    .select("id, sport, started_at, details")
    .is("duplicate_of", null)
    .gte("started_at", start)
    .lt("started_at", end);
  if (activityError) console.error(activityError);
  const activities = (rows ?? []).map((a) => ({ id: a.id, sport: a.sport, planId: (a.details as RunDetails | null)?.planId ?? null, day: localDate(new Date(a.started_at), timeZone) }));
  const days = plan?.weeks.flatMap((w) => w.days).map((d) => ({ date: d.date, role: d.role, priority: d.goal?.priority ?? null })) ?? [];
  return matchExtras(extras, activities).map((e) => ({ ...e, warning: e.done ? null : extraWarning(e, days) }));
}
