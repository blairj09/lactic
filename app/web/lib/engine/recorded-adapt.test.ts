import { describe, expect, it } from "vitest";
import { adaptToRecorded, HARD_OTHER_STRESS, workoutWord } from "./recorded-adapt";
import type { DayRole, PlanDay } from "./plan";
import { addDays } from "./pmc";
import { buildSession } from "./library";

const today = "2027-01-05";
const session = buildSession("vo2max", 3, 4500);
const day = (i: number, role: DayRole): PlanDay => ({ date: addDays(today, i), role, session: role === "rest" ? null : session, stress: role === "rest" ? 0 : 50 });
// Mon rest, Tue (today) key, Wed rest, Thu easy, Fri rest, Sat long, Sun key
const days = [day(-1, "rest"), day(0, "key"), day(1, "rest"), day(2, "easy"), day(3, "rest"), day(4, "long"), day(5, "key")];
const run = { id: "r1", day: addDays(today, -1), sport: "run", name: "Morning run", stress: 64 };

describe("adapting to recorded workouts", () => {
  it("offers to swap today's key ride with a later easy day after a hard run", () => {
    const s = adaptToRecorded({ today, days, recorded: [run], riddenToday: false });
    expect(s).toMatchObject({ what: "run", yesterday: true, stress: 64, from: { date: today }, to: { date: addDays(today, 2) }, easier: null });
  });

  it("stays quiet after an easy run, a ride already done, a non-key day or a kept suggestion", () => {
    expect(adaptToRecorded({ today, days, recorded: [{ ...run, stress: HARD_OTHER_STRESS - 1 }], riddenToday: false })).toBeNull();
    expect(adaptToRecorded({ today, days, recorded: [run], riddenToday: true })).toBeNull();
    expect(adaptToRecorded({ today: addDays(today, 2), days, recorded: [{ ...run, day: addDays(today, 1) }], riddenToday: false })).toBeNull();
    expect(adaptToRecorded({ today, days, recorded: [run], riddenToday: false, kept: ["r1"] })).toBeNull();
  });

  it("doesn't count planned lifts, core or flexibility, but does hikes and swims", () => {
    expect(adaptToRecorded({ today, days, recorded: [{ ...run, sport: "strength" }], riddenToday: false })).toBeNull();
    expect(adaptToRecorded({ today, days, recorded: [{ ...run, sport: "hiking", stress: 30 }, { ...run, id: "s", sport: "swim", stress: 30 }], riddenToday: false })).toMatchObject({ stress: 60 });
  });

  it("never puts the key ride beside another key day: rides today easy instead", () => {
    const tight = [day(-1, "rest"), day(0, "key"), day(1, "rest"), day(2, "easy"), day(3, "key"), day(4, "easy"), day(5, "rest"), day(6, "rest")];
    const s = adaptToRecorded({ today, days: tight, recorded: [run], riddenToday: false });
    expect(s?.to).toBeNull();
    expect(s?.easier?.zone).toBe("endurance");
    expect(s?.easier?.duration).toBeLessThanOrEqual(4500);
  });

  it("names the workout", () => {
    expect(workoutWord("trailrun")).toBe("run");
    expect(workoutWord("hiking")).toBe("hike");
    expect(workoutWord("tennis")).toBe("workout");
  });
});
