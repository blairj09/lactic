// FTP from normal rides, no test needed. Three signs, each with its own estimate and how sure it is:
// heart rate at the same power against the weeks around the last FTP change, how hard sessions went,
// and best efforts (a floor, unless heart rate shows one was all out). They're weighed by certainty.
// When there's too little to go on, or the signs disagree, it says so instead of naming a number.

import type { FtpChange } from "./activity";
import type { Difficulty } from "./feedback";
import { addDays } from "./pmc";
import { normalizedPower } from "./power";
import type { Workout } from "./workout";

/** Days between checks, and of rides each check reads. */
export const CHECK_DAYS = 28;
/** Rides with power it takes to check. */
export const MIN_RIDES = 6;
/** The weeks heart rate is compared with: from this many days before the last FTP change to this many after. */
const BASE_BEFORE = 21;
const BASE_AFTER = 6;
/** A change smaller than this share of FTP is no change. */
export const MIN_CHANGE = 0.02;
/** Best efforts this share over FTP are enough on their own. */
export const FLOOR_ABOVE = 0.03;
/** Signs further apart than this share of FTP disagree. */
const DISAGREE = 0.07;
/** Surer than these shares of FTP (one standard error) is high and medium confidence; less sure than medium waits. */
const HIGH_ERROR = 0.02;
const MEDIUM_ERROR = 0.035;

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

export interface RideChannels {
  step: number;
  watts: (number | null)[] | null;
  heartRate: (number | null)[] | null;
}

/** A steady stretch of a ride: its power, and heart rate once it has settled. */
export interface SteadyBlock {
  /** YYYY-MM-DD, local. */
  date: string;
  power: number;
  heartRate: number;
}

/** Heart rate is read over the same minutes of every block, so its slow drift upward doesn't count as fitness. */
const SETTLE_FROM = 240;
const SETTLE_TO = 480;
/** Power stays this close to the block's mean, as 30 s means. */
const STEADY_SHARE = 0.06;
/** Blocks starting later than this into a ride are left out: long rides raise heart rate at any power. */
const LATEST_START = 75 * 60;
/** A heart rate still climbing by more than this over the minutes read hasn't settled. */
const MAX_CLIMB = 8;

/** What counts as a steady block. Only the back-test (scripts/ftp-backtest.ts) tries other values. */
export interface SteadyRule {
  /** Heart rate is read from this many seconds into the block to the next number, where the block may end. */
  from: number;
  to: number;
  /** Share of the block's mean its 30 s means may stray. */
  share: number;
  /** The latest second of the ride a block may start. */
  latest: number;
}
export const STEADY_RULE: SteadyRule = { from: SETTLE_FROM, to: SETTLE_TO, share: STEADY_SHARE, latest: LATEST_START };

/** The steady blocks of a ride between 50% and 100% of FTP, each at least 8 minutes. */
export function steadyBlocks(date: string, ride: RideChannels, ftp: number, rule = STEADY_RULE): SteadyBlock[] {
  const { watts, heartRate } = ride;
  if (!watts || !heartRate || !(ride.step > 0) || !(ftp > 0)) return [];
  const every = Math.max(1, Math.round(30 / ride.step));
  const seconds = every * ride.step;
  const power: number[] = [];
  for (let i = 0; i + every <= watts.length; i += every) power.push(mean(watts.slice(i, i + every).map((w) => w ?? 0)));
  const need = Math.ceil(rule.to / seconds);
  const out: SteadyBlock[] = [];
  for (let from = 0; from + need <= power.length && from * seconds <= rule.latest; ) {
    const level = mean(power.slice(from, from + need));
    const steady = level >= 0.5 * ftp && level <= ftp && power.slice(from, from + need).every((p) => Math.abs(p - level) <= rule.share * level);
    if (!steady) {
      from++;
      continue;
    }
    const beats = (a: number, b: number) => heartRate.slice(Math.round((from * seconds + a) / ride.step), Math.round((from * seconds + b) / ride.step)).filter((h): h is number => h !== null && h > 60);
    const middle = (rule.from + rule.to) / 2;
    const early = beats(rule.from, middle);
    const late = beats(middle, rule.to);
    const enough = (rule.to - rule.from) / 2 / ride.step / 2;
    if (early.length >= enough && late.length >= enough && mean(late) - mean(early) <= MAX_CLIMB) out.push({ date, power: level, heartRate: mean([...early, ...late]) });
    // One reading per steady stretch: on to where the power changes.
    from += need;
    while (from < power.length && Math.abs(power[from] - level) <= rule.share * level) from++;
  }
  return out;
}

