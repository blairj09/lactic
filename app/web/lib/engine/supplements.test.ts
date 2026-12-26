import { describe, expect, it } from "vitest";
import { buildPlan, DEFAULT_AVAILABILITY } from "./plan";
import { STARTING_LEVELS } from "./library";
import { supplementSessions } from "./supplements";
import { sportSessions } from "./sport-plan";
import { addDays } from "./pmc";
import { routineById, flexRoutineById } from "./lift-routines";

const today = "2026-12-21";
const plan = buildPlan({ today, goals: [], availability: DEFAULT_AVAILABILITY, fitness: 40, fatigue: 40, levels: STARTING_LEVELS });
const days = plan.weeks.flatMap((w) => w.days);
const dayOf = (date: string) => days.find((d) => d.date === date)!;
const weekOf = (date: string) => plan.weeks.find((w) => w.days.some((d) => d.date === date))!.start;
const perWeek = (s: { date: string }[]) => {
  const m = new Map<string, number>();
  for (const x of s) m.set(weekOf(x.date), (m.get(weekOf(x.date)) ?? 0) + 1);
  return m;
};

describe("strength, core and flexibility around a rider's plan", () => {
  it("adds nothing with all three off", () => {
    expect(supplementSessions(plan, { strength: 0, core: 0, flexibility: 0 }, today)).toEqual([]);
  });

  it("puts lifts on easy days, never the day before a key ride, not back to back", () => {
    const lifts = supplementSessions(plan, { strength: 2, core: 0, flexibility: 0 }, today).filter((s) => s.kind === "strength");
    expect(lifts.length).toBeGreaterThan(0);
    expect(Math.max(...perWeek(lifts).values())).toBeLessThanOrEqual(2);
    for (const l of lifts) {
      expect(["key", "test"]).not.toContain(dayOf(addDays(l.date, 1))?.role);
      expect(lifts.some((o) => o !== l && o.date === addDays(l.date, 1))).toBe(false);
      expect(routineById(l.routine)).not.toBeNull();
    }
  });

  it("puts core after rides, as many as asked when there are rides for it", () => {
    const core = supplementSessions(plan, { strength: 0, core: 3, flexibility: 0 }, today).filter((s) => s.kind === "core");
    expect(core.every((c) => dayOf(c.date).session && c.position === "after")).toBe(true);
    expect(Math.max(...perWeek(core).values())).toBe(3);
  });

  it("puts flexibility on rest days first, with a flexibility routine", () => {
    const flex = supplementSessions(plan, { strength: 0, core: 0, flexibility: 2 }, today).filter((s) => s.kind === "yoga");
    expect(flex.length).toBeGreaterThan(0);
    expect(flex.some((f) => dayOf(f.date).role === "rest")).toBe(true);
    expect(flex.every((f) => flexRoutineById(f.routine))).toBe(true);
    expect(Math.max(...perWeek(flex).values())).toBeLessThanOrEqual(2);
  });

  it("is what a rider's plan sessions are, and only for what's switched on", () => {
    const picks = { cycling: true, running: false, strength: true, core: false, flexibility: true, perWeek: { strength: 1, core: 3, flexibility: 2 } };
    const s = sportSessions(plan, picks, today);
    expect(s.some((x) => x.kind === "strength")).toBe(true);
    expect(s.some((x) => x.kind === "yoga")).toBe(true);
    expect(s.some((x) => x.kind === "core" || x.kind === "run")).toBe(false);
    expect(s.every((x) => x.date >= today)).toBe(true);
  });
});
