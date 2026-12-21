import { describe, expect, it } from "vitest";
import { dayExtras, extraWarning, matchExtras, readExtra } from "./extras";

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
