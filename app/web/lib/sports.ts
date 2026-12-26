// What the rider trains. Lactic is a cycling app (James, 2026-12-26): every rider rides, and three
// supplements can go in the plan around the rides: strength, core and flexibility, each on or off with
// sessions a week. Running and Hyrox are hidden (RUNNING_OFFERED); their code and any saved choice stay,
// so they can come back. Other workouts the rider records still come in and count toward fatigue.
//
// The shell loads the saved choice at start and keeps it here, like features.ts. Riders from before
// supplements existed had one strength switch for lifts, core and yoga: core and flexibility follow it.

export interface Sports {
  cycling: boolean;
  running: boolean;
  strength: boolean;
  core: boolean;
  flexibility: boolean;
}

export type Sport = keyof Sports;
export type Supplement = "strength" | "core" | "flexibility";

/** Running and Hyrox plans, workouts and races: hidden for now; true brings them back. */
export const RUNNING_OFFERED = false;

export const SUPPLEMENTS: Supplement[] = ["strength", "core", "flexibility"];
export const SUPPLEMENT_LABELS: Record<Supplement, string> = { strength: "Strength", core: "Core", flexibility: "Flexibility" };
/** Sessions a week each can be, and the one it starts at. */
export const PER_WEEK_CHOICES: Record<Supplement, number[]> = { strength: [1, 2, 3], core: [2, 3, 4], flexibility: [2, 3, 4] };
export const DEFAULT_PER_WEEK: Record<Supplement, number> = { strength: 2, core: 3, flexibility: 2 };
export type PerWeek = Record<Supplement, number>;

export const SPORTS: Sport[] = ["cycling", "running", "strength", "core", "flexibility"];
export const ALL_SPORTS: Sports = { cycling: true, running: RUNNING_OFFERED, strength: true, core: true, flexibility: true };
/** No saved choice: cycling only, as Lactic was before the choice existed. */
export const DEFAULT_SPORTS: Sports = { cycling: true, running: false, strength: false, core: false, flexibility: false };
export const SPORTS_SETTING = "sports";
export const SPORTS_EVENT = "lactic:sports";

export const SPORT_LABELS: Record<Sport, string> = { cycling: "Cycling", running: "Running", ...SUPPLEMENT_LABELS };

/**
 * A saved value as the app uses it: cycling always on, running only while it's offered, and core and
 * flexibility following the old strength switch when they were never saved on their own.
 */
export function parseSports(value: unknown): Sports {
  if (!value || typeof value !== "object") return DEFAULT_SPORTS;
  const v = value as Record<string, unknown>;
  const strength = v.strength !== false;
  return {
    cycling: true,
    running: RUNNING_OFFERED && v.running === true,
    strength,
    core: typeof v.core === "boolean" ? v.core : strength,
    flexibility: typeof v.flexibility === "boolean" ? v.flexibility : strength,
  };
}

/** Sessions a week for each supplement, from the saved value. */
export function parsePerWeek(value: unknown): PerWeek {
  const raw = value && typeof value === "object" ? ((value as Record<string, unknown>).perWeek as Record<string, unknown> | undefined) : undefined;
  const out = { ...DEFAULT_PER_WEEK };
  for (const s of SUPPLEMENTS) {
    const n = Number(raw?.[s]);
    if (PER_WEEK_CHOICES[s].includes(n)) out[s] = n;
  }
  return out;
}

/** The supplements switched on, in order. */
export const picked = (s: Sports): Sport[] => SPORTS.filter((k) => s[k]);

/** Whether a plan extra's kind is one the rider has on: lifts need strength, core core, yoga flexibility; runs and Hyrox running. */
export function trainsKind(s: Sports, kind: string): boolean {
  if (kind === "run" || kind === "hyrox") return s.running;
  if (kind === "strength") return s.strength;
  if (kind === "core") return s.core;
  if (kind === "yoga") return s.flexibility;
  return true;
}

/** Any of strength or core on: the lift logger and lift history show. */
export const lifts = (s: Sports) => s.strength || s.core;

let current: Sports = DEFAULT_SPORTS;
let currentPerWeek: PerWeek = DEFAULT_PER_WEEK;

export function sports(): Sports {
  return current;
}

export function perWeek(): PerWeek {
  return currentPerWeek;
}

/** Sets what's trained for this session (the shell saves it); open screens follow. */
export function setCurrentSports(next: unknown) {
  current = parseSports(next);
  currentPerWeek = parsePerWeek(next);
  globalThis.dispatchEvent?.(new Event(SPORTS_EVENT));
}
