// Strength, core and flexibility around a rider's plan: the sessions a week the rider asked for, put on
// the days that suit each one. Lifts go on easy days, else after a key ride (never the day before a key ride, or within a week
// of an A race: extras.ts' warnings), not two days running; core goes after rides; flexibility goes on
// rest days first, then after the long ride. Pure: no browser or Node APIs.

import { extraWarning } from "./extras";
import { FLEX_ROUTINES, routineById } from "./lift-routines";
import type { DayRole, Plan, PlanDay } from "./plan";
import type { PlannedSession } from "./sport-plan";

export interface SupplementPicks {
  /** Sessions a week, 0 for off. */
  strength: number;
  core: number;
  flexibility: number;
}

const TRAINING: DayRole[] = ["key", "long", "easy", "openers", "test"];
const DAY = 86_400_000;
const near = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) <= DAY;
const weekNumber = (date: string) => Math.floor(Date.parse(`${date}T00:00:00Z`) / (7 * DAY));

/** The lift routines the plan takes turns with, legs first: what helps on the bike. */
const LIFTS = ["riders-legs", "full-a", "upper", "full-b"];
const CORES = ["core-hips", "core-quick"];

/** Every week's strength, core and flexibility sessions, from `from` on. */
export function supplementSessions(plan: Plan, picks: SupplementPicks, from: string): PlannedSession[] {
  if (!(picks.strength > 0 || picks.core > 0 || picks.flexibility > 0)) return [];
  const ctx = plan.weeks.flatMap((w) => w.days).map((d) => ({ date: d.date, role: d.role, priority: d.goal?.priority ?? null }));
  const out: PlannedSession[] = [];
  for (const week of plan.weeks) {
    const n = weekNumber(week.days[0]?.date ?? from);
    const rides = week.days.filter((d) => TRAINING.includes(d.role) && d.session && !d.break);
    const rest = week.days.filter((d) => d.role === "rest" && !d.break);
    const by = (...roles: DayRole[]) => roles.flatMap((r) => rides.filter((d) => d.role === r));
    const taken = new Map<string, number>();
    const use = (d: PlanDay) => taken.set(d.date, (taken.get(d.date) ?? 0) + 1);

    // Strength: easy rides, then rest days, then long rides, then after a key ride (hard days hard); never
    // the day before a key day, not back to back.
    const liftDays: PlanDay[] = [];
    if (picks.strength > 0)
      for (const d of [...by("easy"), ...rest, ...by("long"), ...by("key")]) {
        if (liftDays.length >= picks.strength) break;
        if (extraWarning({ date: d.date, kind: "strength" }, ctx)) continue;
        if (liftDays.some((l) => near(l.date, d.date))) continue;
        liftDays.push(d);
      }
    liftDays.forEach((d, i) => {
      use(d);
      const routine = routineById(LIFTS[(n * picks.strength + i) % LIFTS.length])!;
      out.push({ date: d.date, kind: "strength", minutes: routine.minutes, run: null, routine: routine.id, position: "after" });
    });

    // Core: after rides, days without a lift first.
    const coreDays: PlanDay[] = [];
    if (picks.core > 0) {
      const order = [...by("easy", "long", "key", "openers", "test"), ...liftDays.filter((d) => d.role === "rest")];
      const free = order.filter((d) => !taken.has(d.date));
      for (const d of [...free, ...order.filter((d) => taken.has(d.date))]) {
        if (coreDays.length >= picks.core) break;
        if (!coreDays.includes(d)) coreDays.push(d);
      }
    }
    coreDays.forEach((d, i) => {
      use(d);
      const routine = routineById(CORES[(n + i) % CORES.length])!;
      out.push({ date: d.date, kind: "core", minutes: Math.max(routine.minutes, 15), run: null, routine: routine.id, position: "after" });
    });

    // Flexibility: yoga on rest days without a lift, then a stretch after the long ride, then after other rides.
    if (picks.flexibility > 0) {
      const restFree = rest.filter((d) => !liftDays.includes(d));
      const after = by("long", "key", "easy", "test", "openers");
      const flexDays = [...restFree, ...after].slice(0, picks.flexibility);
      flexDays.forEach((d, i) => {
        const id = d.role === "rest" ? (i % 2 ? "flex-rest-day" : "flex-yoga") : d.role === "long" ? "flex-post-ride" : "flex-reset";
        const routine = FLEX_ROUTINES.find((r) => r.id === id)!;
        out.push({ date: d.date, kind: "yoga", minutes: routine.minutes, run: null, routine: routine.id, position: "after" });
      });
    }
  }
  return out.filter((s) => s.date >= from).sort((a, b) => a.date.localeCompare(b.date));
}
