import { describe, expect, it } from "vitest";
import { generatedCourse, virtualCourseFromTrack } from "./virtual";
import type { Track } from "../race/track";
import { STEP } from "./profile";
import {
  CLIMB_LEAD,
  ROUTE_START,
  advanceRoute,
  climbParts,
  lastPart,
  legAt,
  metersLeft,
  ownPart,
  parseRouteBike,
  planRoute,
  pointAt,
  rideOn,
  routeCourse,
  routeSettings,
  smoothGrade,
  trainerGrade,
  wholeRoute,
} from "./route-plan";

const flat = generatedCourse("flat", 10000);
const rider = routeSettings(parseRouteBike(null), 75);

/** 2 km flat, 3 km at 6%, 2 km flat, 2 km at 5%, 1 km flat, with a made-up map. */
function hills() {
  const grade = [...Array(20).fill(0), ...Array(30).fill(0.06), ...Array(20).fill(0), ...Array(20).fill(0.05), ...Array(10).fill(0), 0];
  const ele = [0];
  for (let i = 0; i < grade.length - 1; i++) ele.push(ele[i] + grade[i] * STEP);
  const lat = ele.map((_, i) => 40 + i * 0.001);
  const lng = ele.map(() => -111);
  return routeCourse({ meters: (grade.length - 1) * STEP, grade, ele, lat, lng });
}

describe("route parts", () => {
  it("keeps the map on a part of a course file that ends between samples", () => {
    // 5,050 m north at 5% (about 9 m apart), so the course carries its true last point too.
    const points: Track["points"] = Array.from({ length: 562 }, (_, i) => ({ t: null, lat: 41.7 + i * 0.00009, lng: -111.8, ele: 1400 + i * 0.45, hr: null, watts: null, cadence: null }));
    const course = virtualCourseFromTrack({ name: "Climb", points });
    expect(course.lat.length).toBe(course.ele.length + 1);
    const plan = planRoute(course, [ownPart(course, 1000, 3000)]);
    expect(plan.course.lat).toHaveLength(plan.course.ele.length);
    expect(pointAt(plan.course, 0)?.[0]).toBeCloseTo(course.lat[10], 5);
  });

  it("finds a course's climbs and starts each one early", () => {
    const course = hills();
    const climbs = climbParts(course);
    expect(climbs.map((c) => c.name)).toEqual(["Climb 1", "Climb 2"]);
    expect(climbs[0].from).toBe(course.climbs[0].from - CLIMB_LEAD);
    expect(climbs[0].climb).toBe(true);
  });

  it("joins the picked parts in route order and counts only them", () => {
    const course = hills();
    const [c1, c2] = climbParts(course);
    const plan = planRoute(course, [lastPart(course, 1000, "Last 1 km"), c1]);
    expect(plan.legs.map((l) => l.name)).toEqual(["Climb 1", "Last 1 km"]);
    expect(plan.meters).toBe(plan.legs[0].meters + plan.legs[1].meters);
    expect(plan.meters).toBeLessThan(course.meters);
    expect(plan.course.ele.length).toBe(plan.meters / STEP + 1);
    expect(plan.course.lat?.length).toBe(plan.course.ele.length);
    expect(legAt(plan, plan.legs[1].at + 10).index).toBe(1);
    // Overlapping parts ride as one.
    expect(planRoute(course, [c1, ownPart(course, c1.from + 500, c1.to + 300)]).legs).toHaveLength(1);
    expect(planRoute(course, [c2]).gain).toBeGreaterThan(90);
  });

  it("keeps the whole course as it is", () => {
    const course = hills();
    expect(planRoute(course, [wholeRoute(course)]).course).toBe(course);
    expect(planRoute(course, []).meters).toBe(course.meters);
  });
});

describe("riding the road", () => {
  it("stops at the end when the finish asks, then rides again or turns around", () => {
    let ride = { ...ROUTE_START };
    const short = generatedCourse("flat", 1000);
    for (let s = 0; s < 200 && !ride.done; s++) ride = advanceRoute(ride, short, rider, 250, "ask");
    expect(ride.done).toBe(true);
    expect(ride.position).toBe(1000);
    expect(ride.distance).toBeCloseTo(1000, 5);
    expect(advanceRoute(ride, short, rider, 250, "ask").distance).toBe(ride.distance);
    const back = rideOn(ride, short, "turn");
    const moved = advanceRoute(back, short, rider, 250, "ask");
    expect(moved.position).toBeLessThan(1000);
    expect(metersLeft(moved, short)).toBeCloseTo(moved.position, 5);
    expect(rideOn(ride, short, "again").position).toBe(0);
  });

  it("loops and turns around without stopping", () => {
    let loop = { ...ROUTE_START };
    let turn = { ...ROUTE_START };
    const short = generatedCourse("flat", 1000);
    for (let s = 0; s < 150; s++) {
      loop = advanceRoute(loop, short, rider, 250, "loop");
      turn = advanceRoute(turn, short, rider, 250, "reverse");
    }
    expect(loop.distance).toBeGreaterThan(1000);
    expect(loop.position).toBeCloseTo(loop.distance - 1000, 3);
    expect(turn.direction).toBe(-1);
    expect(turn.position).toBeCloseTo(2000 - turn.distance, 3);
  });

  it("eases the grade between samples and the trainer's grade over seconds", () => {
    const course = hills();
    expect(smoothGrade(course, 2000)).toBeGreaterThan(0);
    expect(smoothGrade(course, 2000)).toBeLessThan(0.06);
    expect(smoothGrade(course, 3000)).toBeCloseTo(0.06, 5);
    expect(smoothGrade(flat, 500)).toBe(0);
    expect(trainerGrade(0.06, 0.5, null)).toBe(3);
    expect(trainerGrade(0.06, 0.5, 0)).toBe(1);
    expect(trainerGrade(0.06, 0.5, 2.5)).toBe(3);
  });

  it("softens descents so there's still something to pedal against", () => {
    expect(trainerGrade(-0.02, 1, null)).toBe(-1);
    expect(trainerGrade(-0.08, 1, null)).toBe(-2);
    expect(trainerGrade(-0.02, 0.5, null)).toBe(-0.5);
    expect(trainerGrade(0.08, 1, null)).toBe(8);
  });
});

describe("the rider's bike", () => {
  it("reads saved choices and falls back to the defaults", () => {
    expect(parseRouteBike({ feel: 0.75, position: "aero", tires: "gravel", wind: "headwind", bikeKg: 9 })).toEqual({ feel: 0.75, bikeKg: 9, position: "aero", tires: "gravel", wind: "headwind" });
    expect(parseRouteBike({ feel: 5, position: "sideways" })).toEqual(parseRouteBike(undefined));
    expect(routeSettings(parseRouteBike({ position: "aero" }), 70).cda).toBe(0.25);
  });
});
