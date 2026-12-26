// Lactic's own starter strength routines: which lifts, how many sets, and reps (or a hold's seconds).
// Weights come from your last time at each lift when you start one. Pure: no browser or Node APIs.

import { isKnownExercise, measureOf, musclesOf, type Muscle } from "./lifts";

export const ROUTINE_GROUPS = ["fullBody", "legs", "upper", "core", "flexibility"] as const;
export type RoutineGroup = (typeof ROUTINE_GROUPS)[number];
export const ROUTINE_GROUP_LABELS: Record<RoutineGroup, string> = { fullBody: "Full body", legs: "Legs", upper: "Upper", core: "Core", flexibility: "Flexibility" };

export interface RoutineLift {
  name: string;
  sets: number;
  /** Reps a set, or a hold's seconds for lifts logged by time. */
  reps?: number;
  seconds?: number;
}

export interface LiftRoutine {
  id: string;
  name: string;
  group: RoutineGroup;
  about: string;
  minutes: number;
  lifts: RoutineLift[];
}

const r = (name: string, sets: number, reps: number): RoutineLift => ({ name, sets, reps });
const hold = (name: string, sets: number, seconds: number): RoutineLift => ({ name, sets, seconds });

/** Starter routines, the plan's usual lift days first. */
export const LIFT_ROUTINES: LiftRoutine[] = [
  {
    id: "full-a",
    name: "Full body A",
    group: "fullBody",
    about: "Squat, push and pull, then core.",
    minutes: 45,
    lifts: [r("Back squat", 3, 5), r("Bench press", 3, 6), r("Barbell row", 3, 8), r("Romanian deadlift", 2, 8), hold("Plank", 3, 45)],
  },
  {
    id: "full-b",
    name: "Full body B",
    group: "fullBody",
    about: "Hinge, press and pull, then single legs.",
    minutes: 45,
    lifts: [r("Deadlift", 3, 5), r("Overhead press", 3, 6), r("Pull-up", 3, 6), r("Bulgarian split squat", 2, 8), hold("Side plank", 2, 30)],
  },
  {
    id: "riders-legs",
    name: "Cyclist's legs",
    group: "legs",
    about: "Single-leg strength and stiff calves for the pedals.",
    minutes: 35,
    lifts: [r("Bulgarian split squat", 3, 8), r("Step-up", 3, 8), r("Single-leg Romanian deadlift", 3, 8), r("Single-leg calf raise", 3, 12)],
  },
  {
    id: "runners-legs",
    name: "Runner's legs",
    group: "legs",
    about: "Hips, hamstrings and calves that hold up over the miles.",
    minutes: 35,
    lifts: [r("Reverse lunge", 3, 8), r("Hip thrust", 3, 10), r("Nordic curl", 3, 5), r("Single-leg calf raise", 3, 15)],
  },
  {
    id: "heavy-legs",
    name: "Heavy legs",
    group: "legs",
    about: "Few reps, long rests. Off-season.",
    minutes: 50,
    lifts: [r("Back squat", 4, 4), r("Trap bar deadlift", 3, 4), r("Leg press", 3, 8), r("Leg curl", 3, 10)],
  },
  {
    id: "upper",
    name: "Upper body",
    group: "upper",
    about: "Push, pull and shoulders that last a long ride on the bars.",
    minutes: 40,
    lifts: [r("Dumbbell bench press", 3, 8), r("Chest-supported row", 3, 10), r("Dumbbell shoulder press", 3, 8), r("Face pull", 3, 15), r("Biceps curl", 2, 12)],
  },
  {
    id: "core-hips",
    name: "Core and hips",
    group: "core",
    about: "A steady trunk on the bike or the road.",
    minutes: 20,
    lifts: [r("Dead bug", 3, 10), hold("Side plank", 3, 30), r("Glute bridge", 3, 12), r("Bird dog", 3, 10)],
  },
  {
    id: "core-quick",
    name: "Quick core",
    group: "core",
    about: "Ten minutes, no kit.",
    minutes: 10,
    lifts: [hold("Plank", 2, 45), hold("Hollow hold", 2, 30), r("Superman", 2, 12)],
  },
];

/**
 * Flexibility sessions: yoga and stretching for the hips, hamstrings and back that riding tightens. Each
 * move is held for its seconds a side; they aren't lifts, so they stay out of the lift logger and muscle map.
 */
