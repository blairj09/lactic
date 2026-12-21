// Sessions beside a day's ride: a lift, core or yoga, done in Lactic or in Apple Fitness+. A day can hold
// a ride and then any of these, in order; each counts toward the day's load by effort × time
// (all-training.ts). Pure, so the plan, Today and the coach all read the same thing.

import { effortStress, sportGroup } from "./all-training";
import { addDays } from "./pmc";

export const EXTRA_KINDS = ["strength", "core", "yoga"] as const;
export type ExtraKind = (typeof EXTRA_KINDS)[number];
export const EXTRA_LABELS: Record<ExtraKind, string> = { strength: "Strength", core: "Core", yoga: "Yoga" };

/**
 * A typical whole-session effort (1-10) for each kind, used until you rate the session: a gym lift is hard
 * work with rests, core is shorter and steady, yoga is easy on the heart.
 */
export const DEFAULT_EFFORT: Record<ExtraKind, number> = { strength: 7, core: 6, yoga: 3 };

export type ExtraVia = "lactic" | "fitness_plus";

export interface PlanExtra {
  id: string;
  /** YYYY-MM-DD. */
  date: string;
  kind: ExtraKind;
  minutes: number;
  /** The effort you plan or rated, 1 to 10; the kind's default when unset. */
  effort: number;
  /** Before or after the day's ride. */
  position: "before" | "after";
  via: ExtraVia;
  note: string;
  /** Planned stress, an estimate from effort × time. */
  stress: number;
  /** The activity that did it, once done. */
  activityId: string | null;
}

/** A stored row (plan_extras) to a planned extra, or null if it doesn't hold one. */
export function readExtra(row: {
  id: string;
  day: string;
  kind: string;
  minutes: number;
  effort: number | null;
  position: string;
  via: string;
  note?: string | null;
  activity_id?: string | null;
}): PlanExtra | null {
  if (!(EXTRA_KINDS as readonly string[]).includes(row.kind) || !(row.minutes > 0)) return null;
  const kind = row.kind as ExtraKind;
  const effort = row.effort && row.effort >= 1 && row.effort <= 10 ? row.effort : DEFAULT_EFFORT[kind];
  return {
    id: row.id,
    date: row.day,
    kind,
    minutes: row.minutes,
    effort,
    position: row.position === "before" ? "before" : "after",
    via: row.via === "fitness_plus" ? "fitness_plus" : "lactic",
    note: row.note ?? "",
    stress: effortStress(row.minutes * 60, effort),
    activityId: row.activity_id ?? null,
  };
}

/** The sport an extra is stored as when you log it, which all-training.ts groups. */
export const EXTRA_SPORT: Record<ExtraKind, string> = { strength: "strength", core: "core", yoga: "yoga" };

/** Whether an activity's sport does an extra of this kind. */
export function doesKind(sport: string | null | undefined, kind: ExtraKind): boolean {
  const s = (sport ?? "").toLowerCase();
  if (kind === "yoga") return s === "yoga" || s === "pilates" || s === "mobility" || s === "flexibility" || s === "mindandbody";
  if (kind === "core") return s === "core" || s === "coretraining";
  return sportGroup(s) === "strength" && s !== "core";
}

/** Each extra with the activity that did it: its linked one, else an unused activity of its kind that day. */
export function matchExtras(
  extras: PlanExtra[],
  activities: { id: string; day: string; sport?: string | null }[],
): (PlanExtra & { done: boolean })[] {
  const used = new Set(extras.flatMap((e) => (e.activityId ? [e.activityId] : [])));
  return extras.map((e) => {
    if (e.activityId && activities.some((a) => a.id === e.activityId)) return { ...e, done: true };
    const match = activities.find((a) => a.day === e.date && !used.has(a.id) && doesKind(a.sport, e.kind));
    if (match) used.add(match.id);
    return { ...e, activityId: match?.id ?? e.activityId, done: Boolean(match) };
  });
}

export type ExtraWarning = "beforeKey" | "nearRace";
export const EXTRA_WARNINGS: Record<ExtraWarning, string> = {
  beforeKey: "The day before a key ride: heavy legs can cost the intervals.",
  nearRace: "Within 7 days of an A race: lifting now adds soreness, not fitness.",
};

/**
 * Whether a planned lift sits badly: a strength session the day before a key ride, or any strength within 7
 * days before an A event. Core and yoga are light enough to go anywhere. A warning, not a rule: you can
 * keep it.
 */
export function extraWarning(extra: Pick<PlanExtra, "date" | "kind">, plan: { date: string; role: string; priority?: string | null }[]): ExtraWarning | null {
  if (extra.kind !== "strength") return null;
  const next = plan.find((d) => d.date === addDays(extra.date, 1));
  if (next?.role === "key" || next?.role === "test") return "beforeKey";
  const race = plan.find((d) => d.role === "event" && d.priority === "A" && d.date > extra.date && d.date <= addDays(extra.date, 7));
  return race ? "nearRace" : null;
}

/** Extras for one day in order: before the ride first, then after, each in the order added. */
export const dayExtras = <T extends Pick<PlanExtra, "date" | "position">>(extras: T[], date: string): T[] =>
  extras.filter((e) => e.date === date).sort((a, b) => (a.position === b.position ? 0 : a.position === "before" ? -1 : 1));
