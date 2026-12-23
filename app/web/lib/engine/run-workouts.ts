// Run workouts by heart rate: warm-up, repeats and cool-down, each step timed, with a target range as
// a share of the running threshold heart rate. Lactic's own format; a watch gets it translated
// (src/phone/runs.ts sends Apple Watch's). Pure: no browser or Node APIs.

import { hrZones } from "./zones";

export const RUN_STEP_KINDS = ["warmup", "work", "rest", "cooldown"] as const;
export type RunStepKind = (typeof RUN_STEP_KINDS)[number];

export interface RunStep {
  kind: RunStepKind;
  seconds: number;
  /** Heart rate range as shares of threshold. Null for efforts too short for heart rate to follow: run them by feel. */
  target: { low: number; high: number } | null;
  /** Average heart rate expected over the step, as a share of threshold: what planned load counts. */
  effort: number;
  /** What to do, for steps without a target ("Fast and relaxed"). */
  cue?: string;
}

export interface RunBlock {
  repeat: number;
  steps: RunStep[];
}

export interface RunWorkout {
  id: string;
  name: string;
  about: string;
  blocks: RunBlock[];
}

const RANGES = {
  recovery: { low: 0.65, high: 0.78 },
  easy: { low: 0.72, high: 0.83 },
  steady: { low: 0.84, high: 0.9 },
  tempo: { low: 0.88, high: 0.94 },
  threshold: { low: 0.95, high: 1.02 },
} as const;
type Range = keyof typeof RANGES;

const mid = (r: { low: number; high: number }) => (r.low + r.high) / 2;
const at = (kind: RunStepKind, minutes: number, range: Range): RunStep => ({ kind, seconds: Math.round(minutes * 60), target: { ...RANGES[range] }, effort: mid(RANGES[range]) });
const feel = (kind: RunStepKind, seconds: number, effort: number, cue: string): RunStep => ({ kind, seconds, target: null, effort, cue });
const warm = (minutes: number): RunBlock => ({ repeat: 1, steps: [feel("warmup", minutes * 60, 0.7, "Start slow")] });
const cool = (minutes: number): RunBlock => ({ repeat: 1, steps: [feel("cooldown", minutes * 60, 0.7, "Ease off")] });
const once = (...steps: RunStep[]): RunBlock => ({ repeat: 1, steps });

/** Lactic's own run workouts, easiest first. */
export const RUN_LIBRARY: RunWorkout[] = [
  {
    id: "run-walk-30",
    name: "Run and walk",
    about: "Two minutes running, one walking. A gentle start if you're new to running: legs need longer than lungs to adapt.",
    blocks: [warm(5), { repeat: 7, steps: [feel("work", 120, 0.8, "Easy run"), feel("rest", 60, 0.68, "Walk")] }, cool(4)],
  },
  { id: "recovery-20", name: "Recovery run", about: "Very easy, to loosen up.", blocks: [once(at("work", 20, "recovery"))] },
  { id: "easy-30", name: "Easy run", about: "You can talk in full sentences.", blocks: [warm(5), once(at("work", 20, "easy")), cool(5)] },
  { id: "easy-40", name: "Easy run", about: "You can talk in full sentences.", blocks: [warm(5), once(at("work", 30, "easy")), cool(5)] },
  { id: "easy-60", name: "Easy run", about: "You can talk in full sentences.", blocks: [warm(5), once(at("work", 50, "easy")), cool(5)] },
  { id: "long-75", name: "Long run", about: "Easy all the way. Slow down rather than let heart rate climb.", blocks: [warm(5), once(at("work", 65, "easy")), cool(5)] },
  { id: "long-90", name: "Long run", about: "Easy all the way. Slow down rather than let heart rate climb.", blocks: [warm(5), once(at("work", 80, "easy")), cool(5)] },
  { id: "long-120", name: "Long run", about: "Easy all the way. Slow down rather than let heart rate climb. Practise race-day fuel.", blocks: [warm(5), once(at("work", 110, "easy")), cool(5)] },
  { id: "long-150", name: "Long run", about: "Easy all the way. Slow down rather than let heart rate climb. Practise race-day fuel.", blocks: [warm(5), once(at("work", 140, "easy")), cool(5)] },
  {
    id: "strides-35",
    name: "Easy run with strides",
    about: "An easy run, then six 20-second strides: fast, light and never a sprint.",
    blocks: [warm(5), once(at("work", 18, "easy")), { repeat: 6, steps: [feel("work", 20, 0.85, "Fast and relaxed"), feel("rest", 70, 0.78, "Walk or jog")] }, cool(3)],
  },
  {
    id: "hills-40",
    name: "Hill repeats",
    about: "Eight 45-second climbs, strong but controlled. Walk or jog back down.",
    blocks: [warm(12), { repeat: 8, steps: [feel("work", 45, 0.94, "Strong uphill"), feel("rest", 90, 0.82, "Easy back down")] }, cool(10)],
  },
  { id: "progression-45", name: "Progression run", about: "Easy, then steady, then tempo.", blocks: [warm(5), once(at("work", 15, "easy"), at("work", 12, "steady"), at("work", 8, "tempo")), cool(5)] },
  { id: "tempo-40", name: "Tempo 2 × 10", about: "Two comfortably hard tens: a few words at a time.", blocks: [warm(10), { repeat: 2, steps: [at("work", 10, "tempo"), feel("rest", 120, 0.78, "Easy jog")] }, cool(6)] },
  {
    id: "threshold-45",
    name: "Threshold 4 × 5",
    about: "Four fives around threshold. Heart rate takes a minute or two to get there, so don't chase it.",
    blocks: [warm(12), { repeat: 4, steps: [at("work", 5, "threshold"), feel("rest", 90, 0.8, "Easy jog")] }, cool(7)],
  },
];

