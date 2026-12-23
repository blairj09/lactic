import { describe, expect, it } from "vitest";
import { buildPlan, DEFAULT_AVAILABILITY } from "./plan";
import { STARTING_LEVELS } from "./library";
import { LIFT_DAYS, runFor, sportSessions, weekSessions, withoutRides } from "./sport-plan";
import { addDays } from "./pmc";

const today = "2026-12-21";
const plan = buildPlan({ today, goals: [], availability: DEFAULT_AVAILABILITY, fitness: 40, fatigue: 40, levels: STARTING_LEVELS });
const days = plan.weeks.flatMap((w) => w.days);
const trainingDays = days.filter((d) => d.session && d.date >= today);
const weekOf = (date: string) => plan.weeks.find((w) => w.days.some((d) => d.date === date))!.start;

describe("plans for athletes who don't ride", () => {
  it("leaves riders' plans alone", () => {
    expect(sportSessions(plan, { cycling: true, running: true, strength: true }, today)).toEqual([]);
  });

  it("keeps one hard run a week", () => {
    const s = sportSessions(plan, { cycling: false, running: true, strength: false }, today);
    const hard = s.filter((x) => ["progression-45", "tempo-40", "hills-40", "threshold-45"].includes(x.run ?? ""));
    const perWeek = new Map<string, number>();
    for (const h of hard) perWeek.set(weekOf(h.date), (perWeek.get(weekOf(h.date)) ?? 0) + 1);
    expect(Math.max(...perWeek.values())).toBe(1);
  });

  it("puts a run on every training day, fitted to its length", () => {
    const s = sportSessions(plan, { cycling: false, running: true, strength: false }, today);
    expect(s.map((x) => x.date)).toEqual(trainingDays.map((d) => d.date));
    expect(s.every((x) => x.kind === "run" && x.run)).toBe(true);
    for (const x of s) expect(x.minutes).toBeLessThanOrEqual((Math.round(days.find((d) => d.date === x.date)!.session!.duration / 60) || 45) + 5);
  });

  it("adds two lifts a week after easy runs, never the day before a key day or back to back", () => {
    const s = sportSessions(plan, { cycling: false, running: true, strength: true }, today);
    const lifts = s.filter((x) => x.kind === "strength");
    const perWeek = new Map<string, number>();
    for (const l of lifts) perWeek.set(weekOf(l.date), (perWeek.get(weekOf(l.date)) ?? 0) + 1);
    expect(Math.max(...perWeek.values())).toBeLessThanOrEqual(LIFT_DAYS.withRuns);
    expect(lifts.length).toBeGreaterThan(0);
    for (const l of lifts) {
      const next = s.find((x) => x.kind === "run" && x.date === addDays(l.date, 1));
      expect(["progression-45", "tempo-40", "hills-40", "threshold-45"]).not.toContain(next?.run);
      expect(s.some((x) => x.kind === "run" && x.date === l.date)).toBe(true);
      expect(lifts.some((o) => o.date === addDays(l.date, 1))).toBe(false);
    }
  });

  it("fills a lifter's training days with lifts, core and yoga", () => {
    const s = sportSessions(plan, { cycling: false, running: false, strength: true }, today);
    expect(s.map((x) => x.date)).toEqual(trainingDays.map((d) => d.date));
    expect(s.some((x) => x.kind === "strength")).toBe(true);
    expect(s.every((x) => x.kind !== "run")).toBe(true);
  });

  it("picks harder runs for key days and long ones for the long day", () => {
    expect(runFor("long", 120, today)).toBe("long-90");
    expect(runFor("easy", 30, today)).toBe("easy-30");
    expect(runFor("key", 20, today)).toBe("recovery-20");
  });

  it("drops the rides from the plan but keeps its days", () => {
    const stripped = withoutRides(plan, { cycling: false, running: false, strength: true }, { fitness: 40, fatigue: 40 });
    expect(stripped.weeks.flatMap((w) => w.days).every((d) => d.session === null)).toBe(true);
    expect(stripped.weeks.flatMap((w) => w.days).map((d) => d.role)).toEqual(days.map((d) => d.role));
    // Nothing left to train: fitness only fades until the extras add on.
    expect(stripped.forecast.at(-1)!.fitness).toBeLessThan(40);
  });

  it("counts a week's sessions", () => {
    expect(weekSessions([{ done: true, minutes: 40, stress: 30 }, { done: false, minutes: 50, stress: 20.4 }])).toEqual({ done: 1, planned: 2, hours: 1.5, stress: 50 });
  });
});
