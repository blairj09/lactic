import { describe, expect, it } from "vitest";
import { virtualSpeeds } from "../engine/virtual-speed";
import { storedRidePlace } from "./stored";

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
