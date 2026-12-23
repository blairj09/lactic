// A Hyrox session as it's done: one split per step, timed as you tap Done. What's saved with the
// activity, what a goal time asks of each step, and where the time went. Pure: no browser or Node APIs.

import { localDate } from "./activity";
import { HYROX_STATIONS, goalSplits } from "./hyrox";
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

/** A planned session as Apple Watch gets it: each step's label, kind and target, and the record's start to send back. */
export interface HyroxWatchKit {
  day: string;
  extraId: string;
  name: string;
  steps: { label: string; kind: HyroxStep["kind"]; target: number | null }[];
  /** The workout and goal as JSON; the Watch hands it back with the splits, so they save against the same steps. */
  record: string;
}

export function hyroxWatchKit(workout: HyroxWorkout, extraId: string, day: string, goalSeconds: number | null): HyroxWatchKit {
  return {
    day,
    extraId,
    name: workout.name,
    steps: workout.steps.map((step) => ({
      label: stepLabel(step),
      kind: step.kind,
      target: step.kind === "run" || step.kind === "station" ? (goalSeconds ? stepSeconds(step, goalSeconds) : null) : step.seconds,
    })),
    record: JSON.stringify({ workout, goalSeconds }),
  };
}

/** A session finished on Apple Watch, as the phone saves it; null when it isn't one. */
export interface WatchHyroxDone {
  id: string;
  extraId: string;
  healthId: string | null;
  startedAt: string;
  effort: number;
  record: HyroxRecord;
}

export function readWatchHyroxDone(value: unknown): WatchHyroxDone | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (v.type !== "hyrox" || typeof v.id !== "string" || typeof v.extraId !== "string" || typeof v.startedAt !== "string" || typeof v.record !== "string") return null;
  if (!Array.isArray(v.seconds)) return null;
  let base: { workout?: unknown; goalSeconds?: unknown };
  try {
    base = JSON.parse(v.record) as typeof base;
  } catch {
    return null;
  }
  const workout = readHyrox(base?.workout);
  if (!workout) return null;
  const record = readHyroxRecord({ workout, goalSeconds: base.goalSeconds, splits: v.seconds.map((seconds) => ({ seconds })) });
  if (!record || !record.splits.length) return null;
  const effort = Math.round(Number(v.effort));
  return {
    id: v.id,
    extraId: v.extraId,
    healthId: typeof v.healthId === "string" ? v.healthId : null,
    startedAt: v.startedAt,
    effort: effort >= 1 && effort <= 10 ? effort : workout.effort,
    record,
  };
}

/** A saved Hyrox session, newest first where a list of them is passed. */
export interface HyroxResult {
  date: string;
  name: string;
  record: HyroxRecord;
}

/** Workouts that rehearse the race: a simulation, or the race itself. */
const SIMULATIONS = new Set(["hyrox-half-sim", "hyrox-full-sim", RACE_WORKOUT.id]);

export interface HyroxReadiness {
  /** What the goal time asks: seconds per 1 km run and on the eight stations; null without a goal. */
  runPace: number | null;
  stationSeconds: number | null;
  /** The station furthest over its target in the latest session timed against a goal. */
  weakest: { label: string; gap: number; date: string } | null;
  lastSimulation: { date: string; name: string; seconds: number } | null;
}

/** Before a Hyrox: the goal's pace, the station that cost most last time, and the last simulation. */
export function hyroxReadiness(goalSeconds: number | null, results: HyroxResult[]): HyroxReadiness {
  const splits = goalSeconds ? goalSplits(goalSeconds) : null;
  let weakest: HyroxReadiness["weakest"] = null;
  for (const r of results) {
    if (!r.record.goalSeconds) continue;
    const worst = summarize(r.record)
      .rows.filter((row) => row.kind === "station" && row.gap !== null && row.gap > 0)
      .sort((a, b) => b.gap! - a.gap!)[0];
    if (worst) weakest = { label: HYROX_STATIONS.find((s) => s.id === worst.station)?.name ?? worst.label, gap: worst.gap!, date: r.date };
    break;
  }
  const sim = results.find((r) => SIMULATIONS.has(r.record.workout.id));
  return {
    runPace: splits?.runSeconds ?? null,
    stationSeconds: splits?.stationSeconds ?? null,
    weakest,
    lastSimulation: sim ? { date: sim.date, name: sim.name, seconds: summarize(sim.record).total } : null,
  };
}

/** Saved Hyrox activities as results, newest first, leaving out any without readable splits. */
export function hyroxResults(activities: { startedAt: Date; name: string | null; details?: unknown }[], timeZone: string): HyroxResult[] {
  return activities
    .flatMap((a) => {
      const record = readHyroxRecord((a.details as { hyrox?: unknown } | null | undefined)?.hyrox);
      return record ? [{ date: localDate(a.startedAt, timeZone), name: a.name ?? record.workout.name, record, at: a.startedAt.getTime() }] : [];
    })
    .sort((a, b) => b.at - a.at)
    .map(({ at: _, ...r }) => r);
}
