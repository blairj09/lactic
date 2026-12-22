// The climb a head unit would show: the one you're on, or the next one ahead, with each stretch's
// grade so it can be colored by how steep it is, how far to the top and how much climbing is left.
// Works on the joined road (RoutePlan) in the direction it's being ridden, finding climbs inside
// each picked part so the jump from one part to the next never reads as a climb.
// No browser or Node APIs, so it runs and tests anywhere.

import { STEP, climbsFromElevation } from "./profile";
import { gainBetween, type RoutePlan, type RouteRide } from "./route-plan";

/** A climb on the road as ridden, meters along it. */
export interface RoadClimb {
  /** Climb 1, 2… in the order they're reached this way. */
  n: number;
  from: number;
  to: number;
  gain: number;
  /** Average and steepest 300 m, percent. */
  grade: number;
  maxGrade: number;
}

/** One stretch of the climb view, meters from the view's start, and its grade in percent. */
export interface ClimbStretch {
  from: number;
  to: number;
  grade: number;
}

export interface ClimbView {
  /** On a climb, the next climb ahead, or (no climbs left) the road just ahead. */
  kind: "on" | "next" | "road";
  /** Which climb, for "on" and "next". */
  n: number | null;
  /** The stretch shown, meters along the road as ridden. */
  from: number;
  to: number;
  /** Heights every STEP meters from `from` to `to`. */
  heights: number[];
  stretches: ClimbStretch[];
  /** Where the rider is in the view, meters from its start (negative before a climb starts). */
  at: number;
  /** Meters until the climb starts ("next"), or left to the top ("on"). */
  until: number;
  gain: number;
  /** Climbing left to the top ("on"), the whole climb otherwise. */
  gainLeft: number;
  grade: number;
  maxGrade: number;
  /** Height at the top (or the end of the stretch shown), meters. */
  top: number;
}

/** What the road just ahead shows when there are no climbs left. */
export const ROAD_AHEAD = 5000;
/** The climb view splits a climb into about this many stretches, each at least STEP long. */
const STRETCHES = 16;

/** Heights along the road in the direction ridden. */
function riddenHeights(plan: RoutePlan, direction: 1 | -1): number[] {
  const ele = [...plan.course.ele];
  return direction === 1 ? ele : ele.reverse();
}

const cache = new WeakMap<RoutePlan, { 1?: RoadClimb[]; [-1]?: RoadClimb[] }>();

/** The road's climbs as ridden, found inside each picked part. */
export function roadClimbs(plan: RoutePlan, direction: 1 | -1 = 1): RoadClimb[] {
  const kept = cache.get(plan) ?? {};
  const hit = kept[direction];
  if (hit) return hit;
  const ele = riddenHeights(plan, direction);
  const last = ele.length - 1;
  const parts = plan.legs.map((l) => {
    const a = Math.round(l.at / STEP);
    const b = Math.min(last, Math.round((l.at + l.meters) / STEP));
    return direction === 1 ? [a, b] : [last - b, last - a];
  });
  if (direction === -1) parts.reverse();
  const out: RoadClimb[] = [];
  for (const [a, b] of parts) {
    if (b - a < 2) continue;
    for (const c of climbsFromElevation(ele.slice(a, b + 1))) {
      // The top is the highest point: a flat run after it isn't climb.
      let top = a + c.to / STEP;
      for (let k = a + c.from / STEP; k <= a + c.to / STEP; k++) if (ele[k] > ele[top]) top = k;
      while (top > a + c.from / STEP + 1 && ele[top - 1] >= ele[top]) top--;
      out.push({ n: out.length + 1, from: c.from + a * STEP, to: top * STEP, gain: c.gain, grade: round1(c.grade * 100), maxGrade: round1(c.maxGrade * 100) });
    }
  }
  kept[direction] = out;
  cache.set(plan, kept);
  return out;
}

const round1 = (v: number) => Math.round(v * 10) / 10;

