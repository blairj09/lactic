// Virtual progress uses the same steady-state physics as course pacing, once per recorded second.
import { airDensity, speedFor } from "./pacing";
import { STEP } from "./profile";

export interface VirtualCourse { meters: number; grade: readonly number[]; ele: readonly number[] }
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
  if (ride.finished) return ride;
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
