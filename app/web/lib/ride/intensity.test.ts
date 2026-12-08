import { describe, expect, it } from "vitest";
import { intervals, ramp, steady, targetAt, workoutDuration, type Workout } from "../engine/workout";
import { addIntensityChange, intensityAt, riddenProfile, riddenWorkout } from "./intensity";

const workout: Workout = {
  name: "Test",
  segments: [steady(600, 0.6), steady(300, 1), steady(300, 0.5), ramp(200, 0.5, 0.7)],
};

/** Bumped to 105% at 650 s (inside the first effort), back to 100% at 750 s. */
function bumped() {
  let changes = addIntensityChange([], 0, 100);
  changes = addIntensityChange(changes, 650, 105);
  return addIntensityChange(changes, 750, 100);
}

describe("intensity changes", () => {
  it("records steps, folds quick taps and drops a tap back", () => {
    let changes = addIntensityChange([], 0, 100);
    changes = addIntensityChange(changes, 100, 101);
    changes = addIntensityChange(changes, 101, 102);
    expect(changes).toEqual([
      { at: 0, percent: 100 },
      { at: 100, percent: 102 },
    ]);
    changes = addIntensityChange(changes, 200, 103);
    changes = addIntensityChange(changes, 201, 102);
    expect(changes).toEqual([
      { at: 0, percent: 100 },
      { at: 100, percent: 102 },
    ]);
  });

  it("before the start only sets the opening intensity", () => {
    expect(addIntensityChange([{ at: 0, percent: 100 }], 0, 95)).toEqual([{ at: 0, percent: 95 }]);
  });

  it("replaces what was recorded after a jump back", () => {
    const changes = addIntensityChange(bumped(), 700, 110);
    expect(changes).toEqual([
      { at: 0, percent: 100 },
      { at: 650, percent: 105 },
      { at: 700, percent: 110 },
    ]);
  });

  it("shows the past as ridden and the rest at the intensity now", () => {
    const changes = addIntensityChange([], 0, 100);
    const now = addIntensityChange(changes, 650, 105);
    expect(intensityAt(now, 100, 700, 105)).toBe(100);
    expect(intensityAt(now, 660, 700, 105)).toBe(105);
    expect(intensityAt(now, 2000, 700, 105)).toBe(105);
  });
});

describe("the chart's profile", () => {
  it("keeps a bump that came and went inside its stretch only", () => {
    const profile = riddenProfile(workout, bumped(), 1000, 100);
    expect(workoutDuration(profile)).toBe(workoutDuration(workout));
    expect(targetAt(profile, 100)).toBeCloseTo(0.6);
    expect(targetAt(profile, 640)).toBeCloseTo(1);
    expect(targetAt(profile, 700)).toBeCloseTo(1.05);
    expect(targetAt(profile, 800)).toBeCloseTo(1);
    expect(targetAt(profile, 1100)).toBeCloseTo(0.5);
    // Only the effort is cut: at 650 and 750.
    expect(profile.segments).toHaveLength(workout.segments.length + 2);
  });

  it("shows what's ahead at the intensity now", () => {
    const changes = addIntensityChange(addIntensityChange([], 0, 100), 650, 110);
    const profile = riddenProfile(workout, changes, 700, 110);
    expect(targetAt(profile, 100)).toBeCloseTo(0.6);
    expect(targetAt(profile, 680)).toBeCloseTo(1.1);
    expect(targetAt(profile, 1000)).toBeCloseTo(0.55);
    expect(targetAt(profile, 1300)).toBeCloseTo(0.6 * 1.1);
  });

  it("cuts a ramp along its line", () => {
    const changes = addIntensityChange(addIntensityChange([], 0, 100), 1300, 110);
    const profile = riddenProfile(workout, changes, 1350, 110);
    expect(targetAt(profile, 1250)).toBeCloseTo(0.55);
    expect(targetAt(profile, 1300)).toBeCloseTo(0.6 * 1.1);
    expect(targetAt(profile, 1399)).toBeCloseTo((0.5 + (0.2 * 199) / 200) * 1.1);
  });

  it("is the workout scaled by the intensity before the ride starts", () => {
    const profile = riddenProfile(workout, [], 0, 90);
    expect(profile.segments).toHaveLength(workout.segments.length);
    expect(targetAt(profile, 100)).toBeCloseTo(0.54);
  });
});

describe("the saved workout", () => {
  it("keeps its intervals and weights a bump partway by time", () => {
    const ridden = riddenWorkout(workout, bumped(), 1400, 100);
    expect(intervals(ridden).map((i) => i.end)).toEqual(intervals(workout).map((i) => i.end));
    expect(targetAt(ridden, 100)).toBeCloseTo(0.6);
    // 100 of 300 s at 105%.
    expect(targetAt(ridden, 700)).toBeCloseTo((200 * 1 + 100 * 1.05) / 300);
    expect(targetAt(ridden, 1000)).toBeCloseTo(0.5);
  });

  it("puts what wasn't reached at the intensity at the end", () => {
    const changes = addIntensityChange(addIntensityChange([], 0, 100), 1000, 90);
    const ridden = riddenWorkout(workout, changes, 1050, 90);
    expect(targetAt(ridden, 100)).toBeCloseTo(0.6);
    // 100 of 300 s at 100%, then 90%.
    expect(targetAt(ridden, 1000)).toBeCloseTo((100 * 0.5 + 200 * 0.45) / 300);
    expect(targetAt(ridden, 1250)).toBeCloseTo(0.55 * 0.9);
  });
});