export const runById = (id: string): RunWorkout | null => RUN_LIBRARY.find((r) => r.id === id) ?? null;

/** Every step in the order it's run, repeats written out. */
export const runSteps = (run: RunWorkout): RunStep[] => run.blocks.flatMap((b) => Array.from({ length: b.repeat }, () => b.steps).flat());

export const runSeconds = (run: RunWorkout): number => runSteps(run).reduce((t, s) => t + s.seconds, 0);

/**
 * Planned stress: hours × (average heart rate ÷ threshold)² × 100, the sum a finished run gets, from
 * the average the steps should come to.
 */
export function runStress(run: RunWorkout): number {
  const seconds = runSeconds(run);
  if (!seconds) return 0;
  const average = runSteps(run).reduce((t, s) => t + s.effort * s.seconds, 0) / seconds;
  return Math.round((seconds / 3600) * average * average * 100 * 10) / 10;
}

export interface Bpm {
  low: number;
  high: number;
}

export const stepBpm = (step: RunStep, thresholdHr: number | null): Bpm | null =>
  step.target && thresholdHr ? { low: Math.round(step.target.low * thresholdHr), high: Math.round(step.target.high * thresholdHr) } : null;

/** The run's main target: its hardest step with a range. Null for runs by feel. */
export function mainStep(run: RunWorkout): RunStep | null {
  return runSteps(run).reduce<RunStep | null>((best, s) => (s.target && (!best || s.effort > best.effort) ? s : best), null);
}

/** "HR 122–141", or what the run goes by without a target or a threshold. */
export function runTargetLabel(run: RunWorkout, thresholdHr: number | null): string {
  const step = mainStep(run);
  if (!step) return "by feel";
  const bpm = stepBpm(step, thresholdHr);
  return bpm ? `HR ${bpm.low}–${bpm.high}` : `${Math.round(step.target!.low * 100)}–${Math.round(step.target!.high * 100)}% of threshold HR`;
}

/** The heart rate zone (1 to 5) a step is expected to sit in. */
export function stepZone(step: RunStep): number {
  // Zones as whole percents of threshold.
  const percent = Math.round(step.effort * 100);
  return hrZones(100).findLast((z) => percent >= z.low)?.zone ?? 1;
}

const MAX_BLOCKS = 40;
const MAX_REPEAT = 50;
const MAX_RUN_SECONDS = 6 * 3600;

