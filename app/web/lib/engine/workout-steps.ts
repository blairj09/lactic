// A workout written as steps: how the coach (or an AI app) describes a new one. Steps are lengths and
// % of FTP, with repeats; this checks them and lays them out as a workout. Everything about the result
// (length, stress, zone, level) is worked out from it elsewhere in the engine, never taken from the writer.

import { formatTime } from "../format";
import { MAX_NAME, MAX_SEGMENT, MAX_SEGMENTS, MAX_TARGET, MAX_WORKOUT, MIN_SEGMENT } from "./workout-edit";
import { ramp, steady, workoutDuration, type Segment, type Workout } from "./workout";
import { EFFORT_FROM } from "./segment-roles";

export type WorkoutStep =
  | { seconds: number; percent: number; all_out?: boolean }
  | { seconds: number; from_percent: number; to_percent: number }
  | { seconds: number; free_ride: true }
  | { repeat: number; steps: WorkoutStep[] };

/** Repeats inside repeats: sets of efforts, and one more. */
const MAX_DEPTH = 3;
const MAX_REPEAT = 50;
const MAX_PERCENT = MAX_TARGET * 100;
/** The shortest workout worth saving. */
const MIN_WORKOUT = 5 * 60;

const isObject = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === "object" && !Array.isArray(v);

/** Steps from untrusted JSON, or an error that says which one is wrong and why. */
export function readSteps(raw: unknown, where = "steps", depth = 1): WorkoutStep[] {
  if (!Array.isArray(raw) || !raw.length) throw new Error(`${where} should be a list of at least one step`);
  if (raw.length > MAX_SEGMENTS) throw new Error(`${where} has too many steps; at most ${MAX_SEGMENTS}`);
  return raw.map((s: unknown, i): WorkoutStep => {
    const at = `${where}[${i}]`;
    if (!isObject(s)) throw new Error(`${at} should be a step`);
    if (s.repeat !== undefined) {
      if (depth >= MAX_DEPTH) throw new Error(`${at}: repeats can nest at most ${MAX_DEPTH - 1} deep`);
      const n = s.repeat;
      if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > MAX_REPEAT) throw new Error(`${at}: repeat should be a whole number, 1 to ${MAX_REPEAT}`);
      return { repeat: n, steps: readSteps(s.steps, `${at}.steps`, depth + 1) };
    }
    const seconds = s.seconds;
    if (typeof seconds !== "number" || !(seconds >= MIN_SEGMENT && seconds <= MAX_SEGMENT)) throw new Error(`${at}: seconds should be ${MIN_SEGMENT} to ${MAX_SEGMENT}`);
    const length = Math.round(seconds);
    const percent = (key: string) => {
      const v = s[key];
      if (typeof v !== "number" || !(v >= 0 && v <= MAX_PERCENT)) throw new Error(`${at}: ${key} should be % of FTP, 0 to ${MAX_PERCENT}`);
      // 0.9 meant as 90%: a target this low is never a real one.
      if (v > 0 && v <= MAX_TARGET) throw new Error(`${at}: ${key} is % of FTP, so 90 for 90%, not 0.9`);
      return Math.round(v * 10) / 10;
    };
    if (s.free_ride === true) return { seconds: length, free_ride: true };
    if (s.from_percent !== undefined || s.to_percent !== undefined) return { seconds: length, from_percent: percent("from_percent"), to_percent: percent("to_percent") };
    return { seconds: length, percent: percent("percent"), ...(s.all_out === true ? { all_out: true } : {}) };
  });
}

const fraction = (percent: number) => Math.round(percent * 10) / 1000;

function* lay(steps: WorkoutStep[]): Generator<Segment> {
  for (const s of steps) {
    if ("repeat" in s) for (let i = 0; i < s.repeat; i++) yield* lay(s.steps);
    else if ("free_ride" in s) yield { kind: "freeRide", duration: s.seconds };
    else if ("from_percent" in s) yield ramp(s.seconds, fraction(s.from_percent), fraction(s.to_percent));
    else yield s.all_out ? { ...steady(s.seconds, fraction(s.percent)), allOut: true } : steady(s.seconds, fraction(s.percent));
  }
}

