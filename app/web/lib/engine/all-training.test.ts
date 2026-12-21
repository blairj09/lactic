import { describe, expect, it } from "vitest";
import { dailyStressBySport, effortStress, hasOtherSports, sportGroup, weeklyBasics, weeklyLoadBySport } from "./all-training";

const at = (iso: string) => new Date(iso);

describe("sportGroup", () => {
  it("groups stored sports, defaulting to ride", () => {
    expect(sportGroup(undefined)).toBe("ride");
    expect(sportGroup("ride")).toBe("ride");
    expect(sportGroup("run")).toBe("run");
    expect(sportGroup("strength")).toBe("strength");
    expect(sportGroup("yoga")).toBe("mobility");
    expect(sportGroup("core")).toBe("strength");
    expect(sportGroup("rowing")).toBe("other");
  });
});

describe("effortStress", () => {
  it("matches heart rate stress's shape: an hour at effort 10 is 100", () => {
    expect(effortStress(3600, 10)).toBe(100);
    expect(effortStress(52 * 60, 7)).toBe(42.5);
    expect(effortStress(1800, 0)).toBe(0);
    expect(effortStress(3600, 14)).toBe(100);
  });
});

describe("dailyStressBySport", () => {
  it("splits a day's stress by sport, in local time", () => {
    const days = dailyStressBySport(
      [
        { startedAt: at("2026-12-21T15:00:00Z"), durationSeconds: 1800, trainingStress: 25, sport: "ride" },
        { startedAt: at("2026-12-21T16:00:00Z"), durationSeconds: 2400, trainingStress: 30, sport: "strength" },
        { startedAt: at("2026-12-22T03:00:00Z"), durationSeconds: 2400, trainingStress: 40, sport: "run" },
      ],
      "America/Denver",
    );
    expect(days["2026-12-21"]).toEqual({ ride: 25, run: 40, strength: 30, mobility: 0, other: 0 });
  });
});

describe("weeklyLoadBySport", () => {
  it("fills every week in range, empty ones too", () => {
    const weeks = weeklyLoadBySport(
      [{ startedAt: at("2026-12-16T15:00:00Z"), durationSeconds: 3600, trainingStress: 50, sport: "run" }],
      "UTC",
      "2026-12-07",
      "2026-12-21",
    );
    expect(weeks.map((w) => w.start)).toEqual(["2026-12-07", "2026-12-14", "2026-12-21"]);
    expect(weeks[1].stress.run).toBe(50);
    expect(weeks[1].seconds.run).toBe(3600);
  });
});

describe("hasOtherSports", () => {
  it("is false for rides only", () => {
    expect(hasOtherSports([{ sport: "ride" }, {}])).toBe(false);
    expect(hasOtherSports([{ sport: "ride" }, { sport: "strength" }])).toBe(true);
  });
});

describe("weeklyBasics", () => {
  it("counts cardio minutes (vigorous double), strength days and sleep", () => {
    const basics = weeklyBasics({
      activities: [
        // Easy hour: 40 stress per hour counts once.
        { startedAt: at("2026-12-21T15:00:00Z"), durationSeconds: 3600, trainingStress: 40, sport: "ride" },
        // Hard half hour: 80 per hour counts twice.
        { startedAt: at("2026-12-22T15:00:00Z"), durationSeconds: 1800, trainingStress: 40, sport: "run" },
        { startedAt: at("2026-12-22T17:00:00Z"), durationSeconds: 2400, trainingStress: 30, sport: "strength" },
        { startedAt: at("2026-12-23T17:00:00Z"), durationSeconds: 2400, trainingStress: 30, sport: "strength" },
        // Short core: not a strength day. Yoga: not cardio.
        { startedAt: at("2026-12-21T17:00:00Z"), durationSeconds: 600, trainingStress: 6, sport: "core" },
        { startedAt: at("2026-12-21T18:00:00Z"), durationSeconds: 1800, trainingStress: 5, sport: "yoga" },
        // Last week: not counted.
        { startedAt: at("2026-12-20T15:00:00Z"), durationSeconds: 3600, trainingStress: 40, sport: "ride" },
      ],
      timeZone: "UTC",
      today: "2026-12-23",
      sleep: [
        { date: "2026-12-23", hours: 7 },
        { date: "2026-12-22", hours: 8 },
        { date: "2026-12-10", hours: 4 },
      ],
      sleepNeedHours: 8,
    });
    expect(basics.start).toBe("2026-12-21");
    expect(basics.cardioMinutes).toBe(120);
    expect(basics.strengthDays).toBe(2);
    expect(basics.sleepHours).toBe(7.5);
    expect(basics.sleepNights).toBe(2);
  });
});
