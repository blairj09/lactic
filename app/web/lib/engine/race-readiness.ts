// Ready for the next A or B event? Not one score: a short checklist of what has evidence or plain sense
// behind it. Fitness against your year's best; form on race day if you ride the plan as it is (+5 to +25 is
// the usual coaching target, a rule of thumb); the taper (a 2-week taper that cuts volume about 40 to 60%
// but keeps intensity works best: Bosquet et al. 2007 meta-analysis); your longest ride against the
// event's length; your last strength session (heavy lifting leaves soreness for days, so none in the last
// week); and sleep debt. Pure, so Today only shows what this returns.

import { localDate } from "./activity";
import { sportGroup } from "./all-training";
import { addDays, type FitnessDay } from "./pmc";
import { clock } from "./hyrox";
import { hyroxReadiness, type HyroxResult } from "./hyrox-session";
import { goalMinutes, type Goal, type Phase } from "./plan";

/** Shown this many days before an A or B event. */
export const READINESS_DAYS = 21;
export const RACE_FORM = { min: 5, max: 25 } as const;
/** Strength this close to the event is flagged. */
export const LIFT_CLEAR_DAYS = 7;
/** The longest ride counts from this far back. */
const LONG_RIDE_DAYS = 56;

export type Check = "ok" | "watch" | "info";

export interface ReadinessRow {
  id: "fitness" | "form" | "taper" | "long" | "lift" | "sleep" | "pace" | "weakest" | "simulation";
  label: string;
  value: string;
  note: string;
  check: Check;
}

export interface RaceReadiness {
  goal: Goal;
  daysOut: number;
  rows: ReadinessRow[];
}

export function raceReadiness(input: {
  today: string;
  goals: Goal[];
  /** Fitness through today. */
  series: FitnessDay[];
  /** The plan's forecast from today. */
  forecast: FitnessDay[];
  /** The plan's weeks: their Monday, phase and days. */
  weeks: { start: string; phase: Phase; days: { date: string }[] }[];
  activities: { startedAt: Date; durationSeconds: number; sport?: string | null }[];
  timeZone: string;
  /** Strength sessions, planned or done, by day. */
  liftDays: string[];
  sleepDebtHours: number | null;
  /** Saved Hyrox sessions, newest first, for a Hyrox. */
  hyrox?: HyroxResult[];
}): RaceReadiness | null {
  const { today } = input;
  const goal = input.goals
    .filter((g) => (g.priority === "A" || g.priority === "B") && g.date > today && g.date <= addDays(today, READINESS_DAYS))
    .sort((a, b) => a.date.localeCompare(b.date))[0];
  if (!goal) return null;
  const daysOut = Math.round((Date.parse(`${goal.date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  const rows: ReadinessRow[] = [];

  const now = input.series.at(-1)?.fitness ?? 0;
  const yearAgo = addDays(today, -365);
  const peak = Math.max(now, ...input.series.filter((d) => d.date >= yearAgo).map((d) => d.fitness));
  rows.push({
    id: "fitness",
    label: "Fitness",
    value: String(Math.round(now)),
    note: `Best this year ${Math.round(peak)}`,
    check: now >= peak * 0.9 ? "ok" : "info",
  });

  const raceDay = input.forecast.find((d) => d.date === goal.date);
  if (raceDay) {
    const form = Math.round(raceDay.form);
    rows.push({
      id: "form",
      label: "Form on race day",
      value: form > 0 ? `+${form}` : String(form),
      note: `With the plan as it is. Aim +${RACE_FORM.min} to +${RACE_FORM.max}`,
      check: form >= RACE_FORM.min && form <= RACE_FORM.max ? "ok" : "watch",
    });
  }

  if (goal.priority === "A") {
    const taper = input.weeks.find((w) => w.phase === "taper" && w.days.some((d) => d.date <= goal.date));
    const start = taper?.days[0]?.date ?? null;
    rows.push({
      id: "taper",
      label: "Taper",
      value: !start ? "None planned" : start <= today ? "Under way" : `Starts ${weekday(start)}`,
      note: "Less volume, keep some intensity",
      check: start ? "ok" : "watch",
    });
  }

  if (goal.kind === "hyrox") rows.push(...hyroxRows(goal, input.hyrox ?? [], today));

  const eventSeconds = goalMinutes(goal) * 60;
  const since = addDays(today, -LONG_RIDE_DAYS);
  const longest = Math.max(
    0,
    ...input.activities.filter((a) => sportGroup(a.sport) === "ride" && localDate(a.startedAt, input.timeZone) >= since).map((a) => a.durationSeconds),
  );
  if (eventSeconds >= 2 * 3600) {
    rows.push({
      id: "long",
      label: "Long ride",
      value: `${hours(longest)} of ${hours(eventSeconds)}`,
      note: "Longest in 8 weeks against the event",
      check: longest >= eventSeconds * 0.75 ? "ok" : "watch",
    });
  }

  const lastLift = input.liftDays.filter((d) => d < goal.date && d >= addDays(goal.date, -28)).sort().at(-1);
  if (lastLift) {
    const before = Math.round((Date.parse(`${goal.date}T00:00:00Z`) - Date.parse(`${lastLift}T00:00:00Z`)) / 86_400_000);
    rows.push({
      id: "lift",
      label: "Last strength session",
      value: `${weekday(lastLift)}, ${before} day${before === 1 ? "" : "s"} out`,
      note: `Keep ${LIFT_CLEAR_DAYS}+ days before the race`,
      check: before >= LIFT_CLEAR_DAYS ? "ok" : "watch",
    });
  }

  if (input.sleepDebtHours !== null) {
    rows.push({
      id: "sleep",
      label: "Sleep debt",
      value: input.sleepDebtHours < 0.25 ? "None" : `${hours(input.sleepDebtHours * 3600)}`,
      note: "Bank sleep the week before",
      check: input.sleepDebtHours < 2 ? "ok" : "watch",
    });
  }
  return { goal, daysOut, rows };
}

/** A full simulation this close to a Hyrox counts as recent. */
const SIMULATION_DAYS = 35;

function hyroxRows(goal: Goal, results: HyroxResult[], today: string): ReadinessRow[] {
  const h = hyroxReadiness(goal.goalSeconds ?? null, results);
  const rows: ReadinessRow[] = [];
  if (h.runPace !== null && h.stationSeconds !== null) {
    rows.push({ id: "pace", label: "Goal pace", value: `${clock(h.runPace)} /km`, note: `Stations ${clock(h.stationSeconds)} in all`, check: "info" });
  }
  if (h.weakest) {
    rows.push({ id: "weakest", label: "Weakest last time", value: `${h.weakest.label} +${clock(h.weakest.gap)}`, note: "Practise it tired, straight off a run", check: "watch" });
  }
  const sim = h.lastSimulation;
  rows.push({
    id: "simulation",
    label: "Last simulation",
    value: sim ? `${clock(sim.seconds)} on ${new Date(`${sim.date}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}` : "None yet",
    note: "A full one 2 to 4 weeks out",
    check: sim && sim.date >= addDays(today, -SIMULATION_DAYS) ? "ok" : "watch",
  });
  return rows;
}

const weekday = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });

function hours(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.round((seconds % 3600) / 60);
  return m ? `${h}h ${String(m).padStart(2, "0")}m` : `${h}h`;
}
