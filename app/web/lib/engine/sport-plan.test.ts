import { describe, expect, it } from "vitest";
import { buildPlan, DEFAULT_AVAILABILITY } from "./plan";
import { STARTING_LEVELS } from "./library";
import { LIFT_DAYS, runFor, runsFor, sportSessions, weekSessions, withoutRides } from "./sport-plan";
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

describe("plans toward a running race", () => {
  const race = (kind: "run5k" | "marathon") =>
    buildPlan({
      today,
      goals: [{ id: "g", name: "Spring race", date: addDays(today, 84), priority: "A", kind }],
      availability: [0, 60, 45, 60, 0, 180, 60],
      fitness: 40,
      fatigue: 40,
      levels: STARTING_LEVELS,
    });
  const runner = { cycling: false, running: true, strength: false };

  it("builds long runs past 90 minutes for a marathon, not a 5K", () => {
    const longest = (kind: "run5k" | "marathon") => Math.max(...sportSessions(race(kind), runner, today).map((s) => s.minutes));
    expect(longest("marathon")).toBeGreaterThan(90);
    expect(longest("run5k")).toBeLessThanOrEqual(90);
  });

  it("leans a 5K's hard runs to threshold and hills", () => {
    expect(runsForKey("run5k")).toContain("threshold-45");
    expect(runsForKey("run5k")).not.toContain("progression-45");
    expect(runsForKey("marathon")).toContain("progression-45");
  });
});

function runsForKey(kind: "run5k" | "marathon") {
  return runsFor(kind).key;
}

describe("a Hyrox build", () => {
  const race = addDays(today, 7 * 11 + 5);
  const hplan = buildPlan({
    today,
    goals: [{ id: "h", name: "Hyrox", date: race, priority: "A", kind: "hyrox", goalSeconds: 85 * 60 }],
    availability: DEFAULT_AVAILABILITY,
    fitness: 40,
    fatigue: 40,
    levels: STARTING_LEVELS,
  });
  const weekStartOf = (date: string) => hplan.weeks.find((w) => w.days.some((d) => d.date === date))!.start;

  it("puts a Hyrox session in every week and station work until the last two", () => {
    const s = sportSessions(hplan, { cycling: false, running: true, strength: true }, today);
    const hyrox = s.filter((x) => x.kind === "hyrox");
    // Every week with an easy day; race week is openers and the race.
    const weeks = new Set(hplan.weeks.filter((w) => w.days.some((d) => d.date >= today && d.date < race && d.session && d.role === "easy")).map((w) => w.start));
    for (const w of weeks) expect(hyrox.some((x) => x.run !== "hyrox-stations" && weekStartOf(x.date) === w)).toBe(true);
    expect(hyrox.some((x) => x.run === "hyrox-stations")).toBe(true);
    expect(hyrox.filter((x) => x.run === "hyrox-stations").every((x) => Date.parse(race) - Date.parse(x.date) > 14 * 86_400_000 - 7 * 86_400_000)).toBe(true);
    expect(hyrox.some((x) => x.run === "hyrox-full-sim")).toBe(true);
    expect(hyrox.some((x) => x.run === "hyrox-half-sim")).toBe(true);
    // Never a lift on a Hyrox day.
    for (const h of hyrox) expect(s.some((x) => x.kind === "strength" && x.date === h.date)).toBe(false);
  });

  it("plans one for riders too, keeping some easy rides", () => {
    const rider = { cycling: true, running: false, strength: false };
    const s = sportSessions(hplan, rider, today);
    expect(s.some((x) => x.kind === "hyrox")).toBe(true);
    expect(s.some((x) => x.kind === "run")).toBe(true);
    const kept = withoutRides(hplan, rider, { fitness: 40, fatigue: 40 }).weeks.flatMap((w) => w.days).filter((d) => d.session);
    expect(kept.length).toBeGreaterThan(0);
    for (const d of kept) expect(s.some((x) => x.date === d.date && (x.kind === "run" || x.kind === "hyrox"))).toBe(false);
  });
});
