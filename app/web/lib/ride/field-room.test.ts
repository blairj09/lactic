import { describe, expect, it } from "vitest";
import type { Workout } from "../engine/workout";
import { fieldRoom } from "./field-room";

const workout: Workout = {
  name: "Test",
  segments: [
    { kind: "steady", duration: 600, target: 0.6 },
    { kind: "steady", duration: 60, target: 1.2 },
  ],
};
const ride = { workout, duration: 5400, open: false };
const sprints: Workout = { name: "Sprints", segments: [...workout.segments, { kind: "steady", duration: 15, target: 2.5 }] };

describe("fieldRoom", () => {
  it("leaves room for a 4-digit sprint in live power, 3 digits in averages", () => {
    expect(fieldRoom({ metric: "power" }, ride)).toEqual(["0000"]);
    expect(fieldRoom({ metric: "so_far.power" }, ride)).toEqual(["000"]);
    expect(fieldRoom({ custom: { metric: "power", window: 10, agg: "avg", label: "10s" } }, ride)).toEqual(["0000"]);
    expect(fieldRoom({ custom: { metric: "power", window: 10, agg: "avg", label: "10s", asPercentOf: "ftp" } }, ride)).toEqual(["000"]);
  });

  it("sizes countdowns by the workout's longest, and count-ups past an hour", () => {
    expect(fieldRoom({ metric: "interval.left" }, ride)).toEqual(["00:00"]);
    expect(fieldRoom({ metric: "workout.to_go" }, ride)).toEqual(["0:00:00"]);
    expect(fieldRoom({ metric: "interval.left" }, { ...ride, open: true })).toEqual(["0:00:00"]);
  });

  it("keeps room for a target's words only when the workout has them", () => {
    expect(fieldRoom({ metric: "power.target" }, ride)).toEqual(["000"]);
    expect(fieldRoom({ metric: "power.target" }, { ...ride, workout: sprints })).toEqual(["000", "All out"]);
  });

  it("leaves plugin fields to grow on their own", () => {
    expect(fieldRoom({ metric: "plugin.demo.balance" }, ride)).toEqual([]);
  });
});
