// Strength sessions set by set: the exercises, what you lifted last time, estimated one-rep maxes and
// bests, volume and sets per muscle. Pure: no browser or Node APIs.

export const MUSCLES = ["Quads", "Hamstrings", "Glutes", "Calves", "Chest", "Back", "Shoulders", "Biceps", "Triceps", "Forearms", "Core"] as const;
export type Muscle = (typeof MUSCLES)[number];

/** How a lift's sets are logged: kg × reps, a hold's time, or a carry's distance. */
export type Measure = "reps" | "time" | "distance";
export const MEASURES: readonly Measure[] = ["reps", "time", "distance"];

export interface Exercise {
  name: string;
  /** The muscles it mainly works; a set counts once toward each. */
  muscles: Muscle[];
  /** Reps unless it says. */
  measure?: Measure;
}

/** Common lifts for riders and runners. Any other name works too; it just has no muscles. */
export const EXERCISES: Exercise[] = [
  // Legs and glutes
  { name: "Back squat", muscles: ["Quads", "Glutes"] },
  { name: "Front squat", muscles: ["Quads", "Glutes"] },
  { name: "Goblet squat", muscles: ["Quads", "Glutes"] },
  { name: "Hack squat", muscles: ["Quads", "Glutes"] },
  { name: "Bulgarian split squat", muscles: ["Quads", "Glutes"] },
  { name: "Split squat", muscles: ["Quads", "Glutes"] },
  { name: "Lunge", muscles: ["Quads", "Glutes"] },
  { name: "Reverse lunge", muscles: ["Quads", "Glutes"] },
  { name: "Walking lunge", muscles: ["Quads", "Glutes"] },
  { name: "Lateral lunge", muscles: ["Quads", "Glutes"] },
  { name: "Cossack squat", muscles: ["Quads", "Glutes"] },
  { name: "Step-up", muscles: ["Quads", "Glutes"] },
  { name: "Leg press", muscles: ["Quads", "Glutes"] },
  { name: "Leg extension", muscles: ["Quads"] },
  { name: "Wall sit", measure: "time", muscles: ["Quads"] },
  { name: "Sled push", measure: "distance", muscles: ["Quads", "Glutes", "Calves"] },
  { name: "Sled pull", measure: "distance", muscles: ["Back", "Hamstrings", "Biceps"] },
  { name: "Sandbag lunge", measure: "distance", muscles: ["Quads", "Glutes"] },
  { name: "Burpee broad jump", measure: "distance", muscles: ["Quads", "Glutes", "Chest"] },
  { name: "Wall ball", muscles: ["Quads", "Glutes", "Shoulders"] },
  { name: "Ski erg", measure: "distance", muscles: ["Back", "Triceps", "Core"] },
  { name: "Rowing machine", measure: "distance", muscles: ["Back", "Quads", "Biceps"] },
  { name: "Box jump", muscles: ["Quads", "Glutes", "Calves"] },
  { name: "Deadlift", muscles: ["Hamstrings", "Glutes", "Back"] },
  { name: "Sumo deadlift", muscles: ["Glutes", "Quads", "Hamstrings"] },
  { name: "Trap bar deadlift", muscles: ["Quads", "Glutes", "Hamstrings"] },
  { name: "Romanian deadlift", muscles: ["Hamstrings", "Glutes"] },
  { name: "Single-leg Romanian deadlift", muscles: ["Hamstrings", "Glutes"] },
  { name: "Good morning", muscles: ["Hamstrings", "Glutes", "Back"] },
  { name: "Hip thrust", muscles: ["Glutes"] },
  { name: "Glute bridge", muscles: ["Glutes"] },
  { name: "Single-leg glute bridge", muscles: ["Glutes", "Hamstrings"] },
  { name: "Hip abduction", muscles: ["Glutes"] },
  { name: "Leg curl", muscles: ["Hamstrings"] },
  { name: "Nordic curl", muscles: ["Hamstrings"] },
  { name: "Kettlebell swing", muscles: ["Glutes", "Hamstrings"] },
  { name: "Calf raise", muscles: ["Calves"] },
  { name: "Seated calf raise", muscles: ["Calves"] },
  { name: "Single-leg calf raise", muscles: ["Calves"] },
  // Chest
  { name: "Bench press", muscles: ["Chest", "Triceps"] },
  { name: "Dumbbell bench press", muscles: ["Chest", "Triceps"] },
  { name: "Incline bench press", muscles: ["Chest", "Shoulders"] },
  { name: "Incline dumbbell press", muscles: ["Chest", "Shoulders"] },
  { name: "Dumbbell fly", muscles: ["Chest"] },
  { name: "Cable fly", muscles: ["Chest"] },
  { name: "Push-up", muscles: ["Chest", "Triceps"] },
  { name: "Dip", muscles: ["Chest", "Triceps"] },
  // Shoulders
  { name: "Overhead press", muscles: ["Shoulders", "Triceps"] },
  { name: "Dumbbell shoulder press", muscles: ["Shoulders", "Triceps"] },
  { name: "Arnold press", muscles: ["Shoulders", "Triceps"] },
  { name: "Push press", muscles: ["Shoulders", "Triceps", "Quads"] },
  { name: "Landmine press", muscles: ["Shoulders", "Chest"] },
  { name: "Lateral raise", muscles: ["Shoulders"] },
  { name: "Front raise", muscles: ["Shoulders"] },
  { name: "Rear delt fly", muscles: ["Shoulders", "Back"] },
  { name: "Upright row", muscles: ["Shoulders", "Back"] },
  { name: "Face pull", muscles: ["Shoulders", "Back"] },
  { name: "Band pull-apart", muscles: ["Shoulders", "Back"] },
  // Back
  { name: "Pull-up", muscles: ["Back", "Biceps"] },
  { name: "Chin-up", muscles: ["Back", "Biceps"] },
  { name: "Lat pulldown", muscles: ["Back", "Biceps"] },
  { name: "Straight-arm pulldown", muscles: ["Back"] },
  { name: "Barbell row", muscles: ["Back", "Biceps"] },
  { name: "Dumbbell row", muscles: ["Back", "Biceps"] },
  { name: "Chest-supported row", muscles: ["Back", "Biceps"] },
  { name: "T-bar row", muscles: ["Back", "Biceps"] },
  { name: "Seated cable row", muscles: ["Back", "Biceps"] },
  { name: "Inverted row", muscles: ["Back", "Biceps"] },
  { name: "Rack pull", muscles: ["Back", "Glutes", "Hamstrings"] },
  { name: "Back extension", muscles: ["Back", "Glutes", "Hamstrings"] },
  { name: "Shrug", muscles: ["Back", "Forearms"] },
  // Biceps
  { name: "Biceps curl", muscles: ["Biceps"] },
  { name: "Barbell curl", muscles: ["Biceps"] },
  { name: "EZ-bar curl", muscles: ["Biceps"] },
  { name: "Hammer curl", muscles: ["Biceps", "Forearms"] },
  { name: "Preacher curl", muscles: ["Biceps"] },
  { name: "Incline dumbbell curl", muscles: ["Biceps"] },
  { name: "Concentration curl", muscles: ["Biceps"] },
  { name: "Cable curl", muscles: ["Biceps"] },
  { name: "Spider curl", muscles: ["Biceps"] },
  { name: "Reverse curl", muscles: ["Biceps", "Forearms"] },
  { name: "Zottman curl", muscles: ["Biceps", "Forearms"] },
  // Triceps
  { name: "Triceps pushdown", muscles: ["Triceps"] },
  { name: "Rope pushdown", muscles: ["Triceps"] },
  { name: "Skull crusher", muscles: ["Triceps"] },
  { name: "Overhead triceps extension", muscles: ["Triceps"] },
  { name: "Cable overhead triceps extension", muscles: ["Triceps"] },
  { name: "Close-grip bench press", muscles: ["Triceps", "Chest"] },
  { name: "Diamond push-up", muscles: ["Triceps", "Chest"] },
  { name: "Bench dip", muscles: ["Triceps"] },
  { name: "Triceps kickback", muscles: ["Triceps"] },
  // Forearms and grip
  { name: "Wrist curl", muscles: ["Forearms"] },
  { name: "Reverse wrist curl", muscles: ["Forearms"] },
  { name: "Dead hang", measure: "time", muscles: ["Forearms", "Back"] },
  // Core and carries
  { name: "Plank", measure: "time", muscles: ["Core"] },
  { name: "Side plank", measure: "time", muscles: ["Core"] },
  { name: "Copenhagen plank", measure: "time", muscles: ["Core"] },
  { name: "Hollow hold", measure: "time", muscles: ["Core"] },
  { name: "Dead bug", muscles: ["Core"] },
  { name: "Bird dog", muscles: ["Core", "Back"] },
  { name: "Pallof press", muscles: ["Core"] },
  { name: "Cable woodchop", muscles: ["Core"] },
  { name: "Cable crunch", muscles: ["Core"] },
  { name: "Hanging leg raise", muscles: ["Core"] },
  { name: "Ab wheel rollout", muscles: ["Core"] },
  { name: "Russian twist", muscles: ["Core"] },
  { name: "Superman", muscles: ["Back", "Glutes"] },
  { name: "Farmer's carry", measure: "distance", muscles: ["Back", "Core", "Forearms"] },
  { name: "Suitcase carry", measure: "distance", muscles: ["Core", "Forearms"] },
  { name: "Overhead carry", measure: "distance", muscles: ["Shoulders", "Core"] },
];

