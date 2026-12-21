import { describe, expect, it } from "vitest";
import { raceReadiness } from "./race-readiness";
import type { Goal } from "./plan";

const day = (date: string, fitness: number, form = 0) => ({ date, stress: 0, fitness, fatigue: fitness - form, form });
const goal: Goal = { id: "g", name: "LoToJa", date: "2026-12-31", priority: "A", kind: "roadRace", minutes: 540 };

const base = {
  today: "2026-12-21",
  goals: [goal],
  series: [day("2026-06-01", 81), day("2026-12-21", 78)],
  forecast: [day("2026-12-31", 70, 14)],
  weeks: [{ start: "2026-12-28", phase: "taper" as const, days: [{ date: "2026-12-28" }, { date: "2026-12-31" }] }],
  activities: [{ startedAt: new Date("2026-12-12T15:00:00Z"), durationSeconds: 5 * 3600, sport: "ride" }],
  timeZone: "UTC",
  liftDays: ["2026-12-22"],
  sleepDebtHours: 0.5,
};

describe("raceReadiness", () => {
  it("checks fitness, race-day form, taper, long ride, last lift and sleep", () => {
    const r = raceReadiness(base)!;
    expect(r.daysOut).toBe(10);
    const by = Object.fromEntries(r.rows.map((x) => [x.id, x]));
    expect(by.fitness).toMatchObject({ value: "78", check: "ok" });
    expect(by.form).toMatchObject({ value: "+14", check: "ok" });
    expect(by.taper).toMatchObject({ value: "Starts Mon", check: "ok" });
    expect(by.long).toMatchObject({ value: "5h of 9h", check: "watch" });
    expect(by.lift).toMatchObject({ value: "Tue, 9 days out", check: "ok" });
    expect(by.sleep).toMatchObject({ check: "ok" });
  });

  it("flags a lift inside the last week, and shows nothing without a near A or B event", () => {
    const r = raceReadiness({ ...base, liftDays: ["2026-12-27"] })!;
    expect(r.rows.find((x) => x.id === "lift")?.check).toBe("watch");
    expect(raceReadiness({ ...base, goals: [{ ...goal, priority: "C" }] })).toBeNull();
    expect(raceReadiness({ ...base, goals: [{ ...goal, date: "2027-02-01" }] })).toBeNull();
  });
});