/** The workout the steps make, or an error the writer can act on. */
export function workoutFromSteps(name: string, steps: WorkoutStep[]): Workout {
  const clean = name.trim().replace(/\s+/g, " ");
  if (!clean || clean.length > MAX_NAME) throw new Error(`Give the workout a name of up to ${MAX_NAME} characters`);
  const segments: Segment[] = [];
  for (const s of lay(steps)) {
    if (segments.length >= MAX_SEGMENTS) throw new Error(`That's more than ${MAX_SEGMENTS} intervals; use fewer repeats`);
    segments.push(s);
  }
  const workout = { name: clean, segments };
  const seconds = workoutDuration(workout);
  if (seconds < MIN_WORKOUT) throw new Error(`The whole workout should be at least ${MIN_WORKOUT / 60} minutes; it comes to ${formatTime(seconds)}`);
  if (seconds > MAX_WORKOUT) throw new Error(`The whole workout should be at most ${MAX_WORKOUT / 3600} hours; it comes to ${formatTime(seconds)}`);
  return workout;
}

/** `name`, or "name 2", "name 3"... when it's taken. */
export function freeName(name: string, taken: readonly string[]): string {
  const used = new Set(taken.map((t) => t.toLowerCase()));
  if (!used.has(name.toLowerCase())) return name;
  for (let n = 2; ; n++) {
    const next = `${name.slice(0, MAX_NAME - 4)} ${n}`;
    if (!used.has(next.toLowerCase())) return next;
  }
}

const top = (s: WorkoutStep): number => ("repeat" in s ? Math.max(...s.steps.map(top)) : "percent" in s ? s.percent : "from_percent" in s ? Math.max(s.from_percent, s.to_percent) : 0);
const isEffort = (s: WorkoutStep) => top(s) >= EFFORT_FROM * 100;
const hardSeconds = (s: WorkoutStep): number => ("repeat" in s ? s.repeat * s.steps.reduce((t, x) => t + hardSeconds(x), 0) : isEffort(s) ? s.seconds : 0);

const pct = (v: number) => `${Math.round(v)}%`;

function words(s: WorkoutStep): string {
  if ("repeat" in s) return repeatWords(s);
  const time = formatTime(s.seconds);
  if ("free_ride" in s) return `${time} free ride`;
  if ("from_percent" in s) return `${time} from ${pct(s.from_percent)} to ${pct(s.to_percent)}`;
  if (s.all_out) return `${time} all out`;
  return s.percent <= 60 ? `${time} easy` : `${time} at ${pct(s.percent)}`;
}

function repeatWords({ repeat, steps }: Extract<WorkoutStep, { repeat: number }>): string {
  const efforts = steps.filter(isEffort);
  const [only] = efforts;
  // Sets: a repeat of one block of repeats, with easy riding around it.
  if (efforts.length === 1 && "repeat" in only) return repeat === 1 ? repeatWords(only) : `${repeat} sets of ${repeatWords(only)}`;
  return `${repeat} × ${steps.map(words).join(", ")}`;
}

/** At most this many different blocks are named. */
const NAMED = 3;

/**
 * The workout's work in words: "3 sets of 4 × 0:30 at 140%, 2:00 easy". Blocks much smaller than the
 * biggest one (openers in a warm-up) are left out. Null for a ride with no efforts.
 */
export function mainSet(steps: WorkoutStep[]): string | null {
  const blocks = steps.filter(isEffort);
  if (!blocks.length) return null;
  const biggest = Math.max(...blocks.map(hardSeconds));
  const counted: { text: string; n: number; repeats: boolean }[] = [];
  for (const b of blocks) {
    if (hardSeconds(b) < biggest / 4) continue;
    const text = words(b);
    const same = counted.find((c) => c.text === text);
    if (same) same.n++;
    else counted.push({ text, n: 1, repeats: "repeat" in b });
  }
  const said = counted.slice(0, NAMED).map(({ text, n, repeats }) => (n === 1 ? text : repeats ? `${n} sets of ${text}` : `${n} × ${text}`));
  return [...said, ...(counted.length > NAMED ? ["more"] : [])].join("; ");
}
