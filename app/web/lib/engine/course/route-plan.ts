// Riding parts of a virtual route: the whole road, its climbs, the last few km or a stretch the
// rider marks, ridden back to back in route order. The picked parts are joined into one road, so
// the ride, its speed and its file only ever count the distance really ridden. Also the rider's
// place on that road second by second (with what happens at the finish), the grade the trainer
// gets (smoothed, so 100 m steps don't jolt it) and the rider's bike in plain choices.
// No browser or Node APIs, so it runs and tests anywhere.

import { airDensity } from "./pacing";
import { STEP, climbsFromElevation, type Climb } from "./profile";
import type { VirtualCourse, VirtualSettings } from "./virtual";
import { virtualStep } from "../virtual-speed";

/** A course with what the picker shows: its climbs and total climbing. */
export interface RouteCourse extends VirtualCourse {
  climbs: Climb[];
  gain: number;
}

/** A stretch of the course to ride, in meters from its start. */
export interface RoutePart {
  name: string;
  from: number;
  to: number;
  /** A climb's top is the end of the part. */
  climb?: boolean;
}

/** One picked part on the joined road: where it starts there (`at`) and where it came from. */
export interface RouteLeg extends RoutePart {
  at: number;
  meters: number;
}

/** The road to ride: the picked parts joined end to end. */
export interface RoutePlan {
  course: VirtualCourse;
  legs: RouteLeg[];
  meters: number;
  gain: number;
}

/** Each climb starts this far early, so the rider is rolling when the road tips up. */
export const CLIMB_LEAD = 1000;

/** Climbing on `ele` between two sample indices, meters. */
export function gainBetween(ele: readonly number[], a: number, b: number): number {
  let gain = 0;
  for (let k = Math.max(1, a + 1); k <= Math.min(b, ele.length - 1); k++) gain += Math.max(0, ele[k] - ele[k - 1]);
  return gain;
}

/** A course ready for the picker; climbs are found from its heights when it has none. */
export function routeCourse(course: VirtualCourse & { climbs?: Climb[] }): RouteCourse {
  const climbs = course.climbs ?? climbsFromElevation([...course.ele]);
  return { ...course, climbs, gain: Math.round(gainBetween(course.ele, 0, course.ele.length - 1)) };
}

export const wholeRoute = (course: VirtualCourse): RoutePart => ({ name: "Whole route", from: 0, to: course.meters });

/** The course's climbs as parts, each starting CLIMB_LEAD early. */
export function climbParts(course: RouteCourse): RoutePart[] {
  return course.climbs.map((c) => ({ name: `Climb ${c.n}`, from: Math.max(0, c.from - CLIMB_LEAD), to: Math.min(course.meters, c.to), climb: true }));
}

/** The last `meters` of the course. */
export function lastPart(course: VirtualCourse, meters: number, name: string): RoutePart {
  return { name, from: Math.max(0, course.meters - Math.max(STEP, meters)), to: course.meters };
}

/** A stretch marked on the profile, at least 500 m long and inside the course. */
export function ownPart(course: VirtualCourse, from: number, to: number): RoutePart {
  const a = Math.max(0, Math.min(from, to));
  const b = Math.min(course.meters, Math.max(from, to));
  return { name: "My own stretch", from: a, to: Math.max(b, Math.min(course.meters, a + 500)) };
}

/**
 * The picked parts as one road, in route order. Parts that overlap or touch ride as one, named
 * after both. Ending on the course's own end keeps its exact length and last point.
 */
export function planRoute(course: VirtualCourse, picked: readonly RoutePart[]): RoutePlan {
  const last = course.ele.length - 1;
  const sorted = [...picked].filter((p) => p.to > p.from).sort((a, b) => a.from - b.from);
  const merged: RoutePart[] = [];
  for (const p of sorted) {
    const prev = merged.at(-1);
    if (prev && p.from <= prev.to + STEP) merged[merged.length - 1] = { name: `${prev.name} + ${p.name}`, from: prev.from, to: Math.max(prev.to, p.to), climb: p.to >= prev.to ? !!p.climb : !!prev.climb };
    else merged.push({ ...p });
  }
  if (!merged.length) merged.push(wholeRoute(course));
  if (merged.length === 1 && merged[0].from <= 0 && merged[0].to >= course.meters) {
    const only = merged[0];
    return { course, legs: [{ ...only, at: 0, meters: course.meters }], meters: course.meters, gain: Math.round(gainBetween(course.ele, 0, last)) };
  }
  const grade: number[] = [];
  const ele: number[] = [];
  const lat: number[] = [];
  const lng: number[] = [];
  // A course from a file usually carries one more position than elevations (its true last point,
  // past the last 100 m sample), so a map needs at least one position per elevation, not exactly one.
  const map = !!course.lat && !!course.lng && course.lat.length >= course.ele.length && course.lng.length >= course.ele.length;
  const legs: RouteLeg[] = [];
  let at = 0;
  let gain = 0;
  merged.forEach((p, i) => {
    const a = Math.min(last, Math.floor(p.from / STEP));
    const b = Math.max(a + 1, Math.min(last, Math.ceil(p.to / STEP)));
    const take = i === merged.length - 1 ? b : b - 1;
    for (let k = a; k <= take; k++) {
      grade.push(k < b ? (course.grade[k] ?? 0) : 0);
      ele.push(course.ele[k] ?? 0);
      if (map) {
        lat.push(course.lat![k]);
        lng.push(course.lng![k]);
      }
    }
    const meters = (b - a) * STEP;
    legs.push({ ...p, from: a * STEP, to: Math.min(course.meters, b * STEP), at, meters });
    gain += gainBetween(course.ele, a, b);
    at += meters;
  });
  return { course: { meters: at, grade, ele, ...(map ? { lat, lng } : {}) }, legs, meters: at, gain: Math.round(gain) };
}

