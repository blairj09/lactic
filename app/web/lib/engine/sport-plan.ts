// Plans for athletes who don't ride: the plan's days (easy, long, a harder one, rest, built by plan.ts
// around their week and goal) turned into runs and lifts. Runs come from Lactic's heart rate workouts
// (run-workouts.ts) at the length the day allows; lifts go after easy runs, never the day before a hard
// day or in the week before an A event (extras.ts' rules), and fill the training days of an athlete
// who only lifts. Pure: no browser or Node APIs.

import { extraWarning, type ExtraKind } from "./extras";
import { runById, runSeconds, type RunWorkout } from "./run-workouts";
import { flexRoutineById, routineById, type LiftRoutine } from "./lift-routines";
import { hyroxById, hyroxMinutes, hyroxSessionFor, type HyroxWorkout } from "./hyrox-workouts";
import type { DayRole, GoalKind, Plan, PlanDay } from "./plan";
import { fitnessSeries } from "./pmc";
import { supplementSessions } from "./supplements";

export interface SportsPicked {
  cycling: boolean;
  running: boolean;
  strength: boolean;
  core?: boolean;
  flexibility?: boolean;
  /** Riders' strength, core and flexibility sessions a week (supplements.ts). */
  perWeek?: { strength: number; core: number; flexibility: number };
}

/** A session the plan puts on a day, kept as a plan extra (plan_extras, planned_by "plan"). */
export interface PlannedSession {
  date: string;
  kind: ExtraKind;
  minutes: number;
  /** The workout's id, for runs (run-workouts.ts) and Hyrox sessions (hyrox-workouts.ts). */
  run: string | null;
  /** The routine's id for a lift, core or flexibility session (lift-routines.ts). */
  routine?: string | null;
  position: "before" | "after";
}

/** Lift days a week: WHO's two, and a third for athletes who only lift. */
export const LIFT_DAYS = { withRuns: 2, alone: 3 } as const;

/** The harder runs a key day rotates through, a different one each week. */
const KEY_RUNS = ["progression-45", "tempo-40", "hills-40", "threshold-45"];
/** For a 5K or 10K: more threshold and hills, the speed those races run at. */
const SHORT_RACE_KEY_RUNS = ["threshold-45", "hills-40", "tempo-40", "threshold-45"];
/** For a marathon, trail race or ultra: steady and tempo running, the pace they're held at. */
const LONG_RACE_KEY_RUNS = ["progression-45", "tempo-40", "progression-45", "hills-40"];
const EASY_RUNS = ["easy-60", "easy-40", "easy-30", "recovery-20"];
const LONG_RUNS = ["long-90", "long-75", "easy-60", "easy-40"];
/** Long runs build past 90 minutes only toward a race that long. */
const LONGER_RUNS = ["long-150", "long-120", ...LONG_RUNS];

/** The key runs and long runs a plan uses, from the race it builds to (any, for a run race). */
export function runsFor(target: GoalKind | null | undefined): { key: string[]; long: string[] } {
  if (target === "run5k" || target === "run10k") return { key: SHORT_RACE_KEY_RUNS, long: LONG_RUNS };
  if (target === "marathon" || target === "trailRun" || target === "ultra") return { key: LONG_RACE_KEY_RUNS, long: LONGER_RUNS };
  // Hyrox runs are 1 km at threshold-ish pace between stations: threshold and tempo, long runs to 90 minutes.
  if (target === "hyrox") return { key: SHORT_RACE_KEY_RUNS, long: LONG_RUNS };
  if (target === "halfMarathon") return { key: KEY_RUNS, long: ["long-120", ...LONG_RUNS] };
  return { key: KEY_RUNS, long: LONG_RUNS };
}

const minutesOf = (id: string) => Math.round(runSeconds(runById(id)!) / 60);
/** The first run in `ids` that fits in `minutes`, else the shortest. */
const fitting = (ids: string[], minutes: number) => ids.find((id) => minutesOf(id) <= minutes + 5) ?? ids[ids.length - 1];

