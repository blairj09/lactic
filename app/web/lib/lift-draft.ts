// The strength session being logged, kept on the device until Finish. The same draft goes between the
// phone and Apple Watch (src/phone/watch-lift.ts, ios/watch/Lift.swift) as JSON, so either can carry
// on where the other left off: the one changed last wins.

import { DEFAULT_REST_SECONDS, MEASURES, measureOf, previousSets, type Measure, type PastLift } from "./engine/lifts";
import type { LiftRoutine } from "./engine/lift-routines";

export interface DraftSet {
  kg: string;
  reps: string;
  /** A hold's seconds, for an exercise logged by time. */
  seconds?: string;
  /** A carry's metres, for an exercise logged by distance. */
  metres?: string;
  done: boolean;
}
export interface DraftExercise {
  name: string;
  /** How it's logged; reps when missing. */
  measure?: Measure;
  sets: DraftSet[];
}
export interface LiftDraft {
  /** The same on the phone and the Watch. */
  id: string;
  startedAt: string;
  name: string;
  extraId: string | null;
  exercises: DraftExercise[];
  rest: number;
  /** When the running rest ends (ms), if one is running. */
  restEnds: number | null;
  /** When it last changed (ms), on whichever device changed it. */
  updatedAt: number;
}

export const LIFT_DRAFT_KEY = "lactic.lift.draft";
/** Window event when the draft changed on the Watch, or the Watch finished it ({ savedId }) or threw it away ({ discarded }). */
export const LIFT_DRAFT_EVENT = "lactic:lift-draft";

const newId = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

/** A new draft; `routine` fills in its lifts, at last time's weights from `history`. */
export function newDraft(planned: { id: string; name: string } | null, routine?: LiftRoutine | null, history: PastLift[] = []): LiftDraft {
  return {
    id: newId(),
    startedAt: new Date().toISOString(),
    name: routine?.name ?? planned?.name ?? "Strength",
    extraId: planned?.id ?? null,
    exercises: routine ? routineExercises(routine, history) : [],
    rest: DEFAULT_REST_SECONDS,
    restEnds: null,
    updatedAt: Date.now(),
  };
}

/** A routine's lifts as draft exercises: its sets and reps, at the weight you last did each set at. */
export function routineExercises(routine: LiftRoutine, history: PastLift[]): DraftExercise[] {
  return routine.lifts.map((l) => {
    const last = previousSets(history, l.name);
    const measure = l.seconds ? "time" : measureOf(l.name, history);
    return {
      name: l.name,
      ...(measure !== "reps" ? { measure } : {}),
      sets: Array.from({ length: l.sets }, (_, i) => {
        const kg = last[Math.min(i, last.length - 1)]?.kg;
        return { kg: kg ? String(kg) : "", reps: l.reps ? String(l.reps) : "", ...(l.seconds ? { seconds: String(l.seconds) } : {}), done: false };
      }),
    };
  });
}

/** A draft from storage or the Watch, or null when it isn't one. Older drafts get an id. */
export function readDraft(raw: unknown): LiftDraft | null {
  if (!raw || typeof raw !== "object") return null;
  const d = raw as Partial<LiftDraft>;
  if (!Array.isArray(d.exercises) || typeof d.startedAt !== "string" || !Number.isFinite(Date.parse(d.startedAt))) return null;
  const exercises = d.exercises.flatMap((e): DraftExercise[] =>
    e && typeof e.name === "string" && Array.isArray(e.sets)
      ? [
          {
            name: e.name.slice(0, 60),
            ...(MEASURES.includes(e.measure as Measure) ? { measure: e.measure as Measure } : {}),
            sets: e.sets.map((s) => ({
              kg: String(s?.kg ?? ""),
              reps: String(s?.reps ?? ""),
              ...(s?.seconds !== undefined && s?.seconds !== null ? { seconds: String(s.seconds) } : {}),
              ...(s?.metres !== undefined && s?.metres !== null ? { metres: String(s.metres) } : {}),
              done: s?.done === true,
            })),
          },
        ]
      : [],
  );
  return {
    id: typeof d.id === "string" && d.id ? d.id : newId(),
    startedAt: d.startedAt,
    name: typeof d.name === "string" ? d.name.slice(0, 80) : "Strength",
    extraId: typeof d.extraId === "string" ? d.extraId : null,
    exercises,
    rest: typeof d.rest === "number" && d.rest >= 15 && d.rest <= 900 ? d.rest : DEFAULT_REST_SECONDS,
    restEnds: typeof d.restEnds === "number" ? d.restEnds : null,
    updatedAt: typeof d.updatedAt === "number" ? d.updatedAt : 0,
  };
}

export function storedDraft(): LiftDraft | null {
  try {
    return readDraft(JSON.parse(localStorage.getItem(LIFT_DRAFT_KEY) ?? "null"));
  } catch {
    return null;
  }
}

export function storeDraft(draft: LiftDraft | null) {
  if (draft) localStorage.setItem(LIFT_DRAFT_KEY, JSON.stringify(draft));
  else localStorage.removeItem(LIFT_DRAFT_KEY);
}