const BY_NAME = new Map(EXERCISES.map((e) => [e.name.toLowerCase(), e]));

/** The muscles an exercise works; none for a name Lactic doesn't know. */
export const musclesOf = (name: string): Muscle[] => BY_NAME.get(name.trim().toLowerCase())?.muscles ?? [];

/**
 * One set: kg 0 is bodyweight. A hold has `seconds` and a carry `metres`, with reps 0, so neither
 * adds to volume or a one-rep max.
 */
export interface LiftSet {
  exercise: string;
  kg: number;
  reps: number;
  seconds?: number;
  metres?: number;
}

/** A past session's sets, for last time's numbers and bests. */
export interface PastLift {
  /** ISO instant. */
  at: string;
  sets: LiftSet[];
}

/** Sets past this many reps say little about a one-rep max, so they don't set bests. */
export const E1RM_MAX_REPS = 12;

/**
 * Estimated one-rep max (Epley: kg × (1 + reps / 30)), to compare sets of different reps. Null for
 * bodyweight sets and sets past 12 reps. An estimate, best from sets of 10 reps or fewer.
 */
export function e1rm(kg: number, reps: number): number | null {
  if (!(kg > 0) || !(reps >= 1) || reps > E1RM_MAX_REPS) return null;
  return reps === 1 ? kg : Math.round(kg * (1 + reps / 30) * 10) / 10;
}

