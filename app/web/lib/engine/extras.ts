// Sessions beside a day's ride: a run, a lift, core or yoga, done in Lactic or in Apple Fitness+. A day can hold
// a ride and then any of these, in order; each counts toward the day's load by effort × time
// (all-training.ts), a run by its heart rate targets (run-workouts.ts). Pure, so the plan, Today and the coach all read the same thing.

import { readRoutine, type LiftRoutine } from "./lift-routines";
import { effortStress, sportGroup } from "./all-training";
import { addDays, fitnessSeries } from "./pmc";
import { readHyrox, type HyroxWorkout } from "./hyrox-workouts";
import { readRun, runSeconds, runSteps, runStress, type RunWorkout } from "./run-workouts";

export const EXTRA_KINDS = ["run", "strength", "core", "yoga", "hyrox"] as const;
export type ExtraKind = (typeof EXTRA_KINDS)[number];
export const EXTRA_LABELS: Record<ExtraKind, string> = { run: "Run", strength: "Strength", core: "Core", yoga: "Flexibility", hyrox: "Hyrox" };

/**
 * A typical whole-session effort (1-10) for each kind, used until you rate the session: a gym lift is hard
 * work with rests, core is shorter and steady, yoga is easy on the heart. A run only uses it without a workout.
 */
export const DEFAULT_EFFORT: Record<ExtraKind, number> = { run: 5, strength: 7, core: 6, yoga: 3, hyrox: 8 };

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
  /** The run's steps and targets; null for other kinds. */
  run: RunWorkout | null;
  /** A Hyrox session's runs and stations; null for other kinds. */
  hyrox: HyroxWorkout | null;
  /** The routine picked for a lift or core session (lift-routines.ts); null when it's open. */
  routine: LiftRoutine | null;
  /** Planned stress, an estimate: from a run's heart rate targets, else effort × time. */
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
  steps?: unknown;
}): PlanExtra | null {
  if (!(EXTRA_KINDS as readonly string[]).includes(row.kind) || !(row.minutes > 0)) return null;
  const kind = row.kind as ExtraKind;
  const run = kind === "run" ? readRun(row.steps) : null;
  const hyrox = kind === "hyrox" ? readHyrox(row.steps) : null;
  const routine = kind === "strength" || kind === "core" || kind === "yoga" ? readRoutine(row.steps) : null;
  const effort = row.effort && row.effort >= 1 && row.effort <= 10 ? row.effort : (hyrox?.effort ?? DEFAULT_EFFORT[kind]);
  return {
    id: row.id,
    date: row.day,
    kind,
    minutes: row.minutes,
    effort,
    position: row.position === "before" ? "before" : "after",
    via: row.via === "fitness_plus" ? "fitness_plus" : "lactic",
    note: row.note ?? "",
    run,
    hyrox,
    routine,
    stress: run ? runStress(run) : effortStress(row.minutes * 60, effort),
    activityId: row.activity_id ?? null,
  };
}

/** The sport an extra is stored as when you log it, which all-training.ts groups. */
export const EXTRA_SPORT: Record<ExtraKind, string> = { run: "run", strength: "strength", core: "core", yoga: "yoga", hyrox: "hyrox" };

/** Whether an activity's sport does an extra of this kind. */
export function doesKind(sport: string | null | undefined, kind: ExtraKind): boolean {
  const s = (sport ?? "").toLowerCase();
  if (kind === "run") return sportGroup(s || "other") === "run";
  if (kind === "yoga") return s === "yoga" || s === "pilates" || s === "mobility" || s === "flexibility" || s === "mindandbody";
  if (kind === "core") return s === "core" || s === "coretraining";
  // Watches log a Hyrox session as Hyrox, cross training or HIIT.
  if (kind === "hyrox") return s === "hyrox" || s === "crosstraining" || s === "hiit" || s === "highintensityintervaltraining" || s === "mixedcardio";
  return sportGroup(s) === "strength" && s !== "core";
}

/**
 * Each extra with the activity that did it: its linked one, else the one a watch says was this session
 * (`planId`, whatever day it was done), else an unused activity of its kind that day.
 */
