import { describe, expect, it } from "vitest";
import { assignCopies } from "./activity";
import { healthRuns, paceOf, runThresholdHr, timeInHrZones } from "./runs";

const base = { id: "A", type: "running", start: "2026-12-20T07:00:00-07:00", duration: 1800, distance: 5000, step: 5, recordedBy: "Apple Watch" };

describe("healthRuns", () => {
  it("reads a run with its channels, form and average heart rate", () => {
    const [run] = healthRuns({ workouts: [{ ...base, steps: 5100, power: 214.4, heartRate: Array(360).fill(140), speed: Array(360).fill(2.777), indoor: false }] });
    expect(run).toMatchObject({ id: "A", startedAt: "2026-12-20T14:00:00.000Z", name: "Run", distanceMeters: 5000, details: { indoor: false, cadence: 170, power: 214, recordedBy: "Apple Watch" } });
    expect(run.summary).toMatchObject({ durationSeconds: 1800, averageHeartRate: 140, normalizedPower: null });
    expect(run.stream?.heartRate).toHaveLength(360);
    expect(run.stream?.speed?.[0]).toBe(2.78);
  });

  it("leaves out other sports, tiny workouts and junk", () => {
    expect(healthRuns({ workouts: [{ ...base, type: "walking" }, { ...base, duration: 20 }, { ...base, start: "soon" }, null, 4] })).toEqual([]);
    expect(healthRuns({})).toEqual([]);
  });

  it("holds sparse heart rate over a minute, not longer, and averages only what was read", () => {
    const heartRate = Array(60).fill(null);
    heartRate[0] = 120;
    const [run] = healthRuns({ workouts: [{ ...base, heartRate }] });
    expect(run.stream?.heartRate?.filter((v) => v === 120)).toHaveLength(13);
    expect(run.stream?.heartRate?.[20]).toBe(0);
    expect(run.summary.averageHeartRate).toBe(120);
  });

  it("takes paused time out of the channels", () => {
    const heartRate = [...Array(10).fill(150), ...Array(10).fill(90), ...Array(10).fill(150)];
    const [run] = healthRuns({ workouts: [{ ...base, heartRate, pauses: [[50, 100]] }] });
    expect(run.stream?.heartRate).toHaveLength(20);
    expect(run.summary.averageHeartRate).toBe(150);
  });

  it("falls back to Health's average without a heart rate channel", () => {
    const [run] = healthRuns({ workouts: [{ ...base, averageHeartRate: 151 }] });
    expect(run.summary.averageHeartRate).toBe(151);
    expect(run.stream).toBeNull();
  });
});

describe("run numbers", () => {
  it("guesses the running threshold from the cycling one until it's set", () => {
    expect(runThresholdHr({ thresholdHr: 165, runThresholdHr: null })).toBe(170);
    expect(runThresholdHr({ thresholdHr: 165, runThresholdHr: 174 })).toBe(174);
    expect(runThresholdHr({ thresholdHr: null, runThresholdHr: null })).toBeNull();
    expect(runThresholdHr({ thresholdHr: null, runThresholdHr: null, maxHr: 186 })).toBe(167);
  });

  it("adds up time in zones and skips gaps", () => {
    const zones = timeInHrZones([100, 130, 130, 0, null, 190], 5, 170);
    expect(zones.map((z) => z.seconds)).toEqual([5, 10, 0, 0, 5]);
  });

  it("works out pace", () => {
    expect(paceOf(1800, 5000)).toBe(360);
    expect(paceOf(1800, null)).toBeNull();
  });
});

describe("copies of runs", () => {
  const at = (id: string, more: object) => ({ id, source: "apple_health" as const, startedAt: new Date("2026-12-20T14:00:00Z"), durationSeconds: 1800, ...more });
  it("keeps the copy with heart rate", () => {
    const copies = assignCopies([at("strava", { sport: "run", hasHeartRate: false }), at("watch", { sport: "run", hasHeartRate: true })]);
    expect(copies.get("strava")).toBe("watch");
    expect(copies.get("watch")).toBeNull();
  });
  it("never makes a run a copy of a ride", () => {
    const copies = assignCopies([at("ride", {}), at("run", { sport: "run" })]);
    expect([...copies.values()]).toEqual([null, null]);
  });
});
