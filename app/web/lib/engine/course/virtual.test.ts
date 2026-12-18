import { describe, expect, it } from "vitest";
import { advanceVirtualRide, generatedCourse, type VirtualRide } from "./virtual";
import { virtualDistance, virtualSpeeds } from "../virtual-speed";

const start: VirtualRide = { distance: 0, speed: 0, finished: false };
const settings = { riderKg: 75, bikeKg: 8.5, cda: 0.32, crr: 0.0045, wind: 0 };

describe("virtual rides", () => {
  it("advances on fresh power and coasts down without it", () => {
    const course = generatedCourse("flat", 100000);
    let moving = start;
    for (let i = 0; i < 120; i++) moving = advanceVirtualRide(moving, course, settings, 200);
    expect(moving.distance).toBeGreaterThan(0);
    expect(moving.speed).toBeGreaterThan(0);
    for (const watts of [null, 0]) {
      const coasting = advanceVirtualRide(moving, course, settings, watts);
      expect(coasting.speed).toBeGreaterThan(0);
      expect(coasting.speed).toBeLessThan(moving.speed);
      expect(coasting.distance).toBeGreaterThan(moving.distance);
    }
  });
  it("matches the flat-road model on a flat route", () => {
    const course = generatedCourse("flat", 100000);
    let ride = start;
    const watts = Array.from({ length: 300 }, () => 200);
    for (const w of watts) ride = advanceVirtualRide(ride, course, settings, w);
    expect(ride.distance).toBeCloseTo(virtualDistance(virtualSpeeds(watts, 75)), 6);
  });
  it("climbs slower than the flat and rolls down a descent without pedalling", () => {
    const ride = (grade: number, watts: number) => {
      const course = { meters: 100000, grade: Array(1000).fill(grade), ele: Array(1001).fill(0) };
      let r = start;
      for (let i = 0; i < 120; i++) r = advanceVirtualRide(r, course, settings, watts);
      return r;
    };
    expect(ride(0.06, 200).speed).toBeLessThan(ride(0, 200).speed);
    expect(ride(-0.05, 0).speed).toBeGreaterThan(5);
  });
  it("clamps at the finish and does not move afterward", () => {
    const course = generatedCourse("flat", 1000);
    const finish = advanceVirtualRide({ distance: 999, speed: 8, finished: false }, course, settings, 300);
    expect(finish).toMatchObject({ distance: 1000, finished: true });
    expect(advanceVirtualRide(finish, course, settings, 300)).toMatchObject({ distance: 1000, speed: 0, finished: true });
  });
  it("generates repeatable bounded terrain", () => {
    const hills = generatedCourse("rolling", 5000);
    expect(hills).toEqual(generatedCourse("rolling", 5000));
    expect(hills.grade.some((grade) => grade > 0)).toBe(true);
    expect(hills.grade.some((grade) => grade < 0)).toBe(true);
    expect(Math.max(...hills.grade.map(Math.abs))).toBeLessThanOrEqual(0.12);
  });
});

it("does not use stale or backfilled power readings", async () => {
  const { freshVirtualPower } = await import("./virtual");
  expect(freshVirtualPower(200, 10000, 10000, 10000)).toBe(200);
  expect(freshVirtualPower(200, 7000, 10000, 10000)).toBeNull();
  expect(freshVirtualPower(200, 10000, 8000, 10000)).toBeNull();
});

it("uses the final real grade on an imported partial segment", async () => {
  const { courseGrade } = await import("./virtual");
  expect(courseGrade({ meters: 250, grade: [0.03, 0.05, 0], ele: [0, 3, 8] }, 220)).toBe(0.05);
});

it("interpolates virtual positions along a course and clamps at the finish", async () => {
  const { virtualPosition } = await import("./virtual");
  const course = { meters: 200, grade: [0, 0], ele: [0, 0, 0], lat: [40, 40.01, 40.02], lng: [-105, -105.01, -105.02] };
  expect(virtualPosition(course, 50)![0]).toBeCloseTo(40.005);
  expect(virtualPosition(course, 50)![1]).toBeCloseTo(-105.005);
  expect(virtualPosition(course, 300)).toEqual([40.02, -105.02]);
  expect(virtualPosition(generatedCourse("rolling", 1000), 50)).toBeNull();
});

it("uses the actual end of a partial final course segment", async () => {
  const { virtualPosition } = await import("./virtual");
  const course = { meters: 250, grade: [0, 0, 0], ele: [0, 0, 0], lat: [40, 40.01, 40.02, 40.03], lng: [-105, -105.01, -105.02, -105.03] };
  expect(virtualPosition(course, 250)![0]).toBeCloseTo(40.03, 6);
  expect(virtualPosition(course, 225)![0]).toBeCloseTo(40.025, 6);
});

it("loops with cumulative distance and reverses direction and grade at each end", async () => {
  const { routeProgress, courseGrade } = await import("./virtual");
  const course = { meters: 1000, grade: Array(10).fill(0.05), ele: Array(11).fill(0) };
  expect(routeProgress(1050, 1000, "loop")).toEqual({ position: 50, direction: 1 });
  expect(routeProgress(1050, 1000, "reverse")).toEqual({ position: 950, direction: -1 });
  expect(routeProgress(2050, 1000, "reverse")).toEqual({ position: 50, direction: 1 });
  expect(courseGrade(course, 1050, "reverse")).toBe(-0.05);
  const result = advanceVirtualRide({ distance: 999, speed: 8, finished: false }, course, settings, 300, "loop");
  expect(result.distance).toBeGreaterThan(1000);
  expect(result.finished).toBe(false);
});

it("records looped and reversed positions and elevation at total distance", async () => {
  const { virtualPosition, virtualElevation } = await import("./virtual");
  const course = { meters: 200, grade: [0.05, 0.05], ele: [0, 5, 10], lat: [40, 40.01, 40.02], lng: [-105, -105.01, -105.02] };
  expect(virtualPosition(course, 250, "loop")![0]).toBeCloseTo(40.005, 6);
  expect(virtualPosition(course, 250, "reverse")![0]).toBeCloseTo(40.015, 6);
  expect(virtualElevation(course, 250, "reverse")).toBeCloseTo(7.5);
});

it("keeps the recorded distance increasing while the reversed route retraces", async () => {
  const { virtualPosition } = await import("./virtual");
  const { encodeRideFit } = await import("../../fit/encode");
  const { decodeFit } = await import("../../fit/decode");
  const course = { meters: 200, grade: [0, 0], ele: [0, 0, 0], lat: [40, 40.01, 40.02], lng: [-105, -105.01, -105.02] };
  const distances = [100, 200, 300];
  const route = distances.map((distance, second): [number, number, number] => [...virtualPosition(course, distance, "reverse")!, second]);
  const fit = decodeFit(encodeRideFit({ startedAt: new Date("2026-01-01T00:00:00Z"), watts: [200, 200, 200], cadence: [], heartRate: [], speeds: [100, 100, 100], route }));
  expect(fit.records.map((r) => r.distance)).toEqual(distances);
  expect(fit.records[0].lat).toBeCloseTo(fit.records[2].lat!, 5);
  expect(fit.records[1].lat).toBeGreaterThan(fit.records[2].lat!);
});
