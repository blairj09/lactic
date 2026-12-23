import { describe, expect, it } from "vitest";
import { HYROX_LIBRARY, hyroxById, hyroxMinutes, hyroxSessionFor, readHyrox, stationsOf, stepLabel } from "./hyrox-workouts";

describe("hyrox sessions", () => {
  it("keeps each session a sensible length", () => {
    for (const w of HYROX_LIBRARY) {
      expect(hyroxMinutes(w)).toBeGreaterThanOrEqual(25);
      expect(hyroxMinutes(w)).toBeLessThanOrEqual(120);
    }
    // A full simulation at a 1:25 goal is about the race plus warm-up and cool-down.
    expect(hyroxMinutes(hyroxById("hyrox-full-sim")!, 85 * 60)).toBeGreaterThan(85);
  });

  it("reads back what it stores, and refuses anything else", () => {
    for (const w of HYROX_LIBRARY) expect(readHyrox(JSON.parse(JSON.stringify(w)))).toEqual(w);
    expect(readHyrox({ id: "x", name: "x", steps: [{ kind: "station", station: "nope", amount: 5 }] })).toBeNull();
    expect(readHyrox({ id: "x", name: "x", steps: [] })).toBeNull();
    expect(readHyrox(null)).toBeNull();
  });

  it("says what each step asks", () => {
    expect(stepLabel({ kind: "run", metres: 1000 })).toBe("Run 1 km");
    expect(stepLabel({ kind: "run", metres: 500 })).toBe("Run 500 m");
    expect(stepLabel({ kind: "station", station: "wallballs", amount: 50 })).toBe("Wall balls × 50");
    expect(stepLabel({ kind: "station", station: "ski", amount: 500 })).toBe("SkiErg 500 m");
    expect(stationsOf(hyroxById("hyrox-compromised-a")!)).toBe("SkiErg, Sled push, Row, Wall balls");
  });

  it("builds to simulations and eases off for the race", () => {
    expect(hyroxSessionFor(0, 5)).toBe("hyrox-sharpen");
    expect(hyroxSessionFor(1, 5)).toBe("hyrox-taper");
    expect(hyroxSessionFor(2, 5)).toBe("hyrox-full-sim");
    expect(hyroxSessionFor(3, 5)).toBe("hyrox-half-sim");
    expect(new Set([4, 5, 6].map((w) => hyroxSessionFor(8, w))).size).toBe(3);
  });
});
