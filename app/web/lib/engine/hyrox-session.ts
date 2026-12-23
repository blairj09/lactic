// A Hyrox session as it's done: one split per step, timed as you tap Done. What's saved with the
// activity, what a goal time asks of each step, and where the time went. Pure: no browser or Node APIs.

import { HYROX_STATIONS } from "./hyrox";
import { readHyrox, stepLabel, stepSeconds, type HyroxStep, type HyroxWorkout } from "./hyrox-workouts";

/** One timed step. */
export interface HyroxSplit {
  /** What it was, as shown: "Run 1 km", "Sled push 50 m". */
  label: string;
  kind: HyroxStep["kind"];
  /** The station's id, for a station. */
  station?: string;
  seconds: number;
}

/** What's kept on the activity (details.hyrox). */
export interface HyroxRecord {
  workout: HyroxWorkout;
  splits: HyroxSplit[];
  /** The goal finish time the targets came from, when there was one. */
  goalSeconds: number | null;
}

/** The splits for the steps done so far, from the seconds each took. */
export function splitsOf(workout: HyroxWorkout, seconds: number[]): HyroxSplit[] {
  return seconds.slice(0, workout.steps.length).map((s, i) => {
    const step = workout.steps[i];
    return { label: stepLabel(step), kind: step.kind, ...(step.kind === "station" ? { station: step.station } : {}), seconds: Math.max(0, Math.round(s)) };
  });
}

/** A stored record back, or null when it isn't one. */
export function readHyroxRecord(value: unknown): HyroxRecord | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Partial<HyroxRecord>;
  const workout = readHyrox(v.workout);
  if (!workout || !Array.isArray(v.splits)) return null;
  const seconds = v.splits.map((s) => Number((s as HyroxSplit)?.seconds));
  if (seconds.some((s) => !(s >= 0 && s <= 4 * 3600))) return null;
  const goal = Number(v.goalSeconds);
  return { workout, splits: splitsOf(workout, seconds), goalSeconds: goal > 0 ? goal : null };
}

export interface SplitRow extends HyroxSplit {
  /** What the goal time asks of this step; null without a goal. */
  target: number | null;
  /** Seconds over (+) or under (-) the target. */
  gap: number | null;
}

export interface HyroxSummary {
  total: number;
  running: number;
  stations: number;
  /** Warm-up, cool-down and rests. */
  other: number;
  rows: SplitRow[];
  /** Runs and stations furthest over their targets, worst first: where the time went. */
  slowest: SplitRow[];
}

/** Totals for runs and stations and each split against the goal, if there is one. */
export function summarize(record: HyroxRecord): HyroxSummary {
  const rows: SplitRow[] = record.splits.map((s, i) => {
    const step = record.workout.steps[i];
    const timed = s.kind === "run" || s.kind === "station";
    const target = record.goalSeconds && timed ? stepSeconds(step, record.goalSeconds) : null;
    return { ...s, target, gap: target === null ? null : s.seconds - target };
  });
  const sum = (kind: (r: SplitRow) => boolean) => rows.filter(kind).reduce((t, r) => t + r.seconds, 0);
  const running = sum((r) => r.kind === "run");
  const stations = sum((r) => r.kind === "station");
  const total = sum(() => true);
  const slowest = rows.filter((r) => r.gap !== null && r.gap > 0).sort((a, b) => b.gap! - a.gap!).slice(0, 3);
  return { total, running, stations, other: total - running - stations, rows, slowest };
}

/** The race itself as a workout: eight runs and stations, nothing else, to log a race or a simulation's splits. */
export const RACE_WORKOUT: HyroxWorkout = {
  id: "hyrox-race",
  name: "Hyrox race",
  about: "Eight 1 km runs, each followed by a station.",
  effort: 10,
  steps: HYROX_STATIONS.flatMap((s): HyroxStep[] => [{ kind: "run", metres: 1000 }, { kind: "station", station: s.id, amount: s.amount }]),
};