/**
 * How an exercise is logged: Lactic's own say for its list, otherwise how the rider last logged it
 * (their Log by choice), otherwise reps.
 */
export function measureOf(name: string, history: PastLift[] = []): Measure {
  const known = BY_NAME.get(name.trim().toLowerCase());
  if (known) return known.measure ?? "reps";
  const last = previousSets(history, name)[0];
  return last ? setMeasure(last) : "reps";
}

/** What a set was logged by. */
export const setMeasure = (x: LiftSet): Measure => (x.seconds ? "time" : x.metres ? "distance" : "reps");

/** True when Lactic's list says how this exercise is logged, so the rider isn't asked. */
export const isKnownExercise = (name: string) => BY_NAME.has(name.trim().toLowerCase());

/** m:ss for a hold. */
export function holdText(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** "1:15", "75" or "1:15.0" typed as a hold: seconds, or null. */
export function readHold(text: string): number | null {
  const t = text.trim();
  const m = /^(\d{1,3}):([0-5]?\d)$/.exec(t);
  const v = m ? Number(m[1]) * 60 + Number(m[2]) : /^\d{1,4}$/.test(t) ? Number(t) : NaN;
  return Number.isInteger(v) && v >= 1 && v <= 3600 ? v : null;
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The sets of an exercise from the last session that had it, in order: "last time" while logging. */
export function previousSets(history: PastLift[], exercise: string): LiftSet[] {
  const sessions = [...history].sort((a, b) => b.at.localeCompare(a.at));
  for (const s of sessions) {
    const sets = s.sets.filter((x) => same(x.exercise, exercise));
    if (sets.length) return sets;
  }
  return [];
}

/** The best estimated one-rep max for each exercise (lower-case name) across past sessions. */
export function bests(history: PastLift[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const s of history) {
    for (const x of s.sets) {
      const v = e1rm(x.kg, x.reps);
      const key = x.exercise.trim().toLowerCase();
      if (v !== null && v > (out.get(key) ?? 0)) out.set(key, v);
    }
  }
  return out;
}

export interface NewBest extends LiftSet {
  e1rm: number;
}

/**
 * Each exercise's best set this session when it beats every earlier session. An exercise done for the
 * first time sets no best: there's nothing to beat yet.
 */
export function newBests(sets: LiftSet[], before: Map<string, number>): NewBest[] {
  const top = new Map<string, NewBest>();
  for (const x of sets) {
    const v = e1rm(x.kg, x.reps);
    const key = x.exercise.trim().toLowerCase();
    if (v === null) continue;
    if (v > (top.get(key)?.e1rm ?? 0)) top.set(key, { ...x, e1rm: v });
  }
  return [...top.entries()].flatMap(([key, best]) => {
    const was = before.get(key);
    return was !== undefined && best.e1rm > was ? [best] : [];
  });
}

/** Which set (by index) is the new best for its exercise, for the PR mark while logging. */
export function bestSetIndexes(sets: LiftSet[], before: Map<string, number>): Set<number> {
  const won = new Set(newBests(sets, before).map((b) => `${b.exercise.trim().toLowerCase()}|${b.kg}|${b.reps}`));
  const out = new Set<number>();
  const marked = new Set<string>();
  sets.forEach((x, i) => {
    const key = `${x.exercise.trim().toLowerCase()}|${x.kg}|${x.reps}`;
    if (won.has(key) && !marked.has(x.exercise.trim().toLowerCase())) {
      out.add(i);
      marked.add(x.exercise.trim().toLowerCase());
    }
  });
  return out;
}

/** Earlier holds of each exercise (lower-case name). */
function earlierHolds(history: PastLift[]): Map<string, { kg: number; seconds: number }[]> {
  const out = new Map<string, { kg: number; seconds: number }[]>();
  for (const s of history)
    for (const x of s.sets) {
      if (!(x.seconds && x.seconds > 0)) continue;
      const key = x.exercise.trim().toLowerCase();
      out.set(key, [...(out.get(key) ?? []), { kg: x.kg, seconds: x.seconds }]);
    }
  return out;
}

/**
 * Each held exercise's longest hold this session when it's longer than every earlier hold at that
 * weight or more. Like other bests, a first time sets none.
 */
export function newHoldBests(sets: LiftSet[], history: PastLift[]): LiftSet[] {
  const before = earlierHolds(history);
  const top = new Map<string, LiftSet>();
  for (const x of sets) {
    if (!(x.seconds && x.seconds > 0)) continue;
    const key = x.exercise.trim().toLowerCase();
    const cur = top.get(key);
    if (!cur || x.seconds > cur.seconds! || (x.seconds === cur.seconds && x.kg > cur.kg)) top.set(key, x);
  }
  return [...top.entries()].flatMap(([key, best]) => {
    const was = before.get(key);
    if (!was?.length) return [];
    return was.filter((w) => w.kg >= best.kg).every((w) => best.seconds! > w.seconds) ? [best] : [];
  });
}

/** Which hold (by index) is a new best, for the PR mark while logging. */
export function holdBestIndexes(sets: LiftSet[], history: PastLift[]): Set<number> {
  const out = new Set<number>();
  for (const b of newHoldBests(sets, history)) {
    const i = sets.findIndex((x) => same(x.exercise, b.exercise) && x.kg === b.kg && x.seconds === b.seconds);
    if (i >= 0) out.add(i);
  }
  return out;
}

/** Sets × reps × kg. Bodyweight sets, holds and carries add nothing. */
export const volume = (sets: LiftSet[]) => Math.round(sets.reduce((t, x) => t + Math.max(0, x.kg) * Math.max(0, x.reps), 0));

/** Sets per muscle, most first; an exercise Lactic doesn't know counts toward none. */
export function setsByMuscle(sets: LiftSet[]): { muscle: Muscle; sets: number }[] {
  const count = new Map<Muscle, number>();
  for (const x of sets) for (const m of musclesOf(x.exercise)) count.set(m, (count.get(m) ?? 0) + 1);
  return MUSCLES.flatMap((m) => (count.get(m) ? [{ muscle: m, sets: count.get(m)! }] : [])).sort((a, b) => b.sets - a.sets);
}

const given = (v: unknown) => v !== undefined && v !== null && v !== "";

/** A tidy set from what was typed, or null when it isn't one: reps, or a hold's seconds, or a carry's metres. */
export function readSet(raw: unknown): LiftSet | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const exercise = typeof r.exercise === "string" ? r.exercise.trim().slice(0, 60) : "";
  const kg = Number(r.kg);
  if (!exercise || !Number.isFinite(kg) || kg < 0 || kg > 1000) return null;
  const tidyKg = Math.round(kg * 100) / 100;
  if (given(r.seconds)) {
    const seconds = Number(r.seconds);
    return Number.isInteger(seconds) && seconds >= 1 && seconds <= 3600 ? { exercise, kg: tidyKg, reps: 0, seconds } : null;
  }
  if (given(r.metres)) {
    const metres = Number(r.metres);
    return Number.isFinite(metres) && metres >= 1 && metres <= 10_000 ? { exercise, kg: tidyKg, reps: 0, metres: Math.round(metres * 10) / 10 } : null;
  }
  const reps = Number(r.reps);
  if (!Number.isInteger(reps) || reps < 1 || reps > 200) return null;
  return { exercise, kg: tidyKg, reps };
}

/** The rest between sets, until changed. */
export const DEFAULT_REST_SECONDS = 120;

/**
 * For each rep count from 1 to 12 (index reps − 1), the lightest weight, on a 0.25 kg grid, whose
 * estimated one-rep max beats `best`: a set at or past it is a new best. Lets the Watch mark a PR
 * without working anything out. All null when there's nothing to beat yet.
 */
export function prWeights(best: number | null): (number | null)[] {
  return Array.from({ length: E1RM_MAX_REPS }, (_, i) => {
    const reps = i + 1;
    if (best === null || !(best > 0)) return null;
    let kg = Math.floor((best / (reps === 1 ? 1 : 1 + reps / 30)) * 4) / 4;
    while ((e1rm(kg, reps) ?? 0) <= best) kg += 0.25;
    return kg;
  });
}

/** An exercise as the Watch gets it: last time's sets and what beats the best. */
export interface WatchLiftExercise {
  name: string;
  measure: Measure;
  last: { kg: number; reps: number; seconds?: number; metres?: number }[];
  /** Best estimated one-rep max before today, if any. */
  best: number | null;
  /** prWeights(best). */
  pr: (number | null)[];
  /** musclesOf(name), for the muscle map on the Watch's Saved screen. */
  muscles: Muscle[];
}

/** What the Watch needs to log a lift on its own, without the phone. */
export interface WatchLiftKit {
  /** The local day it was made for (YYYY-MM-DD). */
  day: string;
  /** Today's planned lift, not done yet. */
  planned: { id: string; name: string; minutes: number } | null;
  /** The exercises a new lift starts with: the last session's, in order. */
  start: string[];
  /** Every exercise the Watch can add: the rider's own, most recent first, then Lactic's list. */
  exercises: WatchLiftExercise[];
  rest: number;
  /** What the Watch shows and steps weights in; sets stay in kg. */
  units: "kg" | "lb";
}

/** Enough for the whole list plus the rider's own names; about 30 KB in the Watch's app context. */
const KIT_MAX = 150;

export function watchLiftKit(history: PastLift[], planned: WatchLiftKit["planned"], day: string, units: WatchLiftKit["units"] = "kg"): WatchLiftKit {
  const sessions = [...history].sort((a, b) => b.at.localeCompare(a.at));
  const before = bests(history);
  const names: string[] = [];
  const seen = new Set<string>();
  const add = (name: string) => {
    const key = name.trim().toLowerCase();
    if (!key || seen.has(key) || names.length >= KIT_MAX) return;
    seen.add(key);
    names.push(name.trim());
  };
  for (const s of sessions) for (const x of s.sets) add(x.exercise);
  for (const e of EXERCISES) add(e.name);
  const start: string[] = [];
  for (const x of sessions[0]?.sets ?? []) if (!start.some((n) => same(n, x.exercise))) start.push(x.exercise.trim());
  return {
    day,
    planned,
    start,
    rest: DEFAULT_REST_SECONDS,
    units,
    exercises: names.map((name) => {
      const best = before.get(name.toLowerCase()) ?? null;
      const last = previousSets(history, name).map(({ kg, reps, seconds, metres }) => ({ kg, reps, ...(seconds ? { seconds } : {}), ...(metres ? { metres } : {}) }));
      return { name, measure: measureOf(name, history), last, best, pr: prWeights(best), muscles: musclesOf(name) };
    }),
  };
}
