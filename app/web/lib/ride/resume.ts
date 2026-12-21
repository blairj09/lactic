// Update and keep riding: just before Lactic restarts into a new version mid-ride, the ride screen
// writes down exactly where the ride is (the workout and the place in it, intensity, ERG or grade,
// the route and the place on it) beside the ride's checkpoint. The next start reopens the Ride
// screen on it, paused, and pedaling picks it up again. The restart counts as a pause. Pure.

import type { Workout } from "../engine/workout";
import type { RouteFinish, RouteRide } from "../engine/course/route-plan";
import type { ErgChange } from "./erg";
import type { IntensityChange } from "./intensity";
import type { Adaptation } from "./adapt";

/** How long after the restart the ride is still picked up where it was; after that it's an Unfinished ride. */
export const RESUME_WITHIN_MS = 10 * 60 * 1000;

/** The setting that says a ride is waiting to be picked up after the restart. */
// Under "updates.", so it stays on this computer (sync.rs LOCAL_SETTINGS).
export const RESUME_SETTING = "updates.resume-ride";

/** Written with the setting: which ride, and when. */
export interface ResumeMarker {
  startedAt: string;
  at: number;
}

/** Where a ride was when Lactic restarted, beside its checkpoint (which keeps every second so far). */
export interface RideResume {
  /** The Ride now pick: planned, library, starter, custom or free. */
  source: string;
  todayPick: string;
  /** The workout as loaded (before intensity), with any edits and extensions. */
  baseWorkout: Workout;
  customId: string | null;
  starterId: string | null;
  edited: boolean;
  ftp: number;
  intensity: number;
  /** Seconds skipped or gone back: the workout position is the ride time plus this. */
  offset: number;
  /** Paused by hand when it restarted, so only Resume picks it up (not pedaling). */
  pausedByHand: boolean;
  /** The workout ran to its end. */
  finished: boolean;
  ergOn: boolean;
  ergWatts: number;
  grade: number;
  trainer: string;
  ergChanges: ErgChange[];
  intensityChanges: IntensityChange[];
  /** Per second: [position, watts, heart rate, cadence], for the workout chart. */
  trace: [number, number, number, number][];
  virtual: { distance: number; speed: number };
  adaptOn: boolean;
  factors: [number, number][];
  adaptLog: Adaptation[];
  repsRead: number[];
  pausedIn: number[];
  /** The plan day a planned ride is for. */
  plannedDay?: string;
  /** On a virtual route. */
  route?: {
    tab: boolean;
    withWorkout: boolean;
    id: string;
    pick: unknown;
    finish: RouteFinish;
    feel: number;
    ride: RouteRide;
    leg: { index: number; since: number; flatUntil: number };
    places: ({ lat: number; lng: number; t: number } | Record<string, never>)[];
  };
  /** The overlay was open. */
  overlay: boolean;
}

const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const str = (v: unknown): v is string => typeof v === "string";
const nums = (v: unknown): number[] => (Array.isArray(v) ? v.filter(num) : []);

/** The marker back from settings, when it's for a ride that can still be picked up at `now`. */
export function freshMarker(raw: unknown, now: number): ResumeMarker | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (!str(r.startedAt) || !num(r.at)) return null;
  if (now - r.at > RESUME_WITHIN_MS || r.at > now + 60_000) return null;
  return { startedAt: r.startedAt, at: r.at };
}

/** A checkpoint's `resume` back, or null when there's none or it's damaged: then the ride is offered as unfinished instead. */
export function readResume(raw: unknown): RideResume | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const workout = r.baseWorkout as Workout | undefined;
  if (!workout || typeof workout !== "object" || !Array.isArray(workout.segments) || !str(workout.name)) return null;
  if (!str(r.source) || !num(r.ftp) || !num(r.intensity) || !num(r.offset) || !num(r.ergWatts) || !num(r.grade)) return null;
  const list = <T,>(v: unknown, ok: (x: unknown) => boolean): T[] => (Array.isArray(v) ? (v.filter(ok) as T[]) : []);
  const change = (x: unknown) => !!x && typeof x === "object" && num((x as { at?: unknown }).at);
  const virtual = r.virtual as { distance?: unknown; speed?: unknown } | undefined;
  return {
    source: r.source,
    todayPick: str(r.todayPick) ? r.todayPick : "plan",
    baseWorkout: workout,
    customId: str(r.customId) ? r.customId : null,
    starterId: str(r.starterId) ? r.starterId : null,
    edited: r.edited === true,
    ftp: r.ftp,
    intensity: r.intensity,
    offset: r.offset,
    pausedByHand: r.pausedByHand === true,
    finished: r.finished === true,
    ergOn: r.ergOn !== false,
    ergWatts: r.ergWatts,
    grade: r.grade,
    trainer: str(r.trainer) ? r.trainer : "lactic",
    ergChanges: list<ErgChange>(r.ergChanges, change),
    intensityChanges: list<IntensityChange>(r.intensityChanges, change),
    trace: list<[number, number, number, number]>(r.trace, (p) => Array.isArray(p) && p.length === 4 && p.every(num)),
    virtual: virtual && num(virtual.distance) && num(virtual.speed) ? { distance: virtual.distance, speed: virtual.speed } : { distance: 0, speed: 0 },
    adaptOn: r.adaptOn !== false,
    factors: list<[number, number]>(r.factors, (p) => Array.isArray(p) && p.length === 2 && p.every(num)),
    adaptLog: list<Adaptation>(r.adaptLog, (x) => !!x && typeof x === "object"),
    repsRead: nums(r.repsRead),
    pausedIn: nums(r.pausedIn),
    plannedDay: str(r.plannedDay) ? r.plannedDay : undefined,
    route: readRoute(r.route),
    overlay: r.overlay === true,
  };
}

function readRoute(raw: unknown): RideResume["route"] {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  const ride = r.ride as Partial<RouteRide> | undefined;
  const leg = r.leg as Partial<RideResume["route"] & object>["leg"] | undefined;
  if (!str(r.id) || !num(r.feel) || !ride || !num(ride.distance) || !num(ride.speed) || !num(ride.position) || (ride.direction !== 1 && ride.direction !== -1)) return undefined;
  const finish: RouteFinish = r.finish === "loop" || r.finish === "reverse" ? r.finish : "ask";
  return {
    tab: r.tab === true,
    withWorkout: r.withWorkout === true,
    id: r.id,
    pick: r.pick,
    finish,
    feel: r.feel,
    ride: { distance: ride.distance, speed: ride.speed, position: ride.position, direction: ride.direction, done: ride.done === true },
    leg: leg && num(leg.index) && num(leg.since) && num(leg.flatUntil) ? { index: leg.index, since: leg.since, flatUntil: leg.flatUntil } : { index: 0, since: 0, flatUntil: 0 },
    places: Array.isArray(r.places)
      ? r.places.map((p): { lat: number; lng: number; t: number } | Record<string, never> => {
          const q = (p ?? {}) as Record<string, unknown>;
          return num(q.lat) && num(q.lng) && num(q.t) ? { lat: q.lat, lng: q.lng, t: q.t } : {};
        })
      : [],
  };
}
