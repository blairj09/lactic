import { describe, expect, it } from "vitest";
import { RACE_WORKOUT, splitsOf } from "../engine/hyrox-session";
import type { StoredRide } from "../activities";
import { runTool } from "./tools";
import { data, state } from "./fixture";

describe("get_hyrox", () => {
  it("lists splits against the goal with the slowest gaps", () => {
    const seconds = RACE_WORKOUT.steps.map((s, i) => (i === 15 ? 900 : s.kind === "run" ? 300 : 200));
    const race = {
      id: "h1",
      source: "app",
      sport: "hyrox",
      name: "Hyrox Chicago",
      startedAt: new Date("2026-12-12T15:00:00Z"),
      durationSeconds: 5200,
      details: { hyrox: { workout: RACE_WORKOUT, splits: splitsOf(RACE_WORKOUT, seconds), goalSeconds: 85 * 60 } },
    } as unknown as StoredRide;
    const out = JSON.parse(runTool({ ...data, state: { ...state, hyrox: [race] } }, "get_hyrox", {}).content);
    expect(out.sessions).toHaveLength(1);
    expect(out.sessions[0]).toMatchObject({ name: "Hyrox Chicago", goal: "1:25:00" });
    expect(out.sessions[0].splits).toHaveLength(16);
    expect(out.sessions[0].slowest[0].step).toBe("Wall balls × 100");
  });
});
