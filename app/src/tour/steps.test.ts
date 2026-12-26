import { describe, expect, it } from "vitest";
import { ALL_FEATURES } from "@/lib/features";
import { stepsFor } from "./steps";

const ids = (...a: Parameters<typeof stepsFor>) => stepsFor(...a).map((s) => s.id);

describe("tour stops", () => {
  it("walks every screen on a computer", () => {
    expect(ids("builtin", ALL_FEATURES)).toEqual(["hello", "today", "plan", "ride", "ride-pick", "ride-overlay", "progress", "health", "coach", "settings"]);
  });

  it("skips the Ride screen's parts on a phone", () => {
    expect(ids("builtin", ALL_FEATURES, true)).toEqual(["hello", "today", "plan", "ride", "progress", "health", "coach", "settings"]);
  });

  it("follows the coach mode and what's tracked", () => {
    const none = { ...ALL_FEATURES, recovery: false, weight: false };
    expect(ids("none", none)).not.toContain("health");
    expect(ids("none", none)).not.toContain("coach");
    expect(ids("external")).toContain("coach-external");
  });

  it("leaves the Ride screen out for riders who don't cycle", () => {
    expect(ids("builtin", ALL_FEATURES, false, { cycling: false, running: true, strength: true, core: true, flexibility: true })).toEqual(["hello", "today", "plan", "progress", "health", "coach", "settings"]);
  });
});
