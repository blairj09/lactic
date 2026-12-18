// What a virtual route ride shows, second by second: which part you're on, how far there is to go
// and to the top, the grade, and a small profile of the picked parts joined end to end. Plain data,
// so the computer's ride screen and a phone showing that ride draw the same thing.
// Pure, so it runs anywhere and tests in Node.

import { elevationAt, legAt, metersLeft, profileLine, smoothGrade, type RoutePlan, type RouteRide } from "../engine/course/route-plan";
import { STEP } from "../engine/course/profile";
import { distanceIn, distanceUnit, type UnitSystem } from "../units";

export interface RouteLive {
  /** The route, and the part when there are several (LoToJa · Climb 3). */
  title: string;
  /** Part 2 of 3 · 11.1 of 22.5 mi */
  progress: string;
  /** Road grade here, percent, one decimal. */
  grade: number;
  /** 2.1 mi to the top, or 3.4 mi left in this part. */
  ahead: string;
  /** Then Last 10 mi, or Then the finish. */
  then: string | null;
  /** 99.7 mi left */
  left: string;
  /** The picked parts' heights, each with its name and share of the road. */
  legs: { name: string; share: number; pts: number[] }[];
  low: number;
  high: number;
  /** Where the rider is along the joined road, 0 to 1. */
  at: number;
  /** Stopped at the end, waiting on the finish card. */
  complete: boolean;
}

const dist = (m: number, units: UnitSystem) => `${distanceIn(m, units).toFixed(1)} ${distanceUnit(units)}`;

/** Points per profile, split over the parts by length. */
const POINTS = 120;

export function routeLive(name: string, plan: RoutePlan, ride: RouteRide, units: UnitSystem): RouteLive {
  const { index, leg, left } = legAt(plan, ride.position);
  const many = plan.legs.length > 1;
  const forward = ride.direction === 1;
  const nextLeg = forward ? plan.legs[index + 1] : plan.legs[index - 1];
  const inLeg = forward ? left : leg.meters - left;
  const legs = plan.legs.map((l, i) => ({
    name: l.name,
    share: l.meters / plan.meters,
    pts: profileLine(plan.course, Math.max(4, Math.round((POINTS * l.meters) / plan.meters)), l.at, l.at + l.meters - (i < plan.legs.length - 1 ? STEP : 0)).map((e) => Math.round(e)),
  }));
  const all = legs.flatMap((l) => l.pts);
  const done = forward ? ride.position : plan.meters - ride.position;
  return {
    title: many ? `${name} · ${leg.name}` : name,
    progress: `${many ? `Part ${index + 1} of ${plan.legs.length} · ` : ""}${distanceIn(done, units).toFixed(1)} of ${dist(plan.meters, units)}`,
    grade: Math.round(smoothGrade(plan.course, ride.position, ride.direction) * 1000) / 10,
    ahead: ride.done ? "At the finish" : leg.climb && forward ? `${dist(inLeg, units)} to the top` : many ? `${dist(inLeg, units)} left in this part` : `${dist(metersLeft(ride, plan.course), units)} to the finish`,
    then: ride.done ? null : many ? (nextLeg ? `Then ${nextLeg.name}` : "Then the finish") : null,
    left: `${dist(metersLeft(ride, plan.course), units)} left`,
    legs,
    low: Math.min(...all),
    high: Math.max(...all),
    at: plan.meters > 0 ? ride.position / plan.meters : 0,
    complete: ride.done,
  };
}

/** The message as one part ends and the road jumps to the next. */
export function partDone(plan: RoutePlan, finished: number, seconds: number, units: UnitSystem): { title: string; line: string } | null {
  const leg = plan.legs[finished];
  const next = plan.legs[finished + 1];
  if (!leg || !next) return null;
  const m = Math.floor(seconds / 60);
  const time = m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}:${String(Math.floor(seconds % 60)).padStart(2, "0")}` : `${m}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
  const skip = next.from - leg.to;
  return {
    title: `${leg.name} done · ${time}`,
    line: skip > 50 ? `Skipping ${dist(skip, units)} to ${next.name} · keep pedaling` : `On to ${next.name} · keep pedaling`,
  };
}

/** Height at the rider's place, for the file. */
export const routeElevation = (plan: RoutePlan, ride: RouteRide) => elevationAt(plan.course, ride.position);
