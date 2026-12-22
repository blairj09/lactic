import { describe, expect, it } from "vitest";
import { STEP } from "../engine/course/profile";
import { ROUTE_START, climbParts, lastPart, planRoute, routeCourse, type RouteRide } from "../engine/course/route-plan";
import { partDone, routeLive, routeNumbers, routePath, routesKey, splitPath } from "./route-live";

function hills() {
  const grade = [...Array(20).fill(0), ...Array(30).fill(0.06), ...Array(20).fill(0), ...Array(20).fill(0.05), ...Array(10).fill(0), 0];
  const ele = [0];
  for (let i = 0; i < grade.length - 1; i++) ele.push(ele[i] + grade[i] * STEP);
  return routeCourse({ meters: (grade.length - 1) * STEP, grade, ele });
}

describe("route live", () => {
  it("names the part, the distance to the top and what's next", () => {
    const course = hills();
    const plan = planRoute(course, [climbParts(course)[0], lastPart(course, 1000, "Last 1 km")]);
    const ride: RouteRide = { ...ROUTE_START, position: 1500, distance: 1500 };
    const live = routeLive("Test", plan, ride, "metric");
    expect(live.title).toBe("Test · Climb 1");
    expect(live.progress).toBe(`Part 1 of 2 · 1.5 of ${(plan.meters / 1000).toFixed(1)} km`);
    expect(live.ahead).toMatch(/to the top$/);
    expect(live.then).toBe("Then Last 1 km");
    expect(live.legs).toHaveLength(2);
    expect(live.grade).toBeGreaterThan(5);
    expect(partDone(plan, 0, 2480, "metric")).toEqual({ title: "Climb 1 done · 41:20", line: expect.stringMatching(/^Skipping .* km to Last 1 km · keep pedaling$/) });
    expect(partDone(plan, 1, 100, "metric")).toBeNull();
  });

  it("shows one route plainly", () => {
    const course = hills();
    const live = routeLive("Hills", planRoute(course, []), ROUTE_START, "imperial");
    expect(live.title).toBe("Hills");
    expect(live.then).toBeNull();
    expect(live.ahead).toMatch(/mi to the finish$/);
  });

  it("joins the picked parts into an even path for the overlay's map", () => {
    const course = hills();
    const lat = course.ele.map((_, i) => 40 + i * 0.001);
    const lng = course.ele.map(() => -111);
    const mapped = { ...course, lat, lng };
    const plan = planRoute(mapped, [climbParts(mapped)[0]]);
    const path = routePath(plan, 10)!;
    expect(path).toHaveLength(10);
    expect(path[0][0]).toBeLessThan(path[9][0]);
    expect(path.every(([, g]) => g === -111)).toBe(true);
    expect(routePath(planRoute(course, [climbParts(course)[0]]))).toBeNull();
  });

  it("splits the map's road at the rider", () => {
    const path: [number, number][] = [[0, 0], [1, 0], [2, 0], [3, 0]];
    const { ridden, ahead, here } = splitPath(path, 0.5);
    expect(here).toEqual([1.5, 0]);
    expect(ridden).toEqual([[0, 0], [1, 0], [1.5, 0]]);
    expect(ahead).toEqual([[1.5, 0], [2, 0], [3, 0]]);
    expect(splitPath(path, 1).here).toEqual([3, 0]);
  });
});

describe("routes key", () => {
  const profile = () => ({ meters: 1000, grade: [0, 0.02], ele: [100, 120], lat: [45, 45.01], lng: [-111, -111.01], hasElevation: true });
  it("is the same for the same routes loaded again", () => {
    expect(routesKey([{ id: "a", name: "A", profile: profile() }], [{ id: "b", name: "B", drawn: false, profile: profile() }])).toBe(
      routesKey([{ id: "a", name: "A", profile: profile() }], [{ id: "b", name: "B", drawn: false, profile: profile() }]),
    );
  });
  it("changes when a route's road changes", () => {
    const before = routesKey([], [{ id: "b", name: "B", drawn: true, profile: profile() }]);
    expect(routesKey([], [{ id: "b", name: "B", drawn: true, profile: { ...profile(), meters: 1200 } }])).not.toBe(before);
    expect(routesKey([], [{ id: "b", name: "B2", drawn: true, profile: profile() }])).not.toBe(before);
  });
});

describe("route live climb", () => {
  it("carries the climb view, distance and climbing left for the fields", () => {
    const course = hills();
    const plan = planRoute(course, []);
    const live = routeLive("Hills", plan, { ...ROUTE_START, position: 2500, distance: 2500 }, "metric");
    expect(live.climb?.kind).toBe("on");
    expect(live.climb?.title).toBe("Climb 1");
    expect(live.climb?.line).toMatch(/km · 6\.0% avg · max 6%$/);
    expect(live.toTop).toBe(true);
    expect(live.toGo).toBeGreaterThan(2000);
    expect(live.gainLeft).toBeGreaterThan(0);
    expect(live.legs[0].grades).toHaveLength(live.legs[0].pts.length - 1);
    expect(routeNumbers(live)).toMatchObject({ toTop: true, climb: 1 });
  });
});