export interface FtpSign {
  watts: number;
  /** One standard error, watts. */
  error: number;
}

export interface HeartRateSign extends FtpSign {
  /** Beats a minute at the same power, now against then. */
  change: number;
  /** The power that's compared: the mean of the recent blocks. */
  power: number;
  now: number;
  before: number;
  /** Days with steady blocks, now and then. */
  days: [number, number];
}

/** Beats a minute heart rate rises from 0 to 100% of FTP on the straight part of the line. Riders' own data adjusts it. */
const USUAL_SLOPE = 85;
const SLOPE_RANGE = [50, 130] as const;
/** Heart rate at the same power moves about this much from day to day (sleep, heat, caffeine). */
const DAILY_BPM = 4;
/** Days with steady blocks needed on each side. */
const MIN_DAYS = 3;

/** FTP from heart rate at the same power: lower than around the last FTP change means FTP is up by the power that heart rate buys. */
export function heartRateSign(before: SteadyBlock[], now: SteadyBlock[], ftp: number): HeartRateSign | null {
  // A day is one reading, however many blocks (or recordings of the same ride) it has.
  const daily = (blocks: SteadyBlock[]) =>
    [...new Set(blocks.map((b) => b.date))].map((d) => {
      const own = blocks.filter((b) => b.date === d);
      return { x: mean(own.map((b) => b.power)) / ftp, y: mean(own.map((b) => b.heartRate)) };
    });
  const a = daily(before);
  const b = daily(now);
  if (a.length < MIN_DAYS || b.length < MIN_DAYS) return null;
  const centers = [a, b].map((g) => ({ x: mean(g.map((p) => p.x)), y: mean(g.map((p) => p.y)) }));
  // One slope for both periods, held near the usual one unless the rides cover a good range of powers.
  let xx = 0.05;
  let xy = 0.05 * USUAL_SLOPE;
  [a, b].forEach((g, i) =>
    g.forEach((p) => {
      xx += (p.x - centers[i].x) ** 2;
      xy += (p.x - centers[i].x) * (p.y - centers[i].y);
    }),
  );
  const slope = Math.min(SLOPE_RANGE[1], Math.max(SLOPE_RANGE[0], xy / xx));
  // Powers too far apart would lean on the slope, not on heart rate.
  if (Math.abs(centers[1].x - centers[0].x) > 0.15) return null;
  const expected = centers[0].y + slope * (centers[1].x - centers[0].x);
  const change = centers[1].y - expected;
  const residuals = [a, b].flatMap((g, i) => g.map((p) => p.y - centers[i].y - slope * (p.x - centers[i].x)));
  const spread = Math.max(DAILY_BPM, Math.sqrt(residuals.reduce((s, r) => s + r * r, 0) / Math.max(1, residuals.length - 2)));
  const error = (spread * Math.sqrt(1 / a.length + 1 / b.length) * ftp) / slope;
  return { watts: ftp - (change / slope) * ftp, error, change, power: centers[1].x * ftp, now: centers[1].y, before: expected, days: [a.length, b.length] };
}

