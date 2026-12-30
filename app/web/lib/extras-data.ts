// Loading the sessions beside each day's ride (plan_extras) with whether each is done and whether it sits
// badly in the plan (engine/extras.ts).

import { localDate } from "./engine/activity";
import { doesKind, extraWarning, matchExtras, readExtra, type ExtraWarning, type PlanExtra } from "./engine/extras";
import type { Plan } from "./engine/plan";
import type { RunDetails } from "./engine/runs";
import { RUNNING_OFFERED } from "./sports";
import type { createClient } from "./supabase/server";

type Supabase = Awaited<ReturnType<typeof createClient>>;

export type DayExtra = PlanExtra & { done: boolean; warning: ExtraWarning | null };

/** Extras from `from` through `through`, matched to that span's activities. Empty (and logged) if the table isn't there yet. */
export async function loadExtras(supabase: Supabase, from: string, through: string, timeZone: string, plan?: Plan): Promise<DayExtra[]> {
  const { data, error } = await supabase
    .from("plan_extras")
    .select("id, day, kind, minutes, effort, position, via, note, activity_id, steps, planned_by")
    .gte("day", from)
    .lte("day", through)
    .order("created_at");
  if (error) return (console.error(error), []);
  // Plan sessions the athlete took off stay stored, so the plan doesn't put them back.
  const extras = data.filter((r) => r.planned_by !== "removed").flatMap((r) => readExtra(r) ?? []);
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
  // Runs and Hyrox sessions added by hand or by the coach before running was hidden stay stored, but only
  // show once done (sports.ts).
  const shown = matchExtras(extras, activities).filter((e) => RUNNING_OFFERED || e.done || (e.kind !== "run" && e.kind !== "hyrox"));
  return shown.map((e) => ({ ...e, warning: e.done ? null : extraWarning(e, days) }));
}

/** Days with strength, planned or done, from `from` through `through`: for race readiness. */
export async function loadLiftDays(supabase: Supabase, from: string, through: string, timeZone: string): Promise<string[]> {
  const [planned, done] = await Promise.all([
    supabase.from("plan_extras").select("day, planned_by").eq("kind", "strength").gte("day", from).lte("day", through),
    supabase
      .from("activities")
      .select("sport, started_at")
      .is("duplicate_of", null)
      .gte("started_at", new Date(Date.parse(`${from}T00:00:00Z`) - 86_400_000).toISOString())
      .lt("started_at", new Date(Date.parse(`${through}T00:00:00Z`) + 2 * 86_400_000).toISOString()),
  ]);
  if (planned.error) console.error(planned.error);
  if (done.error) console.error(done.error);
  const days = new Set((planned.data ?? []).filter((r) => r.planned_by !== "removed").map((r) => r.day));
  for (const a of done.data ?? []) if (doesKind(a.sport, "strength")) days.add(localDate(new Date(a.started_at), timeZone));
  return [...days].filter((d) => d >= from && d <= through).sort();
}