export const FLEX_ROUTINES: LiftRoutine[] = [
  {
    id: "flex-post-ride",
    name: "Post-ride stretch",
    group: "flexibility",
    about: "Hips, hamstrings, quads and calves, straight off the bike.",
    minutes: 15,
    lifts: [hold("Kneeling hip flexor stretch", 2, 45), hold("Standing hamstring stretch", 2, 45), hold("Standing quad stretch", 2, 30), hold("Calf stretch", 2, 30), hold("Figure-four stretch", 2, 45)],
  },
  {
    id: "flex-yoga",
    name: "Yoga for cyclists",
    group: "flexibility",
    about: "Hip openers, a long back and open shoulders.",
    minutes: 30,
    lifts: [hold("Cat-cow", 2, 60), hold("Low lunge", 2, 60), hold("Pigeon pose", 2, 90), hold("Downward dog", 3, 45), hold("Thread the needle", 2, 45), hold("Supine twist", 2, 60), hold("Child's pose", 1, 120)],
  },
  {
    id: "flex-reset",
    name: "Desk-and-saddle reset",
    group: "flexibility",
    about: "Ten minutes for the upper back, hip flexors and neck.",
    minutes: 10,
    lifts: [hold("Thoracic opener", 2, 45), hold("Kneeling hip flexor stretch", 2, 45), hold("Doorway chest stretch", 2, 30), hold("Neck side stretch", 2, 30)],
  },
  {
    id: "flex-rest-day",
    name: "Rest day flow",
    group: "flexibility",
    about: "Slow, whole body, for a day off the bike.",
    minutes: 45,
    lifts: [hold("Cat-cow", 2, 60), hold("Low lunge", 2, 75), hold("Lizard pose", 2, 60), hold("Pigeon pose", 2, 120), hold("Downward dog", 3, 60), hold("Seated forward fold", 2, 90), hold("Supine twist", 2, 75), hold("Happy baby", 1, 90), hold("Child's pose", 1, 120)],
  },
];

/** A starter lift or core routine by id (the lift logger opens these). */
export const routineById = (id: string | null | undefined): LiftRoutine | null => LIFT_ROUTINES.find((x) => x.id === id) ?? null;
/** A flexibility routine by id. */
export const flexRoutineById = (id: string | null | undefined): LiftRoutine | null => FLEX_ROUTINES.find((x) => x.id === id) ?? null;

/** The muscles a routine works, most-worked first. */
export function routineMuscles(routine: Pick<LiftRoutine, "lifts">): Muscle[] {
  const sets = new Map<Muscle, number>();
  for (const l of routine.lifts) for (const m of musclesOf(l.name)) sets.set(m, (sets.get(m) ?? 0) + l.sets);
  return [...sets].sort((a, b) => b[1] - a[1]).map(([m]) => m);
}

/** "Back squat 3×5, bench press 3×6, …": the routine in one line. */
export function routineLine(routine: Pick<LiftRoutine, "lifts">): string {
  return routine.lifts.map((l, i) => `${i ? l.name.toLowerCase() : l.name} ${l.sets}×${l.seconds ? `${l.seconds} s` : l.reps}`).join(", ");
}

/** A routine stored on a planned lift (plan_extras.steps), or null when it isn't one. */
export function readRoutine(raw: unknown): LiftRoutine | null {
  if (!raw || typeof raw !== "object") return null;
  const v = raw as Partial<LiftRoutine>;
  if (typeof v.name !== "string" || !Array.isArray(v.lifts)) return null;
  const lifts = v.lifts.flatMap((l): RoutineLift[] => {
    if (!l || typeof l.name !== "string" || !l.name.trim()) return [];
    const sets = Math.round(Number(l.sets));
    if (!(sets >= 1 && sets <= 10)) return [];
    const reps = Number(l.reps);
    const seconds = Number(l.seconds);
    if (seconds > 0 && seconds <= 600) return [{ name: l.name.trim().slice(0, 60), sets, seconds: Math.round(seconds) }];
    if (reps >= 1 && reps <= 100) return [{ name: l.name.trim().slice(0, 60), sets, reps: Math.round(reps) }];
    return [];
  });
  if (!lifts.length) return null;
  const group = (ROUTINE_GROUPS as readonly string[]).includes(v.group as string) ? (v.group as RoutineGroup) : "fullBody";
  const minutes = Math.round(Number(v.minutes));
  return {
    id: typeof v.id === "string" ? v.id.slice(0, 60) : "custom",
    name: v.name.trim().slice(0, 80) || "Strength",
    group,
    about: typeof v.about === "string" ? v.about.slice(0, 200) : "",
    minutes: minutes >= 5 && minutes <= 240 ? minutes : 45,
    lifts,
  };
}

/** Every lift in the starter routines is one the catalog knows, so muscles and measures line up. */
export const unknownRoutineLifts = () => LIFT_ROUTINES.flatMap((x) => x.lifts.filter((l) => !isKnownExercise(l.name) || (l.seconds ? measureOf(l.name) !== "time" : measureOf(l.name) !== "reps")).map((l) => `${x.id}: ${l.name}`));

/** Your last lift as a routine to do again: each exercise's sets in order, at its last reps or hold. */
export function routineFromLift(sets: { exercise: string; reps: number; seconds?: number }[], name: string): LiftRoutine | null {
  const lifts: RoutineLift[] = [];
  for (const s of sets) {
    const last = lifts[lifts.length - 1];
    if (last && last.name.toLowerCase() === s.exercise.trim().toLowerCase()) {
      last.sets = Math.min(10, last.sets + 1);
      continue;
    }
    if (s.seconds && s.seconds > 0) lifts.push({ name: s.exercise.trim(), sets: 1, seconds: Math.round(s.seconds) });
    else if (s.reps > 0) lifts.push({ name: s.exercise.trim(), sets: 1, reps: s.reps });
  }
  if (!lifts.length) return null;
  const minutes = Math.min(120, Math.max(10, Math.round(lifts.reduce((t, l) => t + l.sets, 0) * 2.5 / 5) * 5));
  return { id: "repeat", name, group: "fullBody", about: "", minutes, lifts };
}
