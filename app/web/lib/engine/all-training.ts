// Every kind of training on one scale: rides, runs, lifting and anything else, by day and by sport, and
// the weekly basics health guidelines ask for. Pure, so the pages only show what this returns.

import { localDate } from "./activity";
import { addDays } from "./pmc";
import { weekStart } from "./plan";

export type SportGroup = "ride" | "run" | "strength" | "mobility" | "other";
export const SPORT_GROUPS: SportGroup[] = ["ride", "run", "strength", "mobility", "other"];

/** The group for an activity's stored sport. Unknown sports count as other cardio. */
export function sportGroup(sport: string | null | undefined): SportGroup {
  const s = (sport ?? "ride").toLowerCase();
  if (s === "ride" || s === "virtualride" || s === "cycling" || s === "ebike") return "ride";
  if (s === "run" || s === "trailrun" || s === "virtualrun" || s === "running") return "run";
  if (s === "strength" || s === "weighttraining" || s === "functionalstrength" || s === "crossfit" || s === "core" || s === "coretraining") return "strength";
  if (s === "yoga" || s === "pilates" || s === "mobility" || s === "flexibility" || s === "mindandbody") return "mobility";
  return "other";
}

/**
 * Training stress for a session from its effort (session RPE, Foster 2001): hours × (effort/10)² × 100.
 * The same shape as heart rate stress, with effort/10 in place of the intensity factor, so an hour at
 * effort 10 is 100 like an hour at threshold. An estimate: session RPE is a validated measure of lifting
 * load, but its exchange rate with power-based stress is ours.
 */
export function effortStress(durationSeconds: number, effort: number): number {
  const e = Math.min(10, Math.max(0, effort)) / 10;
  return Math.round((Math.max(0, durationSeconds) / 3600) * e * e * 100 * 10) / 10;
}

export interface SportActivity {
  startedAt: Date;
  durationSeconds: number;
  trainingStress: number | null;
  sport?: string | null;
}

export type SportStress = Record<SportGroup, number>;
const zero = (): SportStress => ({ ride: 0, run: 0, strength: 0, mobility: 0, other: 0 });

/** Each day's stress split by sport, by local calendar day. */
export function dailyStressBySport(activities: SportActivity[], timeZone: string): Record<string, SportStress> {
  const days: Record<string, SportStress> = {};
  for (const a of activities) {
    if (!a.trainingStress) continue;
    const day = localDate(a.startedAt, timeZone);
    (days[day] ??= zero())[sportGroup(a.sport)] += a.trainingStress;
  }
  return days;
}

export interface WeekLoad {
  /** Monday, YYYY-MM-DD. */
  start: string;
  stress: SportStress;
  seconds: SportStress;
}

/** Weekly stress and time by sport for the Mondays from `from`'s week through `through`'s. */
export function weeklyLoadBySport(activities: SportActivity[], timeZone: string, from: string, through: string): WeekLoad[] {
  const weeks = new Map<string, WeekLoad>();
  for (let w = weekStart(from); w <= through; w = addDays(w, 7)) weeks.set(w, { start: w, stress: zero(), seconds: zero() });
  for (const a of activities) {
    const day = localDate(a.startedAt, timeZone);
    const week = weeks.get(weekStart(day));
    if (!week || day < from || day > through) continue;
    const group = sportGroup(a.sport);
    week.stress[group] += a.trainingStress ?? 0;
    week.seconds[group] += a.durationSeconds;
  }
  return [...weeks.values()];
}

/** True when any activity is something other than a ride: the all-training views only matter then. */
export const hasOtherSports = (activities: { sport?: string | null }[]) => activities.some((a) => sportGroup(a.sport) !== "ride");

/**
 * WHO 2020 physical activity guidelines for adults: 150 to 300 minutes of moderate aerobic activity a
 * week (or 75 to 150 vigorous), and muscle-strengthening on 2 or more days. Strong evidence for health
 * and lower all-cause mortality.
 */
export const CARDIO_MINUTES = { min: 150, max: 300 } as const;
export const STRENGTH_DAYS = 2;
/** A core session this long or longer counts as a strength day. */
export const CORE_STRENGTH_SECONDS = 20 * 60;

export interface WeeklyBasics {
  /** Monday of this week. */
  start: string;
  /** Minutes of cardio sessions (rides, runs, other; not yoga) this week, vigorous minutes counted twice. */
  cardioMinutes: number;
  /** Days this week with a strength session (core counts from 20 minutes). */
  strengthDays: number;
  /** Average hours asleep over the last 7 nights with a record, and the nights counted. */
  sleepHours: number | null;
  sleepNights: number;
  sleepNeedHours: number;
}

/**
 * This week's basics. A session counts as vigorous (twice its minutes, as WHO allows) when its stress per
 * hour is at least 60, roughly an intensity factor of 0.77 or harder; easier sessions count once.
 */
export function weeklyBasics(input: {
  activities: SportActivity[];
  timeZone: string;
  today: string;
  /** Hours asleep by night (YYYY-MM-DD of the morning), any range. */
  sleep: { date: string; hours: number }[];
  sleepNeedHours: number;
}): WeeklyBasics {
  const start = weekStart(input.today);
  let cardio = 0;
  const strength = new Set<string>();
  for (const a of input.activities) {
    const day = localDate(a.startedAt, input.timeZone);
    if (day < start || day > input.today) continue;
    const group = sportGroup(a.sport);
    if (group === "strength") {
      const core = (a.sport ?? "").toLowerCase().startsWith("core");
      if (!core || a.durationSeconds >= CORE_STRENGTH_SECONDS) strength.add(day);
      continue;
    }
    // Yoga and mobility count toward load and recovery, not cardio.
    if (group === "mobility") continue;
    const minutes = a.durationSeconds / 60;
    const perHour = a.trainingStress && a.durationSeconds ? a.trainingStress / (a.durationSeconds / 3600) : 0;
    cardio += perHour >= 60 ? minutes * 2 : minutes;
  }
  const since = addDays(input.today, -6);
  const nights = input.sleep.filter((n) => n.date >= since && n.date <= input.today && n.hours > 0);
  return {
    start,
    cardioMinutes: Math.round(cardio),
    strengthDays: strength.size,
    sleepHours: nights.length ? nights.reduce((s, n) => s + n.hours, 0) / nights.length : null,
    sleepNights: nights.length,
    sleepNeedHours: input.sleepNeedHours,
  };
}
