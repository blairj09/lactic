// The speed-ups in workout.ts and activity.ts must give exactly what the plain versions gave.

import { describe, expect, it } from "vitest";
import { plannedStress, ramp, steady, targetAt, workoutDuration, type Workout } from "./workout";
import { WORKOUT_LIBRARY } from "./workout-library";
import { localDate } from "./activity";
import { localMinute } from "../daytime-data";

/** plannedStress as it was: targetAt from the start for every second. */
function plainStress(workout: Workout): number {
  const seconds = Math.floor(workoutDuration(workout));
  if (seconds < 30) return 0;
  const samples = Array.from({ length: seconds }, (_, t) => targetAt(workout, t) ?? 0);
  let sum = 0;
  for (let i = 0; i < 30; i++) sum += samples[i];
  let fourth = (sum / 30) ** 4;
  for (let i = 30; i < samples.length; i++) {
    sum += samples[i] - samples[i - 30];
    fourth += (sum / 30) ** 4;
  }
  const np = (fourth / (samples.length - 29)) ** 0.25;
  return ((seconds * np * np) / 3600) * 100;
}

describe("plannedStress", () => {
  it("matches the plain version on every library workout", () => {
    for (const w of WORKOUT_LIBRARY) expect(plannedStress(w.workout)).toBe(plainStress(w.workout));
  });

  it("matches with odd segment lengths, free ride and zero-length segments", () => {
    const workouts: Workout[] = [
      { name: "a", segments: [ramp(90.5, 0.4, 0.8), steady(0, 1.2), steady(45.25, 1.05), { kind: "freeRide", duration: 61.7 }, ramp(0, 0.5, 0.9), steady(300, 0.6)] },
      { name: "b", segments: [steady(29, 1)] },
      { name: "c", segments: [steady(30, 1)] },
      { name: "d", segments: [] },
      { name: "e", segments: [{ kind: "freeRide", duration: 600 }] },
    ];
    for (const w of workouts) expect(plannedStress(w)).toBe(plainStress(w));
  });
});

describe("localDate", () => {
  const plain = (d: Date, tz: string) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);

  it("gives the same day as a fresh formatter, asked once or many times, across zones and DST", () => {
    const zones = ["America/Denver", "Europe/London", "Pacific/Auckland", "UTC", "Asia/Kolkata"];
    const start = Date.UTC(2026, 2, 1);
    for (let round = 0; round < 2; round++)
      for (const tz of zones)
        for (let h = 0; h < 24 * 60; h += 7) {
          const d = new Date(start + h * 3_600_000);
          expect(localDate(d, tz)).toBe(plain(d, tz));
        }
  });

  it("still refuses an invalid date", () => {
    expect(() => localDate(new Date("nope"), "UTC")).toThrow();
  });
});

describe("localMinute", () => {
  it("matches a fresh formatter", () => {
    const plain = (d: Date, tz: string) => {
      const parts = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d);
      const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
      return get("hour") * 60 + get("minute");
    };
    for (const tz of ["America/Denver", "Asia/Kathmandu", "UTC"])
      for (let m = 0; m < 3000; m += 37) {
        const d = new Date(Date.UTC(2026, 10, 1, 0, m));
        expect(localMinute(d, tz)).toBe(plain(d, tz));
      }
  });
});