/** The day's available minutes: its ride's length (the plan sized it to the day). */
const dayMinutes = (d: PlanDay) => (d.session && Number.isFinite(d.session.duration) ? Math.round(d.session.duration / 60) : 45);

const TRAINING: DayRole[] = ["key", "long", "easy", "openers", "test"];

function weekIndex(date: string) {
  return Math.floor(Date.parse(`${date}T00:00:00Z`) / (7 * 86_400_000));
}

/** The run for a day of the plan, toward a race of kind `target` when it has one. */
export function runFor(role: DayRole, minutes: number, date: string, target?: GoalKind | null): string {
  const runs = runsFor(target);
  if (role === "key") {
    const pick = runs.key[weekIndex(date) % runs.key.length];
    return minutesOf(pick) <= minutes + 5 ? pick : fitting(["strides-35", ...EASY_RUNS], minutes);
  }
  if (role === "long") return fitting(runs.long, minutes);
  if (role === "openers") return fitting(["strides-35", "easy-30"], minutes);
  return fitting(EASY_RUNS, minutes);
}

/** Hard runs a week: the plan's first key day; its other key days become easy runs, so the week is mostly easy. */
export const HARD_RUNS_A_WEEK = 1;

/** Whether the plan builds to a Hyrox: then it's runs, lifts and Hyrox sessions whatever else you train. */
export const hyroxPlan = (plan: Plan) => plan.target?.kind === "hyrox";

/** What the plan's sessions train for: a Hyrox build trains running and strength too. */
const effective = (plan: Plan, trains: SportsPicked): SportsPicked => (hyroxPlan(plan) ? { ...trains, running: true, strength: true } : trains);

/** Each day's role as the athlete trains it: for runners, key days past the week's hard run are easy. */
export function sportRoles(plan: Plan, trains: SportsPicked): Map<string, DayRole> {
  const t = effective(plan, trains);
  const runnerFirst = t.running && (!t.cycling || hyroxPlan(plan));
  const roles = new Map<string, DayRole>();
  for (const week of plan.weeks) {
    let hard = 0;
    for (const d of week.days) {
      const key = d.role === "key" && d.session;
      roles.set(d.date, key && runnerFirst && hard++ >= HARD_RUNS_A_WEEK ? "easy" : d.role);
    }
  }
  return roles;
}

const DAY = 86_400_000;
const near = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) <= DAY;
const gap = (a: PlanDay, b: PlanDay | null) => (b ? Math.abs(Date.parse(a.date) - Date.parse(b.date)) : 0);

/**
 * A Hyrox build's week: which day is the Hyrox session (a compromised run, a simulation near the race),
 * which is station work, and, for riders, which easy days stay rides. The Hyrox session goes on an easy
 * day away from the hard run; station work on another easy day away from both, except in recovery weeks
 * and the last two.
 */
export function hyroxWeek(plan: Plan, trains: SportsPicked, days: PlanDay[], roles: Map<string, DayRole>, recoveryWeek = false) {
  const easy = days.filter((d) => roles.get(d.date) === "easy");
  const hard = days.filter((d) => roles.get(d.date) === "key" || roles.get(d.date) === "long").map((d) => d.date);
  const free = (d: PlanDay, taken: string[]) => !taken.some((t) => near(t, d.date));
  const event = plan.target?.date;
  const weeksOut = event && days.length ? Math.floor((Date.parse(event) - Date.parse(days[0].date)) / (7 * DAY)) : 99;
  const hyroxDay = easy.find((d) => free(d, hard.filter((h) => roles.get(h) === "key"))) ?? easy[0] ?? null;
  const taken = [...hard, ...(hyroxDay ? [hyroxDay.date] : [])];
  // Else the easy day furthest from the Hyrox session, so hard days don't stack up.
  const furthest = easy.filter((d) => d !== hyroxDay).sort((a, b) => gap(b, hyroxDay) - gap(a, hyroxDay))[0] ?? null;
  const stationDay = weeksOut >= 2 && !recoveryWeek ? (easy.find((d) => d !== hyroxDay && free(d, taken)) ?? furthest) : null;
  // Riders keep every other easy day left as a ride: aerobic work without the pounding.
  const rest = easy.filter((d) => d !== hyroxDay && d !== stationDay);
  const rideDays = new Set(trains.cycling ? rest.filter((_, i) => i % 2 === 0).map((d) => d.date) : []);
  const session = hyroxDay ? hyroxSessionFor(weeksOut, weekNumber(days[0].date)) : null;
  return { hyroxDay: hyroxDay?.date ?? null, session, stationDay: stationDay?.date ?? null, rideDays };
}

