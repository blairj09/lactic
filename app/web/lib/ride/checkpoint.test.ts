import { describe, expect, it } from "vitest";
import { checkpointDue, readCheckpoint, summarizeCheckpoint, type RideCheckpoint } from "./checkpoint";

const ride = (seconds: number, extra: Partial<RideCheckpoint> = {}): RideCheckpoint => ({
  startedAt: "2026-12-11T18:42:00.000Z",
  name: "Threshold 4×8",
  watts: Array(seconds).fill(200),
  heartRate: Array(seconds).fill(150),
  cadence: Array(seconds).fill(90),
  target: Array(seconds).fill(220),
  interval: Array(seconds).fill(0),
  savedAt: "2026-12-11T19:20:00.000Z",
  ...extra,
});

describe("checkpointDue", () => {
  it("writes every 15 s of riding", () => {
    expect(checkpointDue(0, 0)).toBe(false);
    expect(checkpointDue(14, 0)).toBe(false);
    expect(checkpointDue(15, 0)).toBe(true);
    expect(checkpointDue(29, 15)).toBe(false);
    expect(checkpointDue(31, 15)).toBe(true);
  });
});

describe("readCheckpoint", () => {
  it("reads back what was written", () => {
    const c = ride(120, { plannedWorkoutId: "2026-12-11", appTrainer: true });
    expect(readCheckpoint(JSON.parse(JSON.stringify(c)))).toEqual(c);
  });

  it("drops rides under a minute and damaged copies", () => {
    expect(readCheckpoint(ride(59))).toBeNull();
    expect(readCheckpoint(null)).toBeNull();
    expect(readCheckpoint({ ...ride(120), startedAt: "soon" })).toBeNull();
    expect(readCheckpoint({ ...ride(120), heartRate: [1, 2] })).toBeNull();
    expect(readCheckpoint({ ...ride(120), watts: "lots" })).toBeNull();
  });

  it("fills channels that don't match the ride's length", () => {
    const c = readCheckpoint({ ...ride(90), cadence: [1], target: undefined, interval: null, name: " " })!;
    expect(c.cadence).toEqual(Array(90).fill(0));
    expect(c.target).toEqual(Array(90).fill(null));
    expect(c.interval).toEqual(Array(90).fill(-1));
    expect(c.name).toBe("Ride");
  });
});

describe("summarizeCheckpoint", () => {
  it("averages power over every second and heart rate over readings", () => {
    const c = ride(120, { watts: [...Array(60).fill(0), ...Array(60).fill(240)], heartRate: Array(120).fill(0) });
    expect(summarizeCheckpoint(c)).toEqual({ seconds: 120, power: 120, heartRate: null });
  });
});
