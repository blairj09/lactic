import { describe, expect, it } from "vitest";
import { virtualSpeeds } from "../engine/virtual-speed";
import { chartStream } from "../engine/ride-detail";
import { decodeFit } from "./decode";
import { encodeRideFit } from "./encode";
import { storedRidePlace, storedRideSamples } from "./stored";

const watts = [200, 200, 200];

describe("storedRidePlace", () => {
  it("keeps a route ride's own speed, elevation and course positions", () => {
    const place = storedRidePlace({ source: "app", step: 5, watts, virtualSpeed: [8, 9, 9], virtualAltitude: [10, 11, 12], virtualRoute: [[40, -105, 0]] }, 75);
    expect(place).toEqual({ indoor: true, route: [[40, -105, 0]], speeds: [8, 9, 9], altitudes: [10, 11, 12] });
  });

  it("gives other rides ridden in Lactic flat-road speed", () => {
    expect(storedRidePlace({ source: "app", step: 5, watts }, 75)).toEqual({ indoor: true, route: null, speeds: virtualSpeeds(watts, 75, 5), altitudes: null });
  });

  it("leaves imported and outdoor rides with what their own file had", () => {
    expect(storedRidePlace({ source: "intervals", step: 1, watts }, 75).speeds).toBeNull();
    const outdoor = storedRidePlace({ source: "app", step: 1, watts, route: [[40, -105, 0]] }, 75);
    expect(outdoor).toEqual({ indoor: false, route: [[40, -105, 0]], speeds: null, altitudes: null });
  });

  it("keeps an imported virtual ride's speed", () => {
    expect(storedRidePlace({ source: "zwift_fit", step: 1, watts, virtualSpeed: [8, 8, 8] }, 75).speeds).toEqual([8, 8, 8]);
  });
});

describe("storedRideSamples", () => {
  // A sprint: 1579 W for one second, 1276 W over its 5 s point.
  const seconds = {
    watts: [200, 200, 200, 200, 200, 1000, 1300, 1579, 1401, 1100, 200, 200],
    heartRate: [140, 140, 140, 140, 140, 150, 155, 160, 165, 170, 171, 171],
    cadence: Array.from({ length: 12 }, () => 90),
  };
  const stream = chartStream(seconds);
  const fitOf = (ride: Parameters<typeof storedRideSamples>[0]) => decodeFit(encodeRideFit({ startedAt: new Date("2026-12-28T15:00:00Z"), ...storedRideSamples(ride, 75)! }));

  it("writes every second of a ride recorded here", () => {
    const fit = fitOf({ ...stream, source: "app", seconds });
    expect(fit.records.map((r) => r.power)).toEqual(seconds.watts);
    expect(fit.totalTimerSeconds).toBe(12);
    expect(fit.maxPower).toBe(1579);
  });

  it("puts the max right on a ride with only 5 s means", () => {
    const fromPeaks = fitOf({ ...stream, source: "app" });
    expect(fromPeaks.records.map((r) => r.power)).toEqual([200, 1276, 200]);
    expect(fromPeaks.maxPower).toBe(1579);
    expect(fromPeaks.laps[0].maxPower).toBe(1579);
    expect(fitOf({ ...stream, peaks: null, bestSecond: 1579, source: "app" }).maxPower).toBe(1579);
  });

  it("spreads a virtual route's speed and elevation over the seconds", () => {
    const samples = storedRideSamples({ ...stream, source: "app", seconds, virtualSpeed: [8, 9, 10], virtualAltitude: [100, 105, 107] }, 75)!;
    expect(samples.speeds).toEqual([8, 8, 8, 8, 8, 9, 9, 9, 9, 9, 10, 10]);
    expect(samples.altitudes!.map((a) => Math.round(a * 10) / 10)).toEqual([100, 100, 100, 100, 100, 101, 102, 103, 104, 105, 106, 107]);
  });

  it("ignores seconds that don't cover the ride, and has nothing for an empty one", () => {
    expect(storedRideSamples({ ...stream, source: "app", seconds: { watts: [1], heartRate: [1], cadence: [1] } }, 75)!.stepSeconds).toBe(5);
    expect(storedRideSamples({ source: "app", step: 5, watts: null, heartRate: null, cadence: null }, 75)).toBeNull();
  });
});
