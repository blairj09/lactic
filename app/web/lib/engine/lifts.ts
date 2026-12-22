// Strength sessions set by set: the exercises, what you lifted last time, estimated one-rep maxes and
// bests, volume and sets per muscle. Pure: no browser or Node APIs.

export const MUSCLES = ["Quads", "Hamstrings", "Glutes", "Calves", "Chest", "Back", "Shoulders", "Biceps", "Triceps", "Core"] as const;
export type Muscle = (typeof MUSCLES)[number];

export interface Exercise {
  name: string;
  /** The muscles it mainly works; a set counts once toward each. */
  muscles: Muscle[];
}

/** Common lifts for riders and runners. Any other name works too; it just has no muscles. */
export const EXERCISES: Exercise[] = [
  { name: "Back squat", muscles: ["Quads", "Glutes"] },
  { name: "Front squat", muscles: ["Quads", "Glutes"] },
  { name: "Goblet squat", muscles: ["Quads", "Glutes"] },
  { name: "Bulgarian split squat", muscles: ["Quads", "Glutes"] },
  { name: "Lunge", muscles: ["Quads", "Glutes"] },
  { name: "Step-up", muscles: ["Quads", "Glutes"] },
  { name: "Leg press", muscles: ["Quads", "Glutes"] },
  { name: "Leg extension", muscles: ["Quads"] },
  { name: "Deadlift", muscles: ["Hamstrings", "Glutes", "Back"] },
  { name: "Trap bar deadlift", muscles: ["Quads", "Glutes", "Hamstrings"] },
  { name: "Romanian deadlift", muscles: ["Hamstrings", "Glutes"] },
  { name: "Single-leg Romanian deadlift", muscles: ["Hamstrings", "Glutes"] },
  { name: "Hip thrust", muscles: ["Glutes"] },
  { name: "Glute bridge", muscles: ["Glutes"] },
  { name: "Leg curl", muscles: ["Hamstrings"] },
  { name: "Nordic curl", muscles: ["Hamstrings"] },
  { name: "Calf raise", muscles: ["Calves"] },
  { name: "Bench press", muscles: ["Chest", "Triceps"] },
  { name: "Dumbbell bench press", muscles: ["Chest", "Triceps"] },
  { name: "Incline bench press", muscles: ["Chest", "Shoulders"] },
  { name: "Push-up", muscles: ["Chest", "Triceps"] },
  { name: "Dip", muscles: ["Chest", "Triceps"] },
  { name: "Overhead press", muscles: ["Shoulders", "Triceps"] },
  { name: "Dumbbell shoulder press", muscles: ["Shoulders", "Triceps"] },
  { name: "Lateral raise", muscles: ["Shoulders"] },
  { name: "Face pull", muscles: ["Shoulders", "Back"] },
  { name: "Pull-up", muscles: ["Back", "Biceps"] },
  { name: "Chin-up", muscles: ["Back", "Biceps"] },
  { name: "Lat pulldown", muscles: ["Back", "Biceps"] },
  { name: "Barbell row", muscles: ["Back", "Biceps"] },
  { name: "Dumbbell row", muscles: ["Back", "Biceps"] },
  { name: "Seated cable row", muscles: ["Back", "Biceps"] },
  { name: "Biceps curl", muscles: ["Biceps"] },
  { name: "Triceps pushdown", muscles: ["Triceps"] },
  { name: "Kettlebell swing", muscles: ["Glutes", "Hamstrings"] },
  { name: "Farmer's carry", muscles: ["Back", "Core"] },
  { name: "Plank", muscles: ["Core"] },
  { name: "Side plank", muscles: ["Core"] },
  { name: "Dead bug", muscles: ["Core"] },
  { name: "Bird dog", muscles: ["Core"] },
  { name: "Pallof press", muscles: ["Core"] },
  { name: "Hanging leg raise", muscles: ["Core"] },
  { name: "Ab wheel rollout", muscles: ["Core"] },
  { name: "Russian twist", muscles: ["Core"] },
];

const BY_NAME = new Map(EXERCISES.map((e) => [e.name.toLowerCase(), e]));

/** The muscles an exercise works; none for a name Lactic doesn't know. */
export const musclesOf = (name: string): Muscle[] => BY_NAME.get(name.trim().toLowerCase())?.muscles ?? [];

/** One set: kg 0 is bodyweight. */
export interface LiftSet {
  exercise: string;
  kg: number;
  reps: number;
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

/** Sets × reps × kg. Bodyweight sets add nothing. */
export const volume = (sets: LiftSet[]) => Math.round(sets.reduce((t, x) => t + Math.max(0, x.kg) * Math.max(0, x.reps), 0));

/** Sets per muscle, most first; an exercise Lactic doesn't know counts toward none. */
export function setsByMuscle(sets: LiftSet[]): { muscle: Muscle; sets: number }[] {
  const count = new Map<Muscle, number>();
  for (const x of sets) for (const m of musclesOf(x.exercise)) count.set(m, (count.get(m) ?? 0) + 1);
  return MUSCLES.flatMap((m) => (count.get(m) ? [{ muscle: m, sets: count.get(m)! }] : [])).sort((a, b) => b.sets - a.sets);
}

/** A tidy set from what was typed, or null when it isn't one. */
export function readSet(raw: unknown): LiftSet | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const exercise = typeof r.exercise === "string" ? r.exercise.trim().slice(0, 60) : "";
  const kg = Number(r.kg);
  const reps = Number(r.reps);
  if (!exercise || !Number.isFinite(kg) || kg < 0 || kg > 1000 || !Number.isInteger(reps) || reps < 1 || reps > 200) return null;
  return { exercise, kg: Math.round(kg * 100) / 100, reps };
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
  last: { kg: number; reps: number }[];
  /** Best estimated one-rep max before today, if any. */
  best: number | null;
  /** prWeights(best). */
  pr: (number | null)[];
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
}

const KIT_MAX = 60;

export function watchLiftKit(history: PastLift[], planned: WatchLiftKit["planned"], day: string): WatchLiftKit {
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
    exercises: names.map((name) => {
      const best = before.get(name.toLowerCase()) ?? null;
      return { name, last: previousSets(history, name).map(({ kg, reps }) => ({ kg, reps })), best, pr: prWeights(best) };
    }),
  };
}