/** The leg at `position` on the joined road, how far into it and how far is left. */
export function legAt(plan: RoutePlan, position: number): { index: number; leg: RouteLeg; into: number; left: number } {
  let index = 0;
  while (index < plan.legs.length - 1 && position >= plan.legs[index + 1].at) index++;
  const leg = plan.legs[index];
  const into = Math.max(0, Math.min(leg.meters, position - leg.at));
  return { index, leg, into, left: leg.meters - into };
}

/** What happens at the end of the road: a card asks (and the rider stops there), or ride on. */
export type RouteFinish = "ask" | "loop" | "reverse";

/** The rider on the road: total distance ridden (what the ride counts), and place and direction on the road. */
export interface RouteRide {
  distance: number;
  speed: number;
  position: number;
  direction: 1 | -1;
  /** Reached the end with the finish set to ask: stopped until the rider picks what's next. */
  done: boolean;
}

export const ROUTE_START: RouteRide = { distance: 0, speed: 0, position: 0, direction: 1, done: false };

/** Grade at `position` going `direction`, eased between the 100 m samples rather than in steps. */
export function smoothGrade(course: VirtualCourse, position: number, direction: 1 | -1 = 1): number {
  const n = course.ele.length;
  if (n < 2) return 0;
  // Each step's grade belongs to its middle; between middles, blend.
  const at = position / STEP - 0.5;
  const i = Math.max(0, Math.min(n - 2, Math.floor(at)));
  const j = Math.max(0, Math.min(n - 2, i + 1));
  const f = Math.max(0, Math.min(1, at - i));
  const g = (course.grade[i] ?? 0) * (1 - f) + (course.grade[j] ?? 0) * f;
  return g * direction;
}

/** Height at `position`, meters. */
export function elevationAt(course: VirtualCourse, position: number): number {
  const n = course.ele.length;
  if (!n) return 0;
  const at = Math.max(0, position / STEP);
  const i = Math.min(Math.floor(at), n - 1);
  const j = Math.min(i + 1, n - 1);
  return course.ele[i] + (course.ele[j] - course.ele[i]) * Math.min(1, at - i);
}

/** Place on the map at `position`; null on a made-up road. */
export function pointAt(course: VirtualCourse, position: number): [number, number] | null {
  const { lat, lng } = course;
  if (!lat || !lng || lat.length < 2 || lat.length !== lng.length) return null;
  const at = Math.max(0, position / STEP);
  const i = Math.min(Math.floor(at), lat.length - 1);
  const j = Math.min(i + 1, lat.length - 1);
  const f = Math.min(1, at - i);
  return [lat[i] + (lat[j] - lat[i]) * f, lng[i] + (lng[j] - lng[i]) * f];
}

/**
 * One second further along the road. At the end: `loop` goes back to the start, `reverse` turns
 * around, and `ask` stops there (`done`) until the rider picks with `rideOn`.
 */
export function advanceRoute(ride: RouteRide, course: VirtualCourse, settings: VirtualSettings, watts: number | null, finish: RouteFinish): RouteRide {
  if (ride.done) return { ...ride, speed: 0 };
  const length = course.meters;
  const road = { grade: smoothGrade(course, ride.position, ride.direction), rho: airDensity(elevationAt(course, ride.position)), headwind: settings.wind };
  const speed = virtualStep(ride.speed, watts ?? 0, settings.riderKg, settings, road);
  let position = ride.position + speed * ride.direction;
  let direction = ride.direction;
  let distance = ride.distance + speed;
  let done = false;
  const past = direction === 1 ? position - length : -position;
  if (past >= 0) {
    if (finish === "ask") {
      distance -= past;
      position = direction === 1 ? length : 0;
      done = true;
    } else if (finish === "loop") position = direction === 1 ? past : length - past;
    else {
      direction = direction === 1 ? -1 : 1;
      position = direction === 1 ? past : length - past;
    }
  }
  return { distance, speed: done ? 0 : speed, position: Math.max(0, Math.min(length, position)), direction, done };
}

