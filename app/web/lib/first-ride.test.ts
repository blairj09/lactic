import { describe, expect, it } from "vitest";
import { firstRideDay } from "./first-ride";
import type { TrainingState } from "./training";

const on = (over: Record<string, unknown> = {}) =>
  ({ today: "2027-01-01", plan: { frame: { start: "2027-01-01" } }, rides: [], todayPlan: null, ...over }) as unknown as TrainingState;

describe("firstRideDay", () => {
  it("offers a first ride to a new rider on the plan's first day", () => {
    expect(firstRideDay(on(), false)).toBe(true);
    expect(firstRideDay(on({ today: "2026-12-30" }), false)).toBe(true);
  });

  it("leaves riders with past rides their rest day", () => {
    expect(firstRideDay(on({ rides: [{}] }), false)).toBe(false);
  });

  it("stays away later in the plan, after a ride, and when something is planned", () => {
    expect(firstRideDay(on({ today: "2027-01-02" }), false)).toBe(false);
    expect(firstRideDay(on(), true)).toBe(false);
    expect(firstRideDay(on({ todayPlan: { session: {} } }), false)).toBe(false);
  });
});