function heightAt(ele: readonly number[], meters: number): number {
  const at = Math.max(0, meters / STEP);
  const i = Math.min(Math.floor(at), ele.length - 1);
  const j = Math.min(i + 1, ele.length - 1);
  return ele[i] + (ele[j] - ele[i]) * Math.min(1, at - i);
}

/** A stretch of road split into even pieces, each with its grade. */
function stretchesOf(ele: readonly number[], from: number, to: number): ClimbStretch[] {
  const length = to - from;
  const count = Math.max(1, Math.min(STRETCHES, Math.floor(length / STEP)));
  const size = length / count;
  return Array.from({ length: count }, (_, i) => {
    const a = from + size * i;
    const b = i === count - 1 ? to : a + size;
    return { from: Math.round(a - from), to: Math.round(b - from), grade: round1(((heightAt(ele, b) - heightAt(ele, a)) / (b - a)) * 100) };
  });
}

function view(ele: readonly number[], kind: ClimbView["kind"], n: number | null, from: number, to: number, here: number): ClimbView {
  const heights: number[] = [];
  for (let m = from; m < to; m += STEP) heights.push(Math.round(heightAt(ele, m)));
  heights.push(Math.round(heightAt(ele, to)));
  const stretches = stretchesOf(ele, from, to);
  const a = Math.floor(from / STEP);
  const b = Math.ceil(to / STEP);
  const gain = gainBetween(ele, a, b);
  // Climbing left: from the next sample on, plus the rise to that sample from here.
  const next = Math.min(b, Math.max(a, Math.ceil(here / STEP)));
  const gainLeft = kind === "on" ? gainBetween(ele, next, b) + Math.max(0, heightAt(ele, next * STEP) - heightAt(ele, here)) : gain;
  let max = 0;
  for (const s of stretches) max = Math.max(max, s.grade);
  const length = Math.max(1, to - from);
  return {
    kind,
    n,
    from,
    to,
    heights,
    stretches,
    at: here - from,
    until: kind === "next" ? from - here : to - here,
    gain: Math.round(gain),
    gainLeft: Math.round(Math.max(0, gainLeft)),
    grade: round1(((heightAt(ele, to) - heightAt(ele, from)) / length) * 100),
    maxGrade: max,
    top: Math.round(heightAt(ele, to)),
  };
}

/** The climb view at the rider's place: the climb they're on, the next one, or the road ahead. */
export function climbAhead(plan: RoutePlan, ride: RouteRide): ClimbView | null {
  if (plan.meters <= 0 || plan.course.ele.length < 2) return null;
  const direction = ride.direction;
  const ele = riddenHeights(plan, direction);
  const here = direction === 1 ? ride.position : plan.meters - ride.position;
  const climbs = roadClimbs(plan, direction);
  const on = climbs.find((c) => here >= c.from && here < c.to);
  if (on) return view(ele, "on", on.n, on.from, on.to, here);
  const next = climbs.find((c) => c.from >= here);
  if (next) return view(ele, "next", next.n, next.from, next.to, here);
  const end = Math.min(plan.meters, here + ROAD_AHEAD);
  if (end - here < STEP) return null;
  return view(ele, "road", null, here, end, here);
}

/** Climbing left from the rider's place to the end of the road, meters. */
export function gainToFinish(plan: RoutePlan, ride: RouteRide): number {
  const ele = riddenHeights(plan, ride.direction);
  const here = ride.direction === 1 ? ride.position : plan.meters - ride.position;
  let gain = 0;
  // Within each part only: the jump to the next part isn't climbed.
  const last = ele.length - 1;
  const parts = plan.legs.map((l) => {
    const a = Math.round(l.at / STEP);
    const b = Math.min(last, Math.round((l.at + l.meters) / STEP));
    return ride.direction === 1 ? [a, b] : [last - b, last - a];
  });
  for (const [a, b] of parts) {
    const start = Math.max(a, Math.ceil(here / STEP));
    if (start >= b) continue;
    gain += gainBetween(ele, start, b);
    if (here > a * STEP && here < start * STEP) gain += Math.max(0, ele[start] - heightAt(ele, here));
  }
  return Math.round(gain);
}