const weekNumber = (date: string) => Math.floor(Date.parse(`${date}T00:00:00Z`) / (7 * DAY));

/** The ride days a Hyrox build keeps for riders, every week. */
export function hyroxRideDays(plan: Plan, trains: SportsPicked): Set<string> {
  if (!hyroxPlan(plan) || !trains.cycling) return new Set();
  const roles = sportRoles(plan, trains);
  return new Set(plan.weeks.flatMap((w) => [...hyroxWeek(plan, trains, w.days.filter((d) => TRAINING.includes(d.role) && d.session), roles, w.recoveryWeek).rideDays]));
}

/**
 * The sessions for days from `from` on. Riders get the strength, core and flexibility they switched on,
 * around their rides (supplements.ts), unless the plan builds to a Hyrox.
 * Runners get a run on each training day, one of them hard; lifters get lifts on the best days for them;
 * both get lifts after easy runs. A Hyrox build swaps an easy run for a Hyrox session and another for
 * station work, and riders keep some easy days as rides.
 */
export function sportSessions(plan: Plan, picked: SportsPicked, from: string): PlannedSession[] {
  const hyrox = hyroxPlan(plan);
  const trains = effective(plan, picked);
  if (picked.cycling && !hyrox) {
    const w = picked.perWeek;
    return w ? supplementSessions(plan, { strength: picked.strength ? w.strength : 0, core: picked.core ? w.core : 0, flexibility: picked.flexibility ? w.flexibility : 0 }, from) : [];
  }
  if (!(trains.running || trains.strength)) return [];
  const roles = sportRoles(plan, picked);
  const ctx = plan.weeks.flatMap((w) => w.days).map((d) => ({ date: d.date, role: roles.get(d.date)!, priority: d.goal?.priority ?? null }));
  const out: PlannedSession[] = [];
  for (const week of plan.weeks) {
    const days = week.days.filter((d) => TRAINING.includes(d.role) && d.session);
    const role = (d: PlanDay) => roles.get(d.date)!;
    const hx = hyrox ? hyroxWeek(plan, picked, days, roles, week.recoveryWeek) : null;
    const special = new Set([hx?.hyroxDay, hx?.stationDay].filter(Boolean));
    // Lifts go after easy runs first, then on the hard run's day (hard days hard); for lifters alone the
    // lift is the hard day.
    const order = trains.running
      ? [...days.filter((d) => role(d) === "easy"), ...days.filter((d) => role(d) === "key"), ...days.filter((d) => role(d) === "long")]
      : [...days.filter((d) => role(d) === "key" || role(d) === "test"), ...days.filter((d) => role(d) === "long"), ...days.filter((d) => role(d) === "easy")];
    const liftDays = new Set<string>();
    if (trains.strength)
      for (const d of order) {
        if (liftDays.size >= (trains.running ? LIFT_DAYS.withRuns : LIFT_DAYS.alone)) break;
        if (special.has(d.date)) continue;
        if (extraWarning({ date: d.date, kind: "strength" }, ctx)) continue;
        // Not two lift days in a row.
        if ([...liftDays].some((l) => near(l, d.date))) continue;
        liftDays.add(d.date);
      }
    let between = 0;
    for (const d of days) {
      if (d.date < from) continue;
      const minutes = Math.max(20, dayMinutes(d));
      const lift = liftDays.has(d.date) ? [{ date: d.date, kind: "strength" as const, minutes: 40, run: null, position: "after" as const }] : [];
      if (hx && d.date === hx.hyroxDay && hx.session) {
        out.push({ date: d.date, kind: "hyrox", minutes: hyroxMinutes(hyroxById(hx.session)!, plan.target?.goalSeconds), run: hx.session, position: "before" });
      } else if (hx && d.date === hx.stationDay) {
        out.push({ date: d.date, kind: "hyrox", minutes: hyroxMinutes(hyroxById("hyrox-stations")!), run: "hyrox-stations", position: "before" });
      } else if (hx?.rideDays.has(d.date)) {
        out.push(...lift);
      } else if (trains.running) {
        const run = runFor(role(d), minutes, d.date, plan.target?.kind);
        out.push({ date: d.date, kind: "run", minutes: minutesOf(run), run, position: "before" }, ...lift);
      } else if (liftDays.has(d.date)) {
        out.push({ date: d.date, kind: "strength", minutes: minutes >= 60 ? 60 : minutes >= 45 ? 45 : 30, run: null, position: "after" });
      } else {
        // Between lift days: core and yoga, taking turns.
        const yoga = between++ % 2 === 1;
        out.push({ date: d.date, kind: yoga ? "yoga" : "core", minutes: yoga ? 30 : 20, run: null, position: "after" });
      }
    }
  }
  return out;
}

