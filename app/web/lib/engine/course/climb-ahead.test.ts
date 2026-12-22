import { describe, expect, it } from "vitest";
import { STEP } from "./profile";
import { ROUTE_START, climbParts, lastPart, planRoute, routeCourse, type RouteRide } from "./route-plan";
import { climbAhead, gainToFinish, roadClimbs } from "./climb-ahead";

/** 2 km flat, 3 km at 6%, 2 km flat, 2 km at 5% (the last 500 m at 10%), 1 km flat. */
function hills() {
  const grade = [...Array(20).fill(0), ...Array(30).fill(0.06), ...Array(20).fill(0), ...Array(15).fill(0.05), ...Array(5).fill(0.1), ...Array(10).fill(0), 0];
  const ele = [0];
  for (let i = 0; i < grade.length - 1; i++) ele.push(ele[i] + grade[i] * STEP);
  return routeCourse({ meters: (grade.length - 1) * STEP, grade, ele });
}

const at = (position: number, direction: 1 | -1 = 1): RouteRide => ({ ...ROUTE_START, position, distance: position, direction });

describe("climb ahead", () => {
  it("finds the road's climbs in the direction ridden", () => {
    const plan = planRoute(hills(), []);
    const up = roadClimbs(plan, 1);
    expect(up).toHaveLength(2);
    expect(up[0].from).toBeGreaterThanOrEqual(1800);
    expect(up[0].to).toBeLessThanOrEqual(5200);
    expect(up[0].grade).toBeCloseTo(6, 0);
    // Turned around, the same road climbs nowhere.
    expect(roadClimbs(plan, -1)).toHaveLength(0);
  });

  it("shows the climb you're on, with its stretches colored by grade", () => {
    const plan = planRoute(hills(), []);
    const v = climbAhead(plan, at(7500))!;
    expect(v.kind).toBe("on");
    expect(v.n).toBe(2);
    expect(v.until).toBeGreaterThan(0);
    expect(v.until).toBeLessThan(2000);
    expect(v.gainLeft).toBeGreaterThan(0);
    expect(v.gainLeft).toBeLessThan(v.gain);
    expect(v.stretches.at(-1)!.grade).toBeCloseTo(10, 0);
    expect(v.maxGrade).toBeGreaterThanOrEqual(9.5);
    expect(v.heights.length).toBeGreaterThan(2);
    expect(v.stretches[0].from).toBe(0);
    expect(v.stretches.at(-1)!.to).toBe(v.to - v.from);
  });

  it("shows the next climb before it starts, then the road ahead once the climbs are done", () => {
    const plan = planRoute(hills(), []);
    const next = climbAhead(plan, at(500))!;
    expect(next.kind).toBe("next");
    expect(next.n).toBe(1);
    expect(next.until).toBeGreaterThan(1000);
    const road = climbAhead(plan, at(9300))!;
    expect(road.kind).toBe("road");
    expect(road.to - road.from).toBeLessThanOrEqual(5000);
  });

  it("never counts the jump from one picked part to the next as a climb", () => {
    const course = hills();
    const plan = planRoute(course, [lastPart(course, 1000, "Last 1 km"), climbParts(course)[0]]);
    expect(roadClimbs(plan, 1)).toHaveLength(1);
  });

  it("adds up the climbing left to the finish", () => {
    const plan = planRoute(hills(), []);
    expect(gainToFinish(plan, at(0))).toBe(plan.gain);
    expect(gainToFinish(plan, at(6000))).toBeCloseTo(125, -1);
    expect(gainToFinish(plan, at(plan.meters))).toBe(0);
  });
});