/** After the finish card: ride the road again from its start, or turn around and ride it back. */
export function rideOn(ride: RouteRide, course: VirtualCourse, how: "again" | "turn"): RouteRide {
  if (how === "turn") return { ...ride, direction: ride.direction === 1 ? -1 : 1, done: false };
  return { ...ride, position: ride.direction === 1 ? 0 : course.meters, done: false };
}

/** Meters still to ride on the road in the direction of travel. */
export const metersLeft = (ride: RouteRide, course: VirtualCourse) => (ride.direction === 1 ? course.meters - ride.position : ride.position);

/** Descents reach the trainer at this share of Trainer feel... */
export const DESCENT_FEEL = 0.5;
/** ...and never steeper than this, percent, so there's always something to pedal against. */
export const DESCENT_FLOOR = -2;

/**
 * The grade to send the trainer, as a percent: the road's grade at `feel` (0.5 is half), eased so
 * it moves at most `maxStep` percent a second. Descents are softened (half the feel, no steeper
 * than DESCENT_FLOOR): a trainer at the full downhill grade has almost no resistance, so riders
 * spin out of their biggest gear.
 */
export function trainerGrade(road: number, feel: number, previous: number | null, maxStep = 1): number {
  const felt = road >= 0 ? road * feel : Math.max(DESCENT_FLOOR / 100, road * feel * DESCENT_FEEL);
  const target = Math.round(felt * 1000) / 10;
  if (previous === null) return target;
  const step = Math.max(-maxStep, Math.min(maxStep, target - previous));
  return Math.round((previous + step) * 10) / 10;
}

/** The rider's bike as plain choices, kept in Settings. */
export type Position = "upright" | "hoods" | "drops" | "aero";
export type Tires = "road" | "gravel" | "mtb";
export type Wind = "calm" | "headwind" | "tailwind";

export const POSITION_CDA: Record<Position, number> = { upright: 0.4, hoods: 0.32, drops: 0.29, aero: 0.25 };
export const TIRES_CRR: Record<Tires, number> = { road: 0.0045, gravel: 0.008, mtb: 0.012 };
export const WIND_MS: Record<Wind, number> = { calm: 0, headwind: 3, tailwind: -3 };

export interface RouteBike {
  /** How much of the road's grade the trainer feels: 0.5 is half. */
  feel: number;
  bikeKg: number;
  position: Position;
  tires: Tires;
  wind: Wind;
}

export const DEFAULT_ROUTE_BIKE: RouteBike = { feel: 0.5, bikeKg: 8.5, position: "hoods", tires: "road", wind: "calm" };

export const FEEL_MIN = 0.1;
export const FEEL_MAX = 1;

/** A saved value, with anything missing or out of range back to the default. */
export function parseRouteBike(value: unknown): RouteBike {
  const v = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const num = (x: unknown, min: number, max: number, fallback: number) => (typeof x === "number" && Number.isFinite(x) && x >= min && x <= max ? x : fallback);
  const pick = <T extends string>(x: unknown, all: Record<T, number>, fallback: T): T => (typeof x === "string" && x in all ? (x as T) : fallback);
  return {
    feel: Math.round(num(v.feel, FEEL_MIN, FEEL_MAX, DEFAULT_ROUTE_BIKE.feel) * 20) / 20,
    bikeKg: Math.round(num(v.bikeKg, 3, 30, DEFAULT_ROUTE_BIKE.bikeKg) * 2) / 2,
    position: pick(v.position, POSITION_CDA, DEFAULT_ROUTE_BIKE.position),
    tires: pick(v.tires, TIRES_CRR, DEFAULT_ROUTE_BIKE.tires),
    wind: pick(v.wind, WIND_MS, DEFAULT_ROUTE_BIKE.wind),
  };
}

/** The model's numbers for the rider's bike. */
export function routeSettings(bike: RouteBike, riderKg: number): VirtualSettings {
  return { riderKg, bikeKg: bike.bikeKg, cda: POSITION_CDA[bike.position], crr: TIRES_CRR[bike.tires], wind: WIND_MS[bike.wind] };
}

/** A small profile to draw: `count` heights evenly along the road (or a stretch of it). */
export function profileLine(course: VirtualCourse, count: number, from = 0, to = course.meters): number[] {
  const n = Math.max(2, count);
  return Array.from({ length: n }, (_, i) => elevationAt(course, from + ((to - from) * i) / (n - 1)));
}
