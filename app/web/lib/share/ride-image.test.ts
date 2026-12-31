import { describe, expect, it } from "vitest";
import { rideIntervals, type ChartStream } from "../engine/ride-detail";
import type { Workout } from "../engine/workout";
import { COLUMNS, mainSet, rideImage, type ImageRide, type ImageStream } from "./ride-image";

const FTP = 250;
const workout: Workout = {
  name: "Sweet spot 2 × 10",
  segments: [
    { kind: "ramp", duration: 300, from: 0.5, to: 0.7 },
    { kind: "steady", duration: 30, target: 1.1, opener: true },
    { kind: "steady", duration: 600, target: 0.9 },
    { kind: "steady", duration: 240, target: 0.55 },
    { kind: "steady", duration: 600, target: 0.9 },
  ],
};
const interval = workout.segments.flatMap((s, i) => Array.from({ length: s.duration }, () => i));
const watts = interval.map((i) => [150, 275, 228, 138, 222][i]);
const target = interval.map((i) => [150, 275, 225, 138, 225][i]);
const intervals = rideIntervals(workout, { interval, target, watts, heartRate: [], cadence: [] });
const chart = (over: Partial<ChartStream> = {}): ChartStream => ({ step: 1, watts, heartRate: watts.map(() => 140), cadence: null, target, ...over });
const ride: ImageRide = { name: " Sweet spot 2 × 10 ", durationSeconds: 1770, distanceMeters: 15_000, averagePower: 200, normalizedPower: 211.6, trainingStress: 35.4, averageHr: 141.2 };
const options = { ftp: FTP, maxHr: 190, units: "metric" as const, day: "Tue, Dec 1" };
const image = (r: Partial<ImageRide> = {}, s: ImageStream | null = { ...chart(), workout, intervals }) => rideImage({ ...ride, ...r }, s, options);

describe("mainSet", () => {
  it("is the repeated effort with the most time, at the power ridden, without openers", () => {
    expect(mainSet(workout, intervals)).toEqual({ reps: 2, duration: 600, watts: 225 });
  });
  it("leaves out efforts that were skipped or cut short", () => {
    const cut = intervals.map((i) => (i.index === 4 ? { ...i, ridden: 100 } : i));
    expect(mainSet(workout, cut)).toEqual({ reps: 1, duration: 600, watts: 228 });
  });
  it("is null without a workout or efforts", () => {
    expect(mainSet(null, null)).toBeNull();
    expect(mainSet({ name: "Easy", segments: [{ kind: "steady", duration: 60, target: 0.6 }] }, [])).toBeNull();
  });
});

describe("rideImage", () => {
  it("leads with the main set and shows the stored totals", () => {
    const i = image();
    expect(i).toMatchObject({ day: "Tue, Dec 1", title: "Sweet spot 2 × 10", line: "2 × 10 min at 225 W" });
    expect(i.stats.map((s) => `${s.value} ${s.unit}`.trim())).toEqual(["29 min", "212 W", "35 TSS", "141 bpm"]);
  });
  it("stands columns as tall as the power, colored by heart rate", () => {
    const heartRate = watts.map((_, i) => (i < 330 ? 100 : 175));
    const { columns, stats } = image({}, chart({ heartRate }));
    expect(columns).toHaveLength(COLUMNS);
    // The efforts are taller than the riding between them.
    expect(columns[12].height).toBeCloseTo(228 / 275, 5);
    expect(columns[22].height).toBeCloseTo(138 / 275, 5);
    expect(columns[0].heat).toBe(0);
    expect(columns[12].heat).toBeGreaterThan(0.9);
    for (const c of columns) for (const v of [c.height, c.heat]) expect(v >= 0 && v <= 1).toBe(true);
    expect(stats.find((s) => s.key)?.label).toBe("Heart rate");
  });
  it("keeps an easy ride low and cool", () => {
    const { columns } = image({}, chart({ watts: watts.map(() => 120), heartRate: watts.map(() => 110) }));
    expect(columns.every((c) => c.height < 0.5 && c.heat < 0.1)).toBe(true);
  });
  it("shows distance and average power when there was no workout", () => {
    expect(image({}, chart({ target: null })).line).toBe("15.0 km · 200 W average");
  });
  it("shows a virtual route by its climb, evenly by distance", () => {
    const virtualAltitude = Array.from({ length: 100 }, (_, i) => 100 + i * 2);
    // The first half of the time covers a tenth of the road.
    const virtualSpeed = virtualAltitude.map((_, i) => (i < 50 ? 1 : 9));
    const i = image({ distanceMeters: 500 }, chart({ virtualAltitude, virtualSpeed }));
    expect(i.line).toBe("Virtual route · 0.5 km · 198 m up");
    expect(i.columns).toHaveLength(COLUMNS);
    expect(i.columns[0].height).toBe(0);
    expect(i.columns[5].height).toBeGreaterThan(0.45);
    expect(i.columns.at(-1)!.height).toBe(1);
  });
  it("shows a flat virtual road by its power, not as an empty chart", () => {
    const virtualSpeed = watts.map(() => 10);
    for (const ripple of [0, 15]) {
      const virtualAltitude = watts.map((_, i) => 12 + (i % 2) * ripple);
      const i = image({ virtualDistance: true }, chart({ target: null, virtualAltitude, virtualSpeed }));
      expect(i.line).toBe("Virtual · 15.0 km · 200 W average");
      expect(i.columns).toEqual(image({}, chart()).columns);
    }
  });
  it("colors by power without heart rate, and keeps the color through a dropped strap", () => {
    const i = image({ averageHr: null }, chart({ heartRate: null }));
    expect(i.columns[12].heat).toBeGreaterThan(i.columns[22].heat);
    expect(i.stats.find((s) => s.key)?.label).toBe("Normalized");
    const dropped = image({}, chart({ heartRate: watts.map((_, k) => (k > 900 ? 0 : 150)) }));
    expect(new Set(dropped.columns.map((c) => c.heat)).size).toBe(1);
  });
  it("does without power, a name or a stream", () => {
    const hr = image({ averagePower: null, normalizedPower: null, distanceMeters: null, name: null }, chart({ watts: null, target: null }));
    expect(hr).toMatchObject({ title: "Ride", line: "" });
    expect(hr.columns).toHaveLength(COLUMNS);
    expect(image({}, null).columns).toEqual([]);
  });
});
