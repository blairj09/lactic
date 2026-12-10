// Virtual progress uses the same steady-state physics as course pacing, once per recorded second.
import { airDensity, speedFor } from "./pacing";
import { STEP, courseProfile } from "./profile";
import type { Track } from "../race/track";

export interface VirtualCourse { meters: number; grade: readonly number[]; ele: readonly number[]; lat?: readonly number[]; lng?: readonly number[] }
export interface VirtualRide { distance: number; speed: number; finished: boolean }
export interface VirtualSettings { riderKg: number; bikeKg: number; cda: number; crr: number; wind: number }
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

export function courseGrade(course: VirtualCourse, distance: number): number {
  const lastGrade = course.grade.length === course.ele.length ? Math.max(0, course.grade.length - 2) : course.grade.length - 1;
  const index = Math.min(lastGrade, Math.max(0, Math.floor(distance / STEP)));
  return course.grade[index] ?? 0;
}

/** Missing and zero power do not move the rider; the caller supplies only fresh readings. */
export function advanceVirtualRide(ride: VirtualRide, course: VirtualCourse, settings: VirtualSettings, watts: number | null): VirtualRide {
  if (ride.finished) return { ...ride, speed: 0 };
  if (watts === null || !Number.isFinite(watts) || watts <= 0 || !(settings.riderKg > 0)) return { ...ride, speed: 0 };
  const index = Math.min(course.ele.length - 1, Math.max(0, Math.floor(ride.distance / STEP)));
  const speed = speedFor(watts, courseGrade(course, ride.distance), settings.riderKg + settings.bikeKg,
    { bikeKg: settings.bikeKg, cda: settings.cda, crr: settings.crr, maxKmh: 65 }, airDensity(course.ele[index] ?? 0), settings.wind);
  const distance = Math.min(course.meters, ride.distance + speed);
  return { distance, speed, finished: distance >= course.meters };
}

/** Do not invent readings for seconds missed while a timer was suspended. */
export function freshVirtualPower(watts: number | undefined, readAt: number | undefined, sampleAt: number, now: number): number | null {
  return watts !== undefined && readAt !== undefined && now - sampleAt < 1000 && now - readAt >= 0 && now - readAt <= 2000 ? watts : null;
}

/** Approximate course location at a virtual distance; generated roads have no coordinates. */
export function virtualPosition(course: VirtualCourse, distance: number): [number, number] | null {
  const { lat, lng } = course;
  if (!lat || !lng || lat.length < 2 || lat.length !== lng.length) return null;
  const at = Math.max(0, Math.min(course.meters, distance)) / STEP;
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
export function virtualElevation(course: VirtualCourse, distance: number): number | null {
  if (!course.ele.length) return null;
  const at = Math.max(0, Math.min(course.meters, distance)) / STEP;
  const i = Math.min(Math.floor(at), course.ele.length - 1);
  const j = Math.min(i + 1, course.ele.length - 1);
  return course.ele[i] + (course.ele[j] - course.ele[i]) * Math.min(1, at - i);
}
