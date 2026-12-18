// A copy of the ride under way, written every few seconds, so a crash, a force quit or a flat
// battery doesn't lose it: the next open offers to save or discard it. Pure: the ride screen
// writes it (src/ride/checkpoint-store.ts keeps it in SQLite) and the recovery prompt reads it back.

import type { RoutePoint } from "../engine/ride-detail";
import { rideTotals } from "./totals";

/** Everything saveAppRide needs, as recorded so far. */
export interface RideCheckpoint {
  startedAt: string;
  name: string;
  /** 1 Hz, all the same length. */
  watts: number[];
  heartRate: number[];
  cadence: number[];
  target: (number | null)[];
  interval: number[];
  workout?: unknown;
  plannedWorkoutId?: string;
  adaptations?: unknown;
  appTrainer?: boolean;
  /** On a virtual route: speed (m/s) and elevation (m), 1 Hz like the rest, and course positions as [lat, lng, second]. */
  virtualSpeed?: number[];
  virtualAltitude?: number[];
  virtualRoute?: RoutePoint[];
  /** When this copy was written (ISO). */
  savedAt: string;
}

/** Seconds of riding between copies. */
export const CHECKPOINT_EVERY = 15;
/** Shorter rides aren't saved (saveAppRide refuses them), so they aren't offered either. */
export const MIN_RECOVER_SECONDS = 60;

/** Whether the ride has gone far enough since the last copy (`lastAt`, seconds of riding) to write another. */
export function checkpointDue(seconds: number, lastAt: number): boolean {
  return seconds > 0 && seconds - lastAt >= CHECKPOINT_EVERY;
}

const numbers = (v: unknown): v is number[] => Array.isArray(v) && v.every((n) => typeof n === "number" && Number.isFinite(n));

/** A stored copy back as a checkpoint, or null when it's damaged or too short to keep. */
export function readCheckpoint(raw: unknown): RideCheckpoint | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.startedAt !== "string" || Number.isNaN(Date.parse(r.startedAt))) return null;
  if (!numbers(r.watts) || !numbers(r.heartRate)) return null;
  const n = r.watts.length;
  if (n < MIN_RECOVER_SECONDS || r.heartRate.length !== n) return null;
  const same = <T,>(v: unknown, ok: (x: unknown) => boolean, fill: T): T[] => (Array.isArray(v) && v.length === n && v.every(ok) ? (v as T[]) : Array<T>(n).fill(fill));
  const finite = (x: unknown) => typeof x === "number" && Number.isFinite(x);
  const sameOrNone = (v: unknown) => (numbers(v) && v.length === n ? v : undefined);
  const virtualSpeed = sameOrNone(r.virtualSpeed);
  const virtualRoute = Array.isArray(r.virtualRoute) ? r.virtualRoute.filter((p): p is RoutePoint => numbers(p) && (p.length === 2 || p.length === 3)) : [];
  return {
    startedAt: r.startedAt,
    name: typeof r.name === "string" && r.name.trim() ? r.name : "Ride",
    watts: r.watts,
    heartRate: r.heartRate,
    cadence: same<number>(r.cadence, finite, 0),
    target: same<number | null>(r.target, (x) => x === null || finite(x), null),
    interval: same<number>(r.interval, finite, -1),
    workout: r.workout ?? undefined,
    plannedWorkoutId: typeof r.plannedWorkoutId === "string" ? r.plannedWorkoutId : undefined,
    adaptations: r.adaptations ?? undefined,
    appTrainer: r.appTrainer === true ? true : undefined,
    virtualSpeed,
    virtualAltitude: virtualSpeed && sameOrNone(r.virtualAltitude),
    virtualRoute: virtualSpeed && virtualRoute.length ? virtualRoute : undefined,
    savedAt: typeof r.savedAt === "string" ? r.savedAt : r.startedAt,
  };
}

/** Time and averages for the recovery prompt, counted as the ride screen counts them (rideTotals). */
export function summarizeCheckpoint(c: RideCheckpoint): { seconds: number; power: number | null; heartRate: number | null } {
  const totals = rideTotals(c.watts, c.heartRate, c.cadence, 0);
  return { seconds: c.watts.length, power: totals.power, heartRate: totals.heartRate };
}