export function matchExtras(
  extras: PlanExtra[],
  activities: { id: string; day: string; sport?: string | null; planId?: string | null }[],
): (PlanExtra & { done: boolean })[] {
  const planned = new Map(activities.flatMap((a) => (a.planId ? [[a.planId.toLowerCase(), a.id] as const] : [])));
  const byPlan = (e: PlanExtra) => planned.get(e.id.toLowerCase());
  const used = new Set(extras.flatMap((e) => [e.activityId, byPlan(e)].filter((id): id is string => Boolean(id))));
  return extras.map((e) => {
    if (e.activityId && activities.some((a) => a.id === e.activityId)) return { ...e, done: true };
    const recorded = byPlan(e);
    if (recorded) return { ...e, activityId: recorded, done: true };
    const match = activities.find((a) => a.day === e.date && !used.has(a.id) && doesKind(a.sport, e.kind));
    if (match) used.add(match.id);
    return { ...e, activityId: match?.id ?? e.activityId, done: Boolean(match) };
  });
}

export type ExtraWarning = "beforeKey" | "hardRunBeforeKey" | "nearRace";
export const EXTRA_WARNINGS: Record<ExtraWarning, string> = {
  beforeKey: "The day before a key ride: heavy legs can cost the intervals.",
  hardRunBeforeKey: "The day before a key ride: a hard or long run can cost the intervals. An easy one is fine.",
  nearRace: "Within 7 days of an A race: lifting now adds soreness, not fitness.",
};

/** A run that leaves tired legs: any work above steady, or an hour and a quarter or longer. */
const hardRun = (run: RunWorkout) => runSeconds(run) >= 75 * 60 || runSteps(run).some((s) => s.kind === "work" && s.effort >= 0.9);

/**
 * Whether a planned lift sits badly: a strength session the day before a key ride, or any strength within 7
 * days before an A event. A hard or long run warns before a key ride too. Core, yoga and easy runs are light enough to go anywhere. A warning, not a rule: you can
 * keep it.
 */
export function extraWarning(extra: Pick<PlanExtra, "date" | "kind"> & { run?: RunWorkout | null }, plan: { date: string; role: string; priority?: string | null }[]): ExtraWarning | null {
  const hard = extra.kind === "run" && extra.run ? hardRun(extra.run) : false;
  if (extra.kind !== "strength" && !hard) return null;
  const next = plan.find((d) => d.date === addDays(extra.date, 1));
  if (next?.role === "key" || next?.role === "test") return hard ? "hardRunBeforeKey" : "beforeKey";
  if (hard) return null;
  const race = plan.find((d) => d.role === "event" && d.priority === "A" && d.date > extra.date && d.date <= addDays(extra.date, 7));
  return race ? "nearRace" : null;
}

/** Extras for one day in order: before the ride first, then after, each in the order added. */
export const dayExtras = <T extends Pick<PlanExtra, "date" | "position">>(extras: T[], date: string): T[] =>
  extras.filter((e) => e.date === date).sort((a, b) => (a.position === b.position ? 0 : a.position === "before" ? -1 : 1));

/**
 * The plan's fitness forecast with the sessions still to do beside its rides added. Fitness and fatigue
 * are running averages of daily stress, so the extras' own curves from zero add straight on.
 */
export function forecastWithExtras<T extends { date: string; fitness: number; fatigue: number; form: number }>(forecast: T[], extras: { date: string; stress: number; done: boolean }[]): T[] {
  if (!forecast.length) return forecast;
  const first = forecast[0].date;
  const stress: Record<string, number> = {};
  for (const e of extras) if (!e.done && e.date >= first) stress[e.date] = (stress[e.date] ?? 0) + e.stress;
  if (!Object.keys(stress).length) return forecast;
  const added = new Map(fitnessSeries(stress, first, forecast[forecast.length - 1].date).map((d) => [d.date, d]));
  return forecast.map((d) => {
    const a = added.get(d.date);
    return a ? { ...d, fitness: d.fitness + a.fitness, fatigue: d.fatigue + a.fatigue, form: d.form + a.form } : d;
  });
}