/** A stored or received run workout, checked; null if it doesn't hold one. */
export function readRun(raw: unknown): RunWorkout | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.name !== "string" || !r.name.trim() || !Array.isArray(r.blocks) || !r.blocks.length || r.blocks.length > MAX_BLOCKS) return null;
  const share = (v: unknown): v is number => typeof v === "number" && v >= 0.4 && v <= 1.3;
  const blocks: RunBlock[] = [];
  for (const b of r.blocks as Record<string, unknown>[]) {
    const repeat = b?.repeat;
    if (typeof repeat !== "number" || !Number.isInteger(repeat) || repeat < 1 || repeat > MAX_REPEAT || !Array.isArray(b.steps) || !b.steps.length || b.steps.length > MAX_BLOCKS) return null;
    const steps: RunStep[] = [];
    for (const s of b.steps as Record<string, unknown>[]) {
      if (!s || !(RUN_STEP_KINDS as readonly unknown[]).includes(s.kind) || typeof s.seconds !== "number" || !(s.seconds >= 5) || !share(s.effort)) return null;
      const t = s.target as { low?: unknown; high?: unknown } | null | undefined;
      if (t && !(share(t.low) && share(t.high) && t.low < t.high)) return null;
      steps.push({
        kind: s.kind as RunStepKind,
        seconds: Math.round(s.seconds),
        target: t ? { low: t.low as number, high: t.high as number } : null,
        effort: s.effort,
        ...(typeof s.cue === "string" && s.cue ? { cue: s.cue.slice(0, 80) } : {}),
      });
    }
    blocks.push({ repeat, steps });
  }
  const run = { id: typeof r.id === "string" ? r.id : "", name: r.name.trim().slice(0, 80), about: typeof r.about === "string" ? r.about.slice(0, 300) : "", blocks };
  const seconds = runSeconds(run);
  return seconds >= 60 && seconds <= MAX_RUN_SECONDS ? run : null;
}

/** Heart rate takes about this long to catch up with a new step. */
const SETTLE_SECONDS = 60;

/**
 * Share (0 to 1) of a finished run's time in its targets: each step with a target, after the first
 * minute heart rate needs to settle. Null with nothing to compare. `heartRate` has pauses taken out.
 */
export function timeInTarget(run: RunWorkout, heartRate: number[], step: number, thresholdHr: number): number | null {
  let start = 0;
  let counted = 0;
  let inside = 0;
  for (const s of runSteps(run)) {
    const bpm = stepBpm(s, thresholdHr);
    if (bpm) {
      for (let i = Math.ceil((start + SETTLE_SECONDS) / step); (i + 1) * step <= start + s.seconds && i < heartRate.length; i++) {
        if (!heartRate[i]) continue;
        counted++;
        if (heartRate[i] >= bpm.low && heartRate[i] <= bpm.high) inside++;
      }
    }
    start += s.seconds;
  }
  return counted ? inside / counted : null;
}

/** A step as a watch takes it: whole seconds and beats a minute. */
export interface WatchStep {
  seconds: number;
  low?: number;
  high?: number;
  name?: string;
}

/** A run as Apple's Workout app takes one: a warm-up, repeated work and rest, a cool-down. */
export interface WatchRun {
  id: string;
  /** YYYY-MM-DD, the day it shows for. */
  day: string;
  name: string;
  warmup: WatchStep | null;
  blocks: { repeat: number; steps: (WatchStep & { rest: boolean })[] }[];
  cooldown: WatchStep | null;
}

export function watchRun(id: string, day: string, run: RunWorkout, thresholdHr: number | null): WatchRun {
  const step = (s: RunStep): WatchStep => ({ seconds: s.seconds, ...(stepBpm(s, thresholdHr) ?? {}), ...(s.cue ? { name: s.cue } : {}) });
  const lone = (b: RunBlock | undefined, kind: RunStepKind) => (b?.repeat === 1 && b.steps.length === 1 && b.steps[0].kind === kind ? b.steps[0] : null);
  // The watch needs at least one block between the two.
  const warmup = run.blocks.length > 1 ? lone(run.blocks[0], "warmup") : null;
  const rest = warmup ? run.blocks.slice(1) : run.blocks;
  const cooldown = rest.length > 1 ? lone(rest.at(-1), "cooldown") : null;
  return {
    id,
    day,
    name: run.name,
    warmup: warmup && step(warmup),
    blocks: (cooldown ? rest.slice(0, -1) : rest).map((b) => ({ repeat: b.repeat, steps: b.steps.map((s) => ({ ...step(s), rest: s.kind !== "work" })) })),
    cooldown: cooldown && step(cooldown),
  };
}
