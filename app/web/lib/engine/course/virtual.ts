// A ride along a virtual route: generated terrain or an imported course, with grade, elevation and
// position at each second. Speed comes from the same momentum model as every indoor ride's virtual
// distance, given the route's grade and air density there.
// No browser or Node APIs, so it runs and tests anywhere.
import { airDensity } from "./pacing";
import { virtualStep } from "../virtual-speed";
import { STEP, courseProfile } from "./profile";
import type { Track } from "../race/track";

export interface VirtualCourse { meters: number; grade: readonly number[]; ele: readonly number[]; lat?: readonly number[]; lng?: readonly number[] }
export interface VirtualRide { distance: number; speed: number; finished: boolean }
export interface VirtualSettings { riderKg: number; bikeKg: number; cda: number; crr: number; wind: number }
export type RouteEnd = "stop" | "loop" | "reverse";

/** Translate total distance to a position and direction on the original course. */
export function routeProgress(distance: number, length: number, end: RouteEnd): { position: number; direction: 1 | -1 } {
  if (!(length > 0)) return { position: 0, direction: 1 };
  const d = Math.max(0, distance);
  if (end === "stop") return { position: Math.min(d, length), direction: 1 };
  const lap = Math.floor(d / length);
  const remainder = d % length;
  return end === "reverse" && lap % 2 === 1 ? { position: length - remainder, direction: -1 } : { position: remainder, direction: 1 };
}

export type Terrain = "flat" | "rolling" | "climbing";

/** Repeatable terrain; each grade describes the next 100 metres. */
export function generatedCourse(terrain: Terrain, meters: number): VirtualCourse {
  const length = Math.min(200000, Math.max(1000, Number.isFinite(meters) ? meters : 1000));
  const grade = Array.from({ length: Math.ceil(length / STEP) }, (_, i) => {
    const x = i * STEP;
    return terrain === "flat" ? 0 : terrain === "rolling" ? 0.035 * Math.sin((2 * Math.PI * x) / 1600) : 0.035 + 0.025 * Math.sin((2 * Math.PI * x) / 2400);
  });
  const ele = [0];
  for (const g of grade) ele.push(ele[ele.length - 1] + g * STEP);
  return { meters: length, grade, ele };
}

export function courseGrade(course: VirtualCourse, distance: number, end: RouteEnd = "stop"): number {
  const { position, direction } = routeProgress(distance, course.meters, end);
  const lastGrade = course.grade.length === course.ele.length ? Math.max(0, course.grade.length - 2) : course.grade.length - 1;
  const index = Math.min(lastGrade, Math.max(0, Math.floor(Math.max(0, position - (direction === -1 ? 0.000001 : 0)) / STEP)));
  return (course.grade[index] ?? 0) * direction;
}

/**
 * One second further along the route. Missing or zero power coasts: the bike slows on the flat,
 * stops on a climb and rolls on down a descent. The caller supplies only fresh readings.
 */
export function advanceVirtualRide(ride: VirtualRide, course: VirtualCourse, settings: VirtualSettings, watts: number | null, end: RouteEnd = "stop"): VirtualRide {
  if (ride.finished) return { ...ride, speed: 0 };
  const { position } = routeProgress(ride.distance, course.meters, end);
  const index = Math.min(course.ele.length - 1, Math.max(0, Math.floor(position / STEP)));
  const road = { grade: courseGrade(course, ride.distance, end), rho: airDensity(course.ele[index] ?? 0), headwind: settings.wind };
  const speed = virtualStep(ride.speed, watts ?? 0, settings.riderKg, settings, road);
  const distance = end === "stop" ? Math.min(course.meters, ride.distance + speed) : ride.distance + speed;
  return { distance, speed, finished: end === "stop" && distance >= course.meters };
}

/** Do not invent readings for seconds missed while a timer was suspended. */
export function freshVirtualPower(watts: number | undefined, readAt: number | undefined, sampleAt: number, now: number): number | null {
  return watts !== undefined && readAt !== undefined && now - sampleAt < 1000 && now - readAt >= 0 && now - readAt <= 2000 ? watts : null;
}

/** Approximate course location at a virtual distance; generated roads have no coordinates. */
export function virtualPosition(course: VirtualCourse, distance: number, end: RouteEnd = "stop"): [number, number] | null {
  const { lat, lng } = course;
  if (!lat || !lng || lat.length < 2 || lat.length !== lng.length) return null;
  distance = routeProgress(distance, course.meters, end).position;
  const at = distance / STEP;
  const i = Math.min(Math.floor(at), lat.length - 1);
  const j = Math.min(i + 1, lat.length - 1);
  const segmentEnd = Math.min(course.meters, j * STEP);
  const segmentStart = i * STEP;
  const f = segmentEnd > segmentStart ? Math.min(1, (Math.min(course.meters, Math.max(0, distance)) - segmentStart) / (segmentEnd - segmentStart)) : 0;
  return [lat[i] + (lat[j] - lat[i]) * f, lng[i] + (lng[j] - lng[i]) * f];
}

/** Keep the actual final coordinate when a course ends between profile samples. */
export function virtualCourseFromTrack(track: Track) {
  const profile = courseProfile(track);
  const last = track.points.at(-1)!;
  if (profile.meters - (profile.lat.length - 1) * STEP < 0.01) return profile;
  return { ...profile, lat: [...profile.lat, last.lat], lng: [...profile.lng, last.lng] };
}

/** Smoothed course elevation at the rider's virtual position, in metres. */
export function virtualElevation(course: VirtualCourse, distance: number, end: RouteEnd = "stop"): number | null {
  if (!course.ele.length) return null;
  const at = routeProgress(distance, course.meters, end).position / STEP;
  const i = Math.min(Math.floor(at), course.ele.length - 1);
  const j = Math.min(i + 1, course.ele.length - 1);
  return course.ele[i] + (course.ele[j] - course.ele[i]) * Math.min(1, at - i);
}
