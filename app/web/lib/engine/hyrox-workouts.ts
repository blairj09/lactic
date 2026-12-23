// Lactic's own Hyrox sessions: runs and stations in order, as Hyrox races them. Compromised runs (running
// off a station), station work, half and full simulations, and short sharpeners for race week. Each step is
// one split to time. Pure: no browser or Node APIs.

import { HYROX_STATIONS, goalSplits, type HyroxStation } from "./hyrox";

export type HyroxStep =
  | { kind: "warmup" | "cooldown" | "rest"; seconds: number; cue?: string }
  | { kind: "run"; metres: number; cue?: string }
  /** A station by id (hyrox.ts), with metres or reps, less than the race's for a part of it. */
  | { kind: "station"; station: string; amount: number };

export interface HyroxWorkout {
  id: string;
  name: string;
  about: string;
  /** Effort 1-10 it's planned at, for its load until you rate it. */
  effort: number;
  steps: HyroxStep[];
}

const station = (id: string) => HYROX_STATIONS.find((s) => s.id === id)!;
const warm = (minutes = 10): HyroxStep => ({ kind: "warmup", seconds: minutes * 60, cue: "Easy jog, then drills" });
const cool = (minutes = 5): HyroxStep => ({ kind: "cooldown", seconds: minutes * 60, cue: "Walk and easy jog" });
const run = (metres = 1000, cue?: string): HyroxStep => ({ kind: "run", metres, ...(cue ? { cue } : {}) });
const at = (id: string, amount?: number): HyroxStep => ({ kind: "station", station: id, amount: amount ?? station(id).amount });
const rest = (seconds: number): HyroxStep => ({ kind: "rest", seconds });

/** Run then station, for each pair. */
const pairs = (list: [string, number?][], metres = 1000, cue = "Race pace"): HyroxStep[] => list.flatMap(([id, amount]) => [run(metres, cue), at(id, amount)]);

export const HYROX_LIBRARY: HyroxWorkout[] = [
  {
    id: "hyrox-compromised-a",
    name: "Compromised run",
    about: "Run at race pace straight off each station, the way the race makes you.",
    effort: 8,
    steps: [warm(), ...pairs([["ski", 500], ["push"], ["row", 500], ["wallballs", 50]]), cool()],
  },
  {
    id: "hyrox-compromised-b",
    name: "Compromised run",
    about: "Run at race pace straight off each station, the way the race makes you.",
    effort: 8,
    steps: [warm(), ...pairs([["pull"], ["bbj", 40], ["farmers"], ["lunges", 50]]), cool()],
  },
  {
    id: "hyrox-wallball-runs",
    name: "Runs and wall balls",
    about: "Wall balls come last in the race, on tired legs. Hold your run pace after each set.",
    effort: 8,
    steps: [warm(), ...pairs([["wallballs", 25], ["wallballs", 25], ["wallballs", 25], ["wallballs", 25]]), cool()],
  },
  {
    id: "hyrox-stations",
    name: "Station work",
    about: "Every station at half its race volume, with rests: smooth technique, steady breathing.",
    effort: 7,
    steps: [
      warm(),
      ...HYROX_STATIONS.flatMap((s, i) => [at(s.id, s.id === "push" || s.id === "pull" || s.id === "farmers" ? s.amount : Math.round(s.amount / 2)), ...(i < 7 ? [rest(120)] : [])]),
      cool(),
    ],
  },
  {
    id: "hyrox-half-sim",
    name: "Half simulation",
    about: "The first half of the race at goal pace: four runs and stations one to four.",
    effort: 9,
    steps: [warm(), ...pairs(HYROX_STATIONS.slice(0, 4).map((s) => [s.id] as [string]), 1000, "Goal pace"), cool()],
  },
  {
    id: "hyrox-full-sim",
    name: "Full simulation",
    about: "The whole race at goal pace, to rehearse pacing and fuelling. Use lighter weights if you need to.",
    effort: 9,
    steps: [warm(), ...pairs(HYROX_STATIONS.map((s) => [s.id] as [string]), 1000, "Goal pace"), cool()],
  },
  {
    id: "hyrox-taper",
    name: "Compromised run, short",
    about: "Race pace off three stations, less of everything, so you arrive fresh.",
    effort: 7,
    steps: [warm(), ...pairs([["ski", 500], ["push"], ["wallballs", 30]]), cool()],
  },
  {
    id: "hyrox-sharpen",
    name: "Sharpener",
    about: "Short and sharp for race week: stay fresh, keep the feel of race pace.",
    effort: 6,
    steps: [warm(), ...pairs([["wallballs", 15], ["ski", 250], ["wallballs", 15]], 500), cool()],
  },
];

