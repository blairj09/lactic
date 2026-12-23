// What the rider trains: cycling, running and strength (lifts, core and yoga). Picked first in setup
// and in Settings → What you train. Each one off hides its screens and gear and keeps plans and the
// coach from suggesting it; what's already recorded stays and still counts toward fitness.
//
// The shell loads the saved choice at start and keeps it here, like features.ts. Riders from before
// the choice existed have no saved value: Lactic was cycling only then, so they keep cycling only and
// opt in to running or strength in Settings.

export interface Sports {
  cycling: boolean;
  running: boolean;
  strength: boolean;
}

export type Sport = keyof Sports;

export const SPORTS: Sport[] = ["cycling", "running", "strength"];
export const ALL_SPORTS: Sports = { cycling: true, running: true, strength: true };
/** No saved choice: cycling only, as Lactic was before the choice existed. */
export const DEFAULT_SPORTS: Sports = { cycling: true, running: false, strength: false };
export const SPORTS_SETTING = "sports";
export const SPORTS_EVENT = "lactic:sports";

export const SPORT_LABELS: Record<Sport, string> = { cycling: "Cycling", running: "Running", strength: "Strength" };

/** A saved value, with a key missing from it counted as on. No saved value, or nothing picked at all, is cycling only, so the app is never empty. */
export function parseSports(value: unknown): Sports {
  if (!value || typeof value !== "object") return DEFAULT_SPORTS;
  const v = value as Record<string, unknown>;
  const s = { cycling: v.cycling !== false, running: v.running !== false, strength: v.strength !== false };
  return s.cycling || s.running || s.strength ? s : DEFAULT_SPORTS;
}

/** The sports picked, in order ("cycling", "running"). */
export const picked = (s: Sports): Sport[] => SPORTS.filter((k) => s[k]);

/** Whether a plan extra's kind is one the rider trains: runs need running; lifts, core and yoga need strength. */
export function trainsKind(s: Sports, kind: string): boolean {
  if (kind === "run" || kind === "hyrox") return s.running;
  if (kind === "strength" || kind === "core" || kind === "yoga") return s.strength;
  return true;
}

let current: Sports = DEFAULT_SPORTS;

export function sports(): Sports {
  return current;
}

/** Sets what's trained for this session (the shell saves it); open screens follow. */
export function setCurrentSports(next: Sports) {
  current = parseSports(next);
  globalThis.dispatchEvent?.(new Event(SPORTS_EVENT));
}
