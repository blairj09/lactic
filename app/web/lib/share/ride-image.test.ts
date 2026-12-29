import { describe, expect, it } from "vitest";
import { rideIntervals, type ChartStream } from "../engine/ride-detail";
import type { Workout } from "../engine/workout";
import { mainSet, rideImage, type ImageRide, type ImageStream } from "./ride-image";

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
const options = { ftp: FTP, units: "metric" as const, day: "Tue, Dec 1" };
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
  it("draws one block per steady target, inside the chart", () => {
    const { chart: c } = image();
    if (c.kind !== "power") throw new Error("no power chart");
    expect(c.blocks).toHaveLength(5);
    expect(c.blocks[2]).toMatchObject({ from: 330 / 1770, to: 930 / 1770, zone: 3 + Number(0.9 >= 0.87) });
    for (const v of [...c.power!, ...c.blocks.map((b) => b.height)]) expect(v).toBeLessThanOrEqual(1);
  });
  it("draws what was ridden when nothing was asked for", () => {
    const i = image({}, chart({ target: null }));
    expect(i.line).toBe("15.0 km · 200 W average");
    expect(i.chart.kind === "power" && i.chart.blocks.length).toBeGreaterThan(3);
  });
  it("shows a virtual route by its climb, evenly by distance", () => {
    const virtualAltitude = Array.from({ length: 100 }, (_, i) => 100 + i * 2);
    const i = image({ distanceMeters: 500 }, chart({ virtualAltitude, virtualSpeed: virtualAltitude.map(() => 5) }));
    expect(i.line).toBe("Virtual route · 0.5 km · 198 m up");
    if (i.chart.kind !== "route") throw new Error("no route");
    expect(i.chart.profile[0]).toBe(0);
    expect(i.chart.profile.at(-1)).toBe(1);
  });
  it("does without heart rate, power or a stream", () => {
    const hr = image({ averagePower: null, normalizedPower: null, distanceMeters: null, name: null }, chart({ watts: null, target: null }));
    expect(hr).toMatchObject({ title: "Ride", line: "", chart: { kind: "power", blocks: [], power: null } });
    expect(image({ averageHr: null }, chart({ heartRate: null })).chart).toMatchObject({ heart: null });
    expect(image({}, null).chart).toEqual({ kind: "none" });
  });
});