export const hyroxById = (id: string | null | undefined) => HYROX_LIBRARY.find((w) => w.id === id) ?? null;

/** A typical 1:30 race's splits, for how long a step takes when there's no goal time. */
const TYPICAL = goalSplits(90 * 60);

/** About how long a step takes: runs at the pace and stations at the share of a race of `goalSeconds`. */
export function stepSeconds(step: HyroxStep, goalSeconds?: number | null): number {
  const splits = goalSeconds ? goalSplits(goalSeconds) : TYPICAL;
  if (step.kind === "run") return Math.round((splits.runSeconds * step.metres) / 1000);
  if (step.kind === "station") {
    const s = station(step.station);
    const full = splits.stations.find((x) => x.id === s.id)!.seconds;
    // A short way in and out of each station.
    return Math.round((full * step.amount) / s.amount) + 30;
  }
  return step.seconds;
}

export const hyroxSeconds = (w: HyroxWorkout, goalSeconds?: number | null) => w.steps.reduce((t, s) => t + stepSeconds(s, goalSeconds), 0);
export const hyroxMinutes = (w: HyroxWorkout, goalSeconds?: number | null) => Math.round(hyroxSeconds(w, goalSeconds) / 60);

/** What a step asks, as shown: "Run 1 km", "SkiErg 500 m", "Wall balls × 50", "Rest 2 min". */
export function stepLabel(step: HyroxStep): string {
  if (step.kind === "run") return step.metres >= 1000 ? `Run ${step.metres / 1000} km` : `Run ${step.metres} m`;
  if (step.kind === "station") {
    const s: HyroxStation = station(step.station);
    return s.unit === "reps" ? `${s.name} × ${step.amount}` : `${s.name} ${step.amount} m`;
  }
  const minutes = Math.round(step.seconds / 60);
  return step.kind === "rest" ? `Rest ${minutes} min` : step.kind === "warmup" ? `Warm up ${minutes} min` : `Cool down ${minutes} min`;
}

/** The stations a session visits, in order, once each: "SkiErg, Sled push, Row, Wall balls", or "All 8 stations". */
export function stationsOf(w: HyroxWorkout): string {
  const names = [...new Set(w.steps.flatMap((s) => (s.kind === "station" ? [station(s.station).name] : [])))];
  return names.length === HYROX_STATIONS.length ? "All 8 stations" : names.join(", ");
}

/** A stored session (plan_extras.steps) back to a workout, or null if it isn't one. */
export function readHyrox(value: unknown): HyroxWorkout | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Partial<HyroxWorkout>;
  if (typeof v.id !== "string" || typeof v.name !== "string" || !Array.isArray(v.steps)) return null;
  const steps: HyroxStep[] = [];
  for (const s of v.steps as Partial<HyroxStep & { seconds: number; metres: number; station: string; amount: number }>[]) {
    if (s.kind === "run" && Number(s.metres) > 0 && Number(s.metres) <= 10_000) steps.push({ kind: "run", metres: Number(s.metres), ...(typeof s.cue === "string" ? { cue: s.cue.slice(0, 80) } : {}) });
    else if (s.kind === "station" && HYROX_STATIONS.some((x) => x.id === s.station) && Number(s.amount) > 0 && Number(s.amount) <= 2000) steps.push({ kind: "station", station: s.station!, amount: Number(s.amount) });
    else if ((s.kind === "warmup" || s.kind === "cooldown" || s.kind === "rest") && Number(s.seconds) > 0 && Number(s.seconds) <= 3600)
      steps.push({ kind: s.kind, seconds: Number(s.seconds), ...(typeof s.cue === "string" ? { cue: s.cue.slice(0, 80) } : {}) });
    else return null;
  }
  if (!steps.length) return null;
  const effort = Number(v.effort);
  return { id: v.id, name: v.name.slice(0, 80), about: typeof v.about === "string" ? v.about.slice(0, 300) : "", effort: effort >= 1 && effort <= 10 ? effort : 8, steps };
}

/**
 * The Hyrox session for a week of the build, by weeks to the race: the race week sharpens, the week before
 * eases to a short compromised run, two and three weeks out are the full and half simulations, and before
 * that the compromised runs take turns.
 */
export function hyroxSessionFor(weeksOut: number, weekIndex: number): string {
  if (weeksOut <= 0) return "hyrox-sharpen";
  if (weeksOut === 1) return "hyrox-taper";
  if (weeksOut === 2) return "hyrox-full-sim";
  if (weeksOut === 3) return "hyrox-half-sim";
  const turns = ["hyrox-compromised-a", "hyrox-compromised-b", "hyrox-wallball-runs"];
  return turns[((weekIndex % turns.length) + turns.length) % turns.length];
}
