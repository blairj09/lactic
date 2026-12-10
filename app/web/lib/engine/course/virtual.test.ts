import { describe, expect, it } from "vitest";
import { advanceVirtualRide, generatedCourse, type VirtualRide } from "./virtual";

const start: VirtualRide = { distance: 0, speed: 0, finished: false };
const settings = { riderKg: 75, bikeKg: 8.5, cda: 0.32, crr: 0.0045, wind: 0 };

describe("virtual rides", () => {
  it("advances on fresh power and stops without it", () => {
    const course = generatedCourse("flat", 1000);
    const moving = advanceVirtualRide(start, course, settings, 200);
    expect(moving.distance).toBeGreaterThan(0);
    expect(moving.speed).toBeGreaterThan(0);
    expect(advanceVirtualRide(moving, course, settings, null)).toEqual({ ...moving, speed: 0 });
    expect(advanceVirtualRide(moving, course, settings, 0)).toEqual({ ...moving, speed: 0 });
  });
  it("clamps at the finish and does not move afterward", () => {
    const course = generatedCourse("flat", 1000);
    const finish = advanceVirtualRide({ distance: 999, speed: 0, finished: false }, course, settings, 300);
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