/** A hard session as ridden: whether it was finished, and how it felt. */
export interface HardSession {
  date: string;
  /** Execution score, 0 to 100 (execution.ts); null when it wasn't scored. */
  score: number | null;
  difficulty: Difficulty | null;
  rpe: number | null;
}

export interface WorkoutSign extends FtpSign {
  sessions: number;
  finished: number;
  /** Mean RPE of the sessions rated; null when none were. */
  felt: number | null;
}

/** Whether a workout has 8 minutes or more between sweet spot and VO2 max: the work FTP decides how hard is. */
export function isHardWorkout(workout: Workout): boolean {
  return workout.segments.reduce((t, s) => (s.kind === "steady" && s.target >= 0.88 && s.target <= 1.25 ? t + s.duration : t), 0) >= 480;
}

/** A hard session at the right FTP feels about this hard. */
const EXPECTED_RPE = 7;
/** Below this score the session wasn't finished on target. */
const FINISHED_SCORE = 75;
const MAX_NUDGE = 0.04;

/** The share of FTP one session says it's off by; null when it says nothing (finished, never rated). */
function nudge(s: HardSession): number | null {
  if (s.difficulty === "failed" || (s.score !== null && s.score < FINISHED_SCORE)) return -MAX_NUDGE;
  if (s.rpe !== null) return Math.max(-MAX_NUDGE, Math.min(MAX_NUDGE, (EXPECTED_RPE - s.rpe) * 0.01));
  return s.difficulty === null ? null : { tooEasy: 0.03, right: 0, tooHard: -0.02 }[s.difficulty];
}

/** FTP from how the hard sessions (sweet spot to VO2 max) went. It nudges by a few percent, never more. */
export function workoutSign(sessions: HardSession[], ftp: number): WorkoutSign | null {
  const nudges = sessions.flatMap((s) => nudge(s) ?? []);
  if (nudges.length < 3) return null;
  const rated = sessions.flatMap((s) => (s.rpe === null ? [] : [s.rpe]));
  return {
    watts: ftp * (1 + mean(nudges)),
    error: ftp * Math.max(0.025, 0.06 / Math.sqrt(nudges.length)),
    sessions: sessions.length,
    finished: sessions.filter((s) => s.difficulty !== "failed" && (s.score === null || s.score >= FINISHED_SCORE)).length,
    felt: rated.length ? mean(rated) : null,
  };
}

/** FTP is about this share of an all-out 20 minutes. */
const TWENTY_MINUTE_SHARE = 0.95;

export interface AllOutSign extends FtpSign {
  date: string;
  /** Mean watts over the 20 minutes. */
  best: number;
}

/**
 * FTP from a 20-minute stretch ridden all out: heart rate averaged threshold or more, and power was
 * even enough for its mean to stand for the effort. Null when no ride had one.
 */
export function allOutSign(rides: { date: string; ride: RideChannels }[], thresholdHr: number | null): AllOutSign | null {
  if (!thresholdHr) return null;
  let top: { date: string; best: number } | null = null;
  for (const { date, ride } of rides) {
    if (!ride.watts || !ride.heartRate) continue;
    const n = Math.round(1200 / ride.step);
    for (let i = 0; i + n <= ride.watts.length; i += Math.max(1, Math.round(30 / ride.step))) {
      const watts = ride.watts.slice(i, i + n).map((w) => w ?? 0);
      const best = mean(watts);
      if (top && best <= top.best) continue;
      const beats = ride.heartRate.slice(i, i + n).filter((h): h is number => h !== null && h > 60);
      if (beats.length < n * 0.9 || mean(beats) < thresholdHr) continue;
      const np = normalizedPower(watts, Math.max(1, Math.round(30 / ride.step)));
      if (np && np / best <= 1.06) top = { date, best };
    }
  }
  return top && { date: top.date, best: top.best, watts: top.best * TWENTY_MINUTE_SHARE, error: top.best * 0.035 };
}

export type WaitReason = "fewRides" | "fewSigns" | "disagree" | "oneSign" | "unsure" | "easing" | "recentChange";

