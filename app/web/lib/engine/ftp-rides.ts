// The FTP check: every four weeks, what the rider's normal rides say FTP is. Twenty minutes ridden well over
// FTP prove more outright; otherwise the last hard 20 minutes is corrected by the rides since
// (ftp-efforts.ts). Small moves are within the estimate's error, so they count as no change.

import type { FtpChange } from "./activity";
import { estimateFromEfforts, HISTORY_DAYS, RECENT_DAYS, type EffortRide, type EffortWait, type HardTwenty } from "./ftp-efforts";
import { addDays } from "./pmc";

/** Days between checks. */
export const CHECK_DAYS = 28;
/** An estimate closer to FTP than this share is no change: under 5% it did no better than keeping FTP. */
export const MIN_CHANGE = 0.05;
/** Twenty minutes ridden prove at least their FTP, so a smaller share up is enough. */
export const PROVEN_CHANGE = 0.03;
/** Rides the check reads go this far back. */
export const READ_DAYS = HISTORY_DAYS + 45;
const TWENTY = 5;
const TWENTY_SHARE = 0.95;

export type WaitReason = EffortWait | "easing" | "recentChange";

export interface FtpReading {
  /** "change": a new FTP to offer. "same": FTP looks right. "wait": nothing to say yet, and why. */
  status: "change" | "same" | "wait";
  wait: WaitReason | null;
  watts: number | null;
  /** Four of five riders' FTP was in this range; null when the number is from a ridden 20 minutes. */
  low: number | null;
  high: number | null;
  /** What the number rests on: 20 minutes ridden lately, or an older hard 20 minutes and the rides since. */
  basis: "ridden" | "efforts" | null;
  /** The 20 minutes it starts from. */
  effort: HardTwenty | null;
  /** FTP by the best efforts since, scaled to the heart rate of a hard 20 minutes; null unless `basis` is "efforts". */
  since: number | null;
  /** Work a week against the weeks before the hard 20 minutes, as a share (0.1 is 10% more); null likewise. */
  work: number | null;
  /** Rides with power and heart rate in the last six weeks. */
  rides: number;
}

export interface FtpReadingInput {
  today: string;
  ftp: number;
  history: FtpChange[];
  /** Rides with power and heart rate, copies left out, oldest first, READ_DAYS back. */
  rides: EffortRide[];
  /** In a taper, a break or the week after one: rides don't show FTP then. */
  easing: boolean;
}

const lastChange = (history: FtpChange[], today: string) =>
  history.reduce<string | null>((latest, h) => (h.effectiveDate <= today && (!latest || h.effectiveDate > latest) ? h.effectiveDate : latest), null);

/** What the rider's rides say FTP is, today's included. */
export function readFtp({ today, ftp, history, rides, easing }: FtpReadingInput): FtpReading {
  const changed = lastChange(history, today);
  const month = addDays(today, -RECENT_DAYS);
  const recent = rides.filter((r) => r.date > month && r.date <= today);
  const reading = (status: FtpReading["status"], rest: Partial<FtpReading>): FtpReading => ({
    status, wait: null, watts: null, low: null, high: null, basis: null, effort: null, since: null, work: null, rides: recent.length, ...rest,
  });
  if (changed && addDays(changed, 7) > today) return reading("wait", { wait: "recentChange" });

  // The best 20 minutes since FTP last changed: older ones were known when it was set.
  const fresh = recent.filter((r) => !changed || r.date >= changed);
  const best = fresh.reduce<HardTwenty | null>((top, r) => {
    const w = r.best[TWENTY];
    return w !== null && (!top || w > top.best) ? { date: r.date, best: w, heartRate: r.heartRate[TWENTY] ?? 0, watts: TWENTY_SHARE * w } : top;
  }, null);
  const ridden = (effort: HardTwenty): Partial<FtpReading> => ({ watts: Math.round(effort.watts), basis: "ridden", effort });
  if (best && best.watts >= ftp * (1 + PROVEN_CHANGE)) return reading("change", ridden(best));
  if (easing) return reading("wait", { wait: "easing" });

  const e = estimateFromEfforts(rides, addDays(today, 1));
  if (e.wait !== null) {
    // Twenty minutes near FTP show it still fits. One well under it shows nothing: it may not have been all out.
    if (best && best.watts >= ftp * (1 - MIN_CHANGE)) return reading("same", ridden(best));
    return reading("wait", { wait: e.wait, effort: e.reference });
  }
  // Never under what was ridden since.
  const watts = Math.max(e.watts, Math.round(best?.watts ?? 0));
  return reading(Math.abs(watts / ftp - 1) >= MIN_CHANGE ? "change" : "same", {
    watts, low: Math.max(e.low, Math.min(watts, Math.round(best?.watts ?? 0))), high: e.high, basis: "efforts", effort: e.reference,
    since: Math.round(e.reference.watts * Math.exp(e.inputs.effort)), work: Math.exp(e.inputs.load) - 1,
  });
}

/** The last answer to a check: the day, and the FTP kept or used. */
export interface FtpAnswer {
  date: string;
}

/** The day of the next check: four weeks after FTP last changed or the last check was answered. */
export function nextCheck(history: FtpChange[], answered: FtpAnswer | null, today: string): string {
  const last = [lastChange(history, today), answered?.date ?? null].reduce<string | null>((a, b) => (b && (!a || b > a) ? b : a), null);
  const next = last ? addDays(last, CHECK_DAYS) : today;
  return next > today ? next : today;
}

export const checkDue = (history: FtpChange[], answered: FtpAnswer | null, today: string) => nextCheck(history, answered, today) === today;

/** Why there's no number yet, for the rider. */
export const WAIT_LABELS: Record<WaitReason, string> = {
  noHardEffort: "Lactic starts from a hard 20 minutes in the past year, at least 6 weeks old, ridden with power and a heart rate strap. A 20-minute test, a race or a long climb all count.",
  fewRides: "Lactic needs 6 rides with power and heart rate in the last 6 weeks, and 30 in all.",
  easyRides: "Your last 6 weeks were too easy to tell. Some harder efforts with a heart rate strap will do it.",
  easing: "Checks wait during a taper or time off.",
  recentChange: "Your FTP just changed.",
};
