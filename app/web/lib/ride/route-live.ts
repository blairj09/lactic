// What a virtual route ride shows, second by second: which part you're on, how far there is to go
// and to the top, the grade, and a small profile of the picked parts joined end to end. Plain data,
// so the computer's ride screen and a phone showing that ride draw the same thing.
// Pure, so it runs anywhere and tests in Node.

import { elevationAt, legAt, metersLeft, pointAt, profileLine, smoothGrade, type RoutePlan, type RouteRide } from "../engine/course/route-plan";
import { STEP } from "../engine/course/profile";
import type { VirtualCourse } from "../engine/course/virtual";
import { climbAhead, gainToFinish, type ClimbView } from "../engine/course/climb-ahead";
import type { RouteNumbers } from "./fields";
import { distanceIn, distanceUnit, elevationIn, elevationUnit, type UnitSystem } from "../units";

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
  /** The picked parts' heights, each with its name and share of the road, and the grade (percent) between each two heights. */
  legs: { name: string; share: number; pts: number[]; grades: number[] }[];
  low: number;
  high: number;
  /** Where the rider is along the joined road, 0 to 1. */
  at: number;
  /** Stopped at the end, waiting on the finish card. */
  complete: boolean;
  /** Meters to the top of the climb under way, or to the finish off a climb. */
  toGo: number;
  toTop: boolean;
  /** Climbing left to the finish, meters. */
  gainLeft: number;
  /** The climb view: the climb you're on, the next one, or the road ahead. */
  climb: (ClimbView & { title: string; line: string; topText: string }) | null;
}

const dist = (m: number, units: UnitSystem) => `${distanceIn(m, units).toFixed(1)} ${distanceUnit(units)}`;

/** Points per profile, split over the parts by length. */
const POINTS = 240;

export function routeLive(name: string, plan: RoutePlan, ride: RouteRide, units: UnitSystem): RouteLive {
  const { index, leg, left } = legAt(plan, ride.position);
  const many = plan.legs.length > 1;
  const forward = ride.direction === 1;
  const nextLeg = forward ? plan.legs[index + 1] : plan.legs[index - 1];
  const inLeg = forward ? left : leg.meters - left;
  const legs = plan.legs.map((l, i) => {
    const end = l.at + l.meters - (i < plan.legs.length - 1 ? STEP : 0);
    const raw = profileLine(plan.course, Math.max(4, Math.round((POINTS * l.meters) / plan.meters)), l.at, end);
    const step = (end - l.at) / (raw.length - 1);
    return {
      name: l.name,
      share: l.meters / plan.meters,
      pts: raw.map((e) => Math.round(e)),
      grades: raw.slice(1).map((e, k) => (step > 0 ? Math.round(((e - raw[k]) / step) * 1000) / 10 : 0)),
    };
  });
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
    ...toGoOf(plan, ride, units),
  };
}

const height = (m: number, units: UnitSystem) => `${Math.round(elevationIn(m, units)).toLocaleString("en-US")} ${elevationUnit(units)}`;

/** Distance and climbing left, and the climb view with its words. */
function toGoOf(plan: RoutePlan, ride: RouteRide, units: UnitSystem): Pick<RouteLive, "toGo" | "toTop" | "gainLeft" | "climb"> {
  const view = ride.done ? null : climbAhead(plan, ride);
  const on = view?.kind === "on";
  const climb = view && {
    ...view,
    title: view.kind === "road" ? "No more climbs" : view.kind === "next" ? `Climb ${view.n} in ${dist(view.until, units)}` : `Climb ${view.n}`,
    line:
      view.kind === "road"
        ? `Next ${dist(view.to - view.from, units)}`
        : `${dist(view.to - view.from, units)} · ${view.grade.toFixed(1)}% avg · max ${Math.round(view.maxGrade)}%`,
    topText: view.kind === "road" ? "" : `Top · ${height(view.top, units)}`,
  };
  return { toGo: on ? view.until : metersLeft(ride, plan.course), toTop: on, gainLeft: gainToFinish(plan, ride), climb };
}

/** "820 ft" of climbing. */
export const climbingText = (meters: number, units: UnitSystem) => height(meters, units);

/** Points on the overlay's map, spread evenly along the joined road. */
const PATH_POINTS = 300;

/**
 * The picked parts joined end to end as [lat, lng] points, evenly spaced along the road, for a map
 * that only gets plain data (the overlay window). Null on a made-up road with no map.
 */
export function routePath(plan: RoutePlan, count = PATH_POINTS): [number, number][] | null {
  if (!pointAt(plan.course, 0) || plan.meters <= 0) return null;
  const out: [number, number][] = [];
  for (let i = 0; i < count; i++) {
    const p = pointAt(plan.course, (plan.meters * i) / (count - 1))!;
    out.push([Math.round(p[0] * 1e5) / 1e5, Math.round(p[1] * 1e5) / 1e5]);
  }
  return out;
}

/** Tells one course from another by what it holds, so data loaded again reads as the same road. */
export function courseKey(c: VirtualCourse & { hasElevation?: boolean }): string {
  const n = (c.lat?.length ?? 0) - 1;
  return [c.meters, c.grade.length, c.hasElevation, c.ele[0], c.ele[c.ele.length - 1], c.lat?.[0], c.lng?.[0], c.lat?.[n], c.lng?.[n]].join(":");
}

/** The Ride page's routes as one string: the same routes loaded again give the same key. */
export function routesKey(events: readonly { id: string; name: string; profile: VirtualCourse & { hasElevation?: boolean } }[], saved: readonly { id: string; name: string; drawn: boolean; profile: VirtualCourse & { hasElevation?: boolean } }[]): string {
  return [...events.map((e) => `e:${e.id}:${e.name}:${courseKey(e.profile)}`), ...saved.map((r) => `s:${r.id}:${r.name}:${r.drawn}:${courseKey(r.profile)}`)].join("|");
}

/** The road split at `at` (0 to 1 along it), and the rider's place. */
export function splitPath(path: [number, number][], at: number): { ridden: [number, number][]; ahead: [number, number][]; here: [number, number] } {
  const f = Math.min(1, Math.max(0, at)) * (path.length - 1);
  const i = Math.min(Math.floor(f), path.length - 1);
  const j = Math.min(i + 1, path.length - 1);
  const t = f - i;
  const here: [number, number] = [path[i][0] + (path[j][0] - path[i][0]) * t, path[i][1] + (path[j][1] - path[i][1]) * t];
  return { ridden: [...path.slice(0, i + 1), here], ahead: [here, ...path.slice(j)], here };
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

/** The route's numbers for ride fields (Grade, To the top, Climbing left). */
export function routeNumbers(live: RouteLive): RouteNumbers {
  const on = live.climb?.kind === "on" ? live.climb : null;
  return { grade: live.grade, toGo: live.toGo, toTop: live.toTop, climb: on?.n ?? null, climbGainLeft: on?.gainLeft ?? null, gainLeft: live.gainLeft };
}