export interface FtpSigns {
  heartRate: HeartRateSign | null;
  workouts: WorkoutSign | null;
  allOut: AllOutSign | null;
  /** The least FTP can be, from best efforts; null without any. */
  floor: number | null;
}

export interface FtpReading {
  /** "change": a new FTP to offer. "same": FTP looks right. "wait": nothing to say yet, and why. */
  status: "change" | "same" | "wait";
  wait: WaitReason | null;
  watts: number | null;
  low: number | null;
  high: number | null;
  confidence: "medium" | "high" | null;
  signs: FtpSigns;
  /** How much each sign counts toward the estimate, adding up to 1; null without an estimate. The floor counts only when it is the estimate. */
  weights: { heartRate: number; workouts: number; allOut: number; floor: number } | null;
  rides: number;
  /** The rides it read. */
  from: string;
  to: string;
}

export interface FtpReadingInput {
  today: string;
  ftp: number;
  history: FtpChange[];
  thresholdHr: number | null;
  /** Rides with power, copies left out, from `readingSince` on. */
  rides: { date: string; ride: RideChannels }[];
  sessions: HardSession[];
  /** FTP from best efforts (ftp.ts estimateFtp) over the same weeks. */
  floor: number | null;
  /** In a taper, a break or the week after one: rides don't show FTP then. */
  easing: boolean;
}

const lastChange = (history: FtpChange[], today: string) =>
  history.reduce<string | null>((latest, h) => (h.effectiveDate <= today && (!latest || h.effectiveDate > latest) ? h.effectiveDate : latest), null);

/** The first day of rides a reading needs. */
export function readingSince(history: FtpChange[], today: string): string {
  const recent = addDays(today, -CHECK_DAYS);
  const changed = lastChange(history, today);
  const base = changed ? addDays(changed, -BASE_BEFORE) : recent;
  return base < recent ? base : recent;
}

