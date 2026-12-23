import { describe, expect, it } from "vitest";
import { hyroxById } from "./hyrox-workouts";
import { RACE_WORKOUT, hyroxResults, hyroxWatchKit, readHyroxRecord, readWatchHyroxDone, splitsOf, summarize } from "./hyrox-session";

describe("a Hyrox session's splits", () => {
  const w = hyroxById("hyrox-compromised-a")!;

  it("labels each split from its step", () => {
    const s = splitsOf(w, [600, 290, 150]);
    expect(s.map((x) => x.label)).toEqual(["Warm up 10 min", "Run 1 km", "SkiErg 500 m"]);
    expect(s[2]).toMatchObject({ kind: "station", station: "ski", seconds: 150 });
  });

  it("totals runs and stations, and finds the slowest against the goal", () => {
    const seconds = RACE_WORKOUT.steps.map((_, i) => (i === 15 ? 600 : 300));
    const sum = summarize({ workout: RACE_WORKOUT, splits: splitsOf(RACE_WORKOUT, seconds), goalSeconds: 85 * 60 });
    expect(sum.running).toBe(8 * 300);
    expect(sum.stations).toBe(7 * 300 + 600);
    expect(sum.total).toBe(sum.running + sum.stations);
    expect(sum.slowest[0].label).toBe("Wall balls × 100");
    expect(sum.rows.every((r) => r.target !== null)).toBe(true);
  });

  it("has no targets without a goal", () => {
    const sum = summarize({ workout: w, splits: splitsOf(w, [600, 290]), goalSeconds: null });
    expect(sum.slowest).toEqual([]);
    expect(sum.rows.every((r) => r.gap === null)).toBe(true);
  });

  it("reads back a stored record and refuses a bad one", () => {
    const record = { workout: w, splits: splitsOf(w, [600, 290]), goalSeconds: 5100 };
    expect(readHyroxRecord(JSON.parse(JSON.stringify(record)))).toEqual(record);
    expect(readHyroxRecord({ workout: w, splits: [{ seconds: -5 }] })).toBeNull();
    expect(readHyroxRecord({ splits: [] })).toBeNull();
  });
});

describe("a Hyrox session on Apple Watch", () => {
  const w = hyroxById("hyrox-compromised-a")!;

  it("sends each step with its target and gets the splits back against the same steps", () => {
    const kit = hyroxWatchKit(w, "x1", "2026-12-23", 85 * 60);
    expect(kit.steps).toHaveLength(w.steps.length);
    expect(kit.steps[0]).toEqual({ label: "Warm up 10 min", kind: "warmup", target: 600 });
    expect(kit.steps[1].target).toBeGreaterThan(200);
    const done = readWatchHyroxDone({ type: "hyrox", id: "w1", extraId: "x1", healthId: null, startedAt: "2026-12-23T07:00:00Z", seconds: [600, 290.4], effort: 9, record: kit.record });
    expect(done?.record.splits.map((s) => s.seconds)).toEqual([600, 290]);
    expect(done?.record.goalSeconds).toBe(5100);
    expect(done?.effort).toBe(9);
  });

  it("has no run or station targets without a goal, and ignores a finished lift", () => {
    expect(hyroxWatchKit(w, "x1", "2026-12-23", null).steps[1].target).toBeNull();
    expect(readWatchHyroxDone({ id: "l1", name: "Strength", sets: [] })).toBeNull();
  });
});

describe("Hyrox results", () => {
  it("reads saved activities newest first and skips ones without splits", () => {
    const w = hyroxById("hyrox-compromised-a")!;
    const record = { workout: w, splits: splitsOf(w, [600, 290]), goalSeconds: null };
    const r = hyroxResults(
      [
        { startedAt: new Date("2026-12-10T08:00:00Z"), name: "Old", details: { hyrox: record } },
        { startedAt: new Date("2026-12-20T08:00:00Z"), name: null, details: { hyrox: record } },
        { startedAt: new Date("2026-12-21T08:00:00Z"), name: "Nothing", details: {} },
      ],
      "UTC",
    );
    expect(r.map((x) => [x.date, x.name])).toEqual([["2026-12-20", w.name], ["2026-12-10", "Old"]]);
  });
});
