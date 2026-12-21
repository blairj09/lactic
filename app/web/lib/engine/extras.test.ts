import { describe, expect, it } from "vitest";
import { dayExtras, extraWarning, forecastWithExtras, matchExtras, readExtra } from "./extras";
import { fitnessSeries } from "./pmc";
import { runById, runStress } from "./run-workouts";

const row = { id: "x", day: "2026-12-23", kind: "strength", minutes: 40, effort: null, position: "after", via: "lactic" };

describe("readExtra", () => {
  it("fills the kind's effort and estimates stress", () => {
    const e = readExtra(row)!;
    expect(e.effort).toBe(7);
    expect(e.stress).toBe(32.7);
    expect(readExtra({ ...row, kind: "yoga", effort: 2, via: "fitness_plus" })).toMatchObject({ effort: 2, via: "fitness_plus" });
    expect(readExtra({ ...row, kind: "dance" })).toBeNull();
  });
});

describe("matchExtras", () => {
  it("matches an unused activity of the kind that day", () => {
    const extras = [readExtra(row)!, readExtra({ ...row, id: "y", kind: "yoga" })!];
    const done = matchExtras(extras, [
      { id: "r", day: "2026-12-23", sport: "ride" },
      { id: "s", day: "2026-12-23", sport: "strength" },
    ]);
    expect(done.map((e) => [e.done, e.activityId])).toEqual([
      [true, "s"],
      [false, null],
    ]);
  });
});

describe("extraWarning", () => {
  const plan = [
    { date: "2026-12-24", role: "key" },
    { date: "2026-12-29", role: "event", priority: "A" },
  ];
  it("flags strength before a key ride or near an A race", () => {
    expect(extraWarning({ date: "2026-12-23", kind: "strength" }, plan)).toBe("beforeKey");
    expect(extraWarning({ date: "2026-12-25", kind: "strength" }, plan)).toBe("nearRace");
    expect(extraWarning({ date: "2026-12-23", kind: "yoga" }, plan)).toBeNull();
    expect(extraWarning({ date: "2026-12-10", kind: "strength" }, plan)).toBeNull();
  });
});

describe("dayExtras", () => {
  it("puts before-ride sessions first", () => {
    const list = dayExtras(
      [
        { date: "d", position: "after" as const, id: 1 },
        { date: "d", position: "before" as const, id: 2 },
        { date: "e", position: "after" as const, id: 3 },
      ],
      "d",
    );
    expect(list.map((e) => e.id)).toEqual([2, 1]);
  });
});

describe("runs", () => {
  const easy = runById("easy-40")!;
  const run = (id: string, day = "2026-12-23", steps: unknown = easy) => readExtra({ ...row, id, day, kind: "run", steps })!;

  it("plan stress from heart rate targets, or effort without a workout", () => {
    expect(run("a").stress).toBe(runStress(easy));
    expect(run("a", "2026-12-23", null)).toMatchObject({ run: null, effort: 5, stress: 16.7 });
  });

  it("match the workout the watch says it was, even a day late", () => {
    const extras = [run("A1"), run("b2", "2026-12-24")];
    const done = matchExtras(extras, [{ id: "late", day: "2026-12-24", sport: "run", planId: "a1" }]);
    expect(done.map((e) => [e.done, e.activityId])).toEqual([
      [true, "late"],
      [false, null],
    ]);
  });

  it("fall back to any run that day, never a ride", () => {
    expect(matchExtras([run("a")], [{ id: "r", day: "2026-12-23", sport: "ride" }, { id: "x", day: "2026-12-23", sport: "run" }])[0].activityId).toBe("x");
    expect(matchExtras([run("a")], [{ id: "r", day: "2026-12-23", sport: null }])[0].done).toBe(false);
  });

  it("warn before a key ride only when hard or long", () => {
    const plan = [{ date: "2026-12-24", role: "key" }];
    expect(extraWarning(run("a"), plan)).toBeNull();
    expect(extraWarning(run("a", "2026-12-23", runById("tempo-40")), plan)).toBe("hardRunBeforeKey");
    expect(extraWarning(run("a", "2026-12-23", runById("long-75")), plan)).toBe("hardRunBeforeKey");
  });
});

describe("forecastWithExtras", () => {
  it("equals forecasting the rides and extras together", () => {
    const start = { startingFitness: 50, startingFatigue: 60 };
    const rides = fitnessSeries({ "2026-12-22": 80 }, "2026-12-21", "2026-12-28", start);
    const both = fitnessSeries({ "2026-12-22": 110, "2026-12-24": 40 }, "2026-12-21", "2026-12-28", start);
    const got = forecastWithExtras(rides, [
      { date: "2026-12-22", stress: 30, done: false },
      { date: "2026-12-24", stress: 40, done: false },
      { date: "2026-12-23", stress: 99, done: true },
      { date: "2026-12-20", stress: 99, done: false },
    ]);
    got.forEach((d, i) => {
      expect(d.fitness).toBeCloseTo(both[i].fitness, 9);
      expect(d.fatigue).toBeCloseTo(both[i].fatigue, 9);
      expect(d.form).toBeCloseTo(both[i].form, 9);
    });
  });
});
