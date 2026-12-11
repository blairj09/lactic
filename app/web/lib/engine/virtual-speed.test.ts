import { describe, expect, it } from "vitest";
import { virtualDistance, virtualSpeeds } from "./virtual-speed";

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
});