/**
 * The plan without its rides, for athletes who don't ride: the days keep their role (as they train it),
 * their sessions are the extras, and the forecast starts from no training, so the extras' stress adds on
 * (forecastWithExtras) without the rides counted too.
 */
export function withoutRides(plan: Plan, trains: SportsPicked, start: { fitness: number; fatigue: number }): Plan {
  const roles = sportRoles(plan, trains);
  // A Hyrox build keeps some easy rides for riders, with their stress.
  const keep = hyroxRideDays(plan, trains);
  const strip = (d: PlanDay): PlanDay => keep.has(d.date) ? { ...d, role: roles.get(d.date) ?? d.role } : ({
    ...d,
    role: roles.get(d.date) ?? d.role,
    session: null,
    stress: d.role === "event" ? d.stress : 0,
    movedFrom: undefined,
    movedTo: undefined,
    why: undefined,
    course: undefined,
  });
  const weeks = plan.weeks.map((w) => {
    const days = w.days.map(strip);
    return { ...w, days, stress: Math.round(days.reduce((t, d) => t + d.stress, 0)) };
  });
  const events = Object.fromEntries(weeks.flatMap((w) => w.days).filter((d) => d.stress > 0).map((d) => [d.date, d.stress]));
  const forecast = plan.forecast.length
    ? fitnessSeries(events, plan.forecast[0].date, plan.forecast[plan.forecast.length - 1].date, { startingFitness: start.fitness, startingFatigue: start.fatigue })
    : [];
  return { ...plan, weeks, forecast };
}

/** A planned session's run workout, for storing with it. */
export const plannedRun = (s: PlannedSession): RunWorkout | null => (s.run && s.kind === "run" ? runById(s.run) : null);

/** A planned session's steps to store with it: a run's or a Hyrox session's. */
export const plannedSteps = (s: PlannedSession): RunWorkout | HyroxWorkout | LiftRoutine | null =>
  s.kind === "hyrox" ? hyroxById(s.run) : s.routine ? (s.kind === "yoga" ? flexRoutineById(s.routine) : routineById(s.routine)) : plannedRun(s);

/** A week of sessions for athletes who don't ride: how many are done of those planned, their time and stress. */
export function weekSessions(extras: { done: boolean; minutes: number; stress: number }[]): { done: number; planned: number; hours: number; stress: number } {
  return {
    done: extras.filter((e) => e.done).length,
    planned: extras.length,
    hours: Math.round(extras.reduce((t, e) => t + e.minutes, 0) / 6) / 10,
    stress: Math.round(extras.reduce((t, e) => t + e.stress, 0)),
  };
}