/** What the last four weeks of rides say FTP is. */
export function readFtp(input: FtpReadingInput): FtpReading {
  const { today, ftp } = input;
  const changed = lastChange(input.history, today);
  const baseEnd = changed ? addDays(changed, BASE_AFTER) : null;
  const month = addDays(today, -CHECK_DAYS);
  // Rides from around the FTP change are what it's compared with, so they don't count as recent too.
  const from = baseEnd && baseEnd > month ? baseEnd : month;
  const recent = input.rides.filter((r) => r.date > from && r.date <= today);
  const blocks = (rides: FtpReadingInput["rides"]) => rides.flatMap((r) => steadyBlocks(r.date, r.ride, ftp));
  const base = changed ? input.rides.filter((r) => r.date >= addDays(changed, -BASE_BEFORE) && r.date <= baseEnd!) : [];
  // Threshold heart rate doesn't prove an effort was all out (heat, tired legs), so one under FTP says nothing.
  const allOut = allOutSign(recent, input.thresholdHr);
  const signs: FtpSigns = {
    heartRate: heartRateSign(blocks(base), blocks(recent), ftp),
    workouts: workoutSign(input.sessions.filter((s) => s.date > from && s.date <= today), ftp),
    allOut: allOut && allOut.watts >= ftp ? allOut : null,
    floor: input.floor === null ? null : Math.round(input.floor),
  };
  const result = (status: FtpReading["status"], wait: WaitReason | null, rest: Partial<FtpReading> = {}): FtpReading => ({
    status, wait, watts: null, low: null, high: null, confidence: null, signs, weights: null, rides: recent.length, from: addDays(from, 1), to: today, ...rest,
  });
  if (changed && addDays(changed, 7) > today) return result("wait", "recentChange");
  // Best efforts well over FTP settle it whatever else is going on.
  const floorAbove = signs.floor !== null && signs.floor >= ftp * (1 + FLOOR_ABOVE);
  if (!floorAbove) {
    if (input.easing) return result("wait", "easing");
    if (recent.length < MIN_RIDES) return result("wait", "fewRides");
  }
  const found = [signs.heartRate, signs.workouts, signs.allOut].filter((s): s is NonNullable<typeof s> => s !== null);
  if (!found.length && !floorAbove) return result("wait", "fewSigns");

  let estimate = signs.floor ?? 0;
  let error = 0.025 * ftp;
  let weights = { heartRate: 0, workouts: 0, allOut: 0, floor: 1 };
  if (found.length) {
    const spread = Math.max(...found.map((s) => s.watts)) - Math.min(...found.map((s) => s.watts));
    if (spread > DISAGREE * ftp && !floorAbove) return result("wait", "disagree");
    const certainty = (s: FtpSign | null) => (s ? 1 / s.error ** 2 : 0);
    const total = found.reduce((t, s) => t + certainty(s), 0);
    const weighed = found.reduce((t, s) => t + s.watts * certainty(s), 0) / total;
    if (!floorAbove || weighed >= signs.floor!) {
      estimate = Math.max(weighed, signs.floor ?? 0);
      if (weighed >= (signs.floor ?? 0)) weights = { heartRate: certainty(signs.heartRate) / total, workouts: certainty(signs.workouts) / total, allOut: certainty(signs.allOut) / total, floor: 0 };
      // Signs that differ are less sure than each says on its own.
      error = Math.max(Math.sqrt(1 / total), spread / 2 / Math.sqrt(found.length));
    }
  }
  if (error > MEDIUM_ERROR * ftp) return result("wait", "unsure");
  const watts = Math.round(estimate);
  const reading = {
    weights,
    watts,
    low: Math.round(Math.max(estimate - error, Math.min(signs.floor ?? 0, estimate))),
    high: Math.round(estimate + error),
    confidence: error <= HIGH_ERROR * ftp && found.length >= 2 ? ("high" as const) : ("medium" as const),
  };
  const change = watts / ftp - 1;
  if (Math.abs(change) < MIN_CHANGE) return result("same", null, reading);
  // One bad sign can be a bad week, so lower takes two. It isn't "no change" either.
  if (change < 0 && found.filter((s) => s.watts <= ftp * (1 - MIN_CHANGE / 2)).length < 2) return result("wait", "oneSign");
  return result("change", null, reading);
}

/** The last answer to a check: the day, and the FTP kept or used. */
export interface FtpAnswer {
  date: string;
}

/** Whether a check is due: four weeks since FTP last changed or the last check was answered. */
export function checkDue(history: FtpChange[], answered: FtpAnswer | null, today: string): boolean {
  const changed = lastChange(history, today);
  const last = [changed, answered?.date ?? null].reduce<string | null>((a, b) => (b && (!a || b > a) ? b : a), null);
  return !last || addDays(last, CHECK_DAYS) <= today;
}

/** The day of the next check. */
export function nextCheck(history: FtpChange[], answered: FtpAnswer | null, today: string): string {
  const changed = lastChange(history, today);
  const last = [changed, answered?.date ?? null].reduce<string | null>((a, b) => (b && (!a || b > a) ? b : a), null);
  const next = last ? addDays(last, CHECK_DAYS) : today;
  return next > today ? next : today;
}

/** Why there's no number yet, for the rider. */
export const WAIT_LABELS: Record<WaitReason, string> = {
  fewRides: `Lactic needs ${MIN_RIDES} rides with power in four weeks.`,
  fewSigns: "Your recent rides don't say enough. Steady rides with a heart rate strap and rating hard workouts both help.",
  disagree: "The signs disagree, so there's no number to offer. A ramp test would settle it.",
  oneSign: "One sign points lower, and it takes two to lower your FTP.",
  unsure: "The estimate isn't sure enough to act on yet.",
  easing: "Checks wait during a taper or time off.",
  recentChange: "Your FTP just changed.",
};
