// When a workout Lactic didn't plan (a run, hike, swim or other session the rider recorded) leaves
// tired legs before a key ride, offer to swap that ride with an easier day later in the week. Lactic
// plans riding and adapts to the rest (James, 2026-12-26): it suggests, the rider accepts or keeps the
// plan. Pure: no browser or Node APIs.

import { sportGroup } from "./all-training";
import { checkin } from "./checkin";
import type { Session } from "./library";
import type { DayRole, PlanDay } from "./plan";
import { addDays } from "./pmc";

/** Stress from yesterday's (and earlier today's) other training that counts as hard: about an hour at a steady, hard effort. */
export const HARD_OTHER_STRESS = 50;
/** The setting that keeps the recorded workouts whose suggestion the rider answered, so it isn't offered again. */
export const PLAN_ADJUST_KEPT = "plan.adjust.kept";
/** How far ahead the easier day can be. */
const LOOK_AHEAD_DAYS = 6;
const KEY: DayRole[] = ["key", "test"];

export interface RecordedWorkout {
  id: string;
  /** Local date, YYYY-MM-DD. */
  day: string;
  sport: string | null | undefined;
  name: string | null;
  stress: number | null;
}

export interface AdaptSuggestion {
  /** The recorded workouts behind it. */
  ids: string[];
  /** "run", "hike", "swim"… for the card's words, else "workout". */
  what: string;
  /** Whether it was yesterday's (else earlier today). */
  yesterday: boolean;
  stress: number;
  /** Today, with the key ride. */
  from: PlanDay;
  /** The easier day it swaps with, when the week has one; else today rides `easier` instead. */
  to: PlanDay | null;
  /** Today's ride swapped to endurance, when no later day can take the key ride. */
  easier: Session | null;
}

const WORDS: [RegExp, string][] = [
  [/run/, "run"],
  [/hik/, "hike"],
  [/swim/, "swim"],
  [/walk/, "walk"],
  [/row/, "row"],
  [/ski/, "ski"],
];

/** The word for a sport: "run" for running and trail running, else "workout". */
export function workoutWord(sport: string | null | undefined): string {
  const s = (sport ?? "").toLowerCase();
  return WORDS.find(([re]) => re.test(s))?.[1] ?? "workout";
}

/**
 * The swap to offer today, or null. Only when today is a key ride not yet ridden, yesterday's or earlier
 * today's runs and other non-riding training (lifts, core and flexibility are planned around rides, so
 * they don't count) add up to HARD_OTHER_STRESS or more, and an easy ride later this week can take the
 * key ride without landing it next to another key day (else today swaps to an endurance ride). Kept ones (`kept`, by workout id) aren't offered again.
 */
export function adaptToRecorded({
  today,
  days,
  recorded,
  riddenToday,
  kept = [],
}: {
  today: string;
  /** The plan's days, any range covering today through the next week. */
  days: PlanDay[];
  recorded: RecordedWorkout[];
  riddenToday: boolean;
  kept?: string[];
}): AdaptSuggestion | null {
  if (riddenToday) return null;
  const byDate = new Map(days.map((d) => [d.date, d]));
  const from = byDate.get(today);
  if (!from?.session || !KEY.includes(from.role)) return null;
  const yesterday = addDays(today, -1);
  const other = recorded.filter((r) => (r.day === yesterday || r.day === today) && ["run", "other"].includes(sportGroup(r.sport)) && (r.stress ?? 0) > 0);
  if (!other.length || other.every((r) => kept.includes(r.id))) return null;
  const stress = Math.round(other.reduce((t, r) => t + (r.stress ?? 0), 0));
  if (stress < HARD_OTHER_STRESS) return null;
  const isKey = (date: string) => KEY.includes(byDate.get(date)?.role ?? "rest");
  const top = [...other].sort((a, b) => (b.stress ?? 0) - (a.stress ?? 0))[0];
  const base = { ids: other.map((r) => r.id), what: workoutWord(top.sport), yesterday: other.some((r) => r.day === yesterday), stress, from };
  for (let i = 2; i <= LOOK_AHEAD_DAYS; i++) {
    const date = addDays(today, i);
    const to = byDate.get(date);
    if (!to?.session || to.role !== "easy" || to.goal) continue;
    // After the swap the key ride sits on `date`: not beside another key day.
    if (isKey(addDays(date, -1)) || isKey(addDays(date, 1))) continue;
    return { ...base, to, easier: null };
  }
  // No easy day to trade with (a week of key and rest days): ride today easy instead, as the check-in's "Swap to endurance".
  const easier = checkin({ planned: from.session, recovery: null, form: 0, fitness: 0, feel: 3 }).options.find((o) => o.id === "endurance")?.session;
  return easier ? { ...base, to: null, easier } : null;
}
