import { describe, expect, it } from "vitest";
import { ROAD_BIKE, virtualDistance, virtualSpeeds, virtualStep } from "./virtual-speed";

const hold = (watts: number, seconds: number) => Array.from({ length: seconds }, () => watts);

describe("virtual speed", () => {
  it("settles at a road speed for steady power", () => {
    const speeds = virtualSpeeds(hold(200, 300), 75);
    const kmh = speeds.at(-1)! * 3.6;
    // About 32 km/h for 200 W on the hoods, flat and windless.
    expect(kmh).toBeGreaterThan(30);
    expect(kmh).toBeLessThan(35);
  });

  it("goes faster with more power and slower for a heavier rider", () => {
    const at = (watts: number, kg: number) => virtualSpeeds(hold(watts, 300), kg).at(-1)!;
    expect(at(300, 75)).toBeGreaterThan(at(200, 75));
    expect(at(200, 75)).toBeGreaterThan(at(200, 100));
  });

  it("starts from a standstill and coasts down when pedalling stops", () => {
    const speeds = virtualSpeeds([...hold(200, 300), ...hold(0, 120)], 75);
    expect(speeds[0]).toBeLessThan(3);
    expect(speeds[301]).toBeGreaterThan(speeds[300] * 0.9);
    expect(speeds.at(-1)!).toBeLessThan(speeds[300] / 2);
  });

  it("uses a typical weight when it isn't known, and ignores bad readings", () => {
    expect(virtualSpeeds(hold(200, 60), null)).toEqual(virtualSpeeds(hold(200, 60), 75));
    expect(virtualSpeeds([Number.NaN, -50, 0], 75)).toEqual([0, 0, 0]);
  });

  it("covers the same ground with samples every 5 seconds", () => {
    const perSecond = virtualDistance(virtualSpeeds(hold(200, 600), 75));
    const fiveSeconds = virtualDistance(virtualSpeeds(hold(200, 120), 75, 5), 5);
    expect(Math.abs(fiveSeconds - perSecond) / perSecond).toBeLessThan(0.02);
    // An hour at 200 W is about 31 to 34 km.
    const hour = virtualDistance(virtualSpeeds(hold(200, 3600), 75));
    expect(hour).toBeGreaterThan(30_000);
    expect(hour).toBeLessThan(35_000);
  });

  it("slows on a climb, carries speed down a descent, and feels wind and thin air", () => {
    const settle = (road: Parameters<typeof virtualStep>[4], watts = 200) => {
      let v = 0;
      for (let i = 0; i < 300; i++) v = virtualStep(v, watts, 75, ROAD_BIKE, road);
      return v;
    };
    const flat = settle({});
    expect(flat).toBeCloseTo(virtualSpeeds(hold(200, 300), 75).at(-1)!, 6);
    // About 10 km/h up 8% at 200 W.
    expect(settle({ grade: 0.08 }) * 3.6).toBeGreaterThan(8);
    expect(settle({ grade: 0.08 }) * 3.6).toBeLessThan(13);
    expect(settle({ grade: -0.05 }, 0)).toBeGreaterThan(flat);
    expect(settle({ headwind: 5 })).toBeLessThan(flat);
    expect(settle({ headwind: -5 })).toBeGreaterThan(flat);
    expect(settle({ rho: 1.0 })).toBeGreaterThan(flat);
  });

  it("goes slower with a draggier, heavier bike", () => {
    let road = 0, upright = 0;
    for (let i = 0; i < 300; i++) {
      road = virtualStep(road, 200, 75, ROAD_BIKE);
      upright = virtualStep(upright, 200, 75, { cda: 0.45, crr: 0.006, bikeKg: 14 });
    }
    expect(upright).toBeLessThan(road);
  });
});
