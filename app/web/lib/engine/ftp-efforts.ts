// FTP from normal rides, no test needed: a known FTP from a past hard 20 minutes, corrected by how hard
// rides since have gone. A line over ten numbers, fitted on 165 riders of the public GoldenCheetah OpenData
// set. On 54 riders left out of the fit its typical error was 4.8%, against 6.9% for keeping the known FTP.
// The numbers and their order follow the experiment's code (research/ftp/round2.py on GitHub branch
// claude/project-thread-0rn8bu), so they stay comparable; changing one means scoring it on new riders.

import { linearFit } from "./ftp";
import { addDays } from "./pmc";

const DURATIONS = [180, 300, 480, 600, 720, 1200, 2400, 3600];
/** A best effort of each length, as a share of FTP. */
const SHARES = [0.8, 0.86, 0.9, 0.92, 0.93, 0.95, 1.0, 1.03];
const TWENTY = 5;
const TWENTY_SHARE = 0.95;
/** Rides read for recent form, in days. */
export const RECENT_DAYS = 42;
/** How old the hard 20 minutes it starts from may be, in days. */
const REFERENCE_AGE = [46, 365] as const;
/** Older hard efforts still say what's usual for the rider. */
export const HISTORY_DAYS = 730;
const MIN_RECENT = 6;
const MIN_AROUND = 3;
const MIN_RIDES = 30;

const WEIGHTS = {
  intercept: 0.006240278824813595,
  // [mean, scale, coefficient, lowest and highest seen (1st and 99th percentile)]
  gap: [98.86514, 47.626886, 0.000851087757, 46, 200],
  usual: [-0.00347099, 0.046765914, 0.015336751142, -0.103609, 0.136761],
  seen: [5.652671756, 3.303976205, -0.001041843356, 1, 10],
  load: [0.315262712, 0.998902768, -0.000656487757, -1.225649, 5.772316],
  load_year: [0.140894154, 0.404112262, 0.008997132661, -1.011627, 1.233277],
  floor: [0.043228226, 0.107354849, 0.020040678144, -0.237577, 0.321853],
  cp: [-0.094439591, 0.111871036, 0.021515766425, -0.41596, 0.163101],
  effort: [0.074345843, 0.084298119, 0.016873861466, -0.156823, 0.307162],
  reached: [0.994391392, 0.034340464, -0.003029236915, 0.887501, 1.067165],
  rides: [2.869738759, 0.458043134, -0.00011569677, 1.94591, 4.080059],
} as const;
/** Four of five riders' FTP was within these log shares of the estimate. */
const RANGE80 = [-0.068945, 0.08268] as const;

export type EffortInputs = Record<Exclude<keyof typeof WEIGHTS, "intercept">, number>;

/** Log share the known FTP has moved by. Inputs outside what the fit saw are held at its edge. */
export function effortLine(inputs: EffortInputs): number {
  return (Object.keys(inputs) as (keyof EffortInputs)[]).reduce<number>((sum, k) => {
    const [mean, scale, coef, low, high] = WEIGHTS[k];
    return sum + (coef * (Math.min(high, Math.max(low, inputs[k])) - mean)) / scale;
  }, WEIGHTS.intercept);
}

/** What the estimate needs of one ride. */
export interface EffortRide {
  date: string;
  /** Best mean watts for each of DURATIONS, and mean heart rate over it; null when the ride is shorter or has gaps. */
  best: (number | null)[];
  heartRate: (number | null)[];
  kilojoules: number;
  /** Near the ride's highest heart rate (99.5th percentile). */
  topHeartRate: number;
}

const percentile = (values: number[], p: number) => {
  const v = [...values].sort((a, b) => a - b);
  const at = (p / 100) * (v.length - 1);
  const i = Math.floor(at);
  return v[i] + (at - i) * ((v[i + 1] ?? v[i]) - v[i]);
};
const median = (values: number[]) => percentile(values, 50);
const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;

/** Reads a ride with power and heart rate; null when it's under 20 minutes or heart rate is missing for 30% or more. */
export function effortRide(date: string, ride: { step: number; watts: (number | null)[] | null; heartRate: (number | null)[] | null }): EffortRide | null {
  const { step, watts, heartRate } = ride;
  if (!watts || !heartRate || !(step > 0) || watts.length * step < 1200) return null;
  const beat = (i: number) => {
    const h = heartRate[i];
    return h !== null && h !== undefined && h >= 50 && h <= 220 ? h : null;
  };
  const power = [0];
  const beats = [0];
  const counted = [0];
  const seen: number[] = [];
  watts.forEach((w, i) => {
    const h = beat(i);
    if (h !== null) seen.push(h);
    power.push(power[i] + (w !== null && w >= 0 && w <= 2000 ? w : 0));
    beats.push(beats[i] + (h ?? 0));
    counted.push(counted[i] + (h === null ? 0 : 1));
  });
  if (seen.length < 0.7 * watts.length) return null;
  const best: (number | null)[] = [];
  const hr: (number | null)[] = [];
  for (const d of DURATIONS) {
    const k = Math.round(d / step);
    let top = -1;
    let at = 0;
    for (let i = 0; i + k <= watts.length; i++) {
      const w = (power[i + k] - power[i]) / k;
      if (w > top) [top, at] = [w, i];
    }
    const n = top < 0 ? 0 : counted[at + k] - counted[at];
    best.push(top < 0 ? null : top);
    hr.push(n > 0.8 * k ? (beats[at + k] - beats[at]) / n : null);
  }
  return { date, best, heartRate: hr, kilojoules: (power[watts.length] * step) / 1000, topHeartRate: percentile(seen, 99.5) };
}

export interface HardTwenty {
  date: string;
  /** Mean watts and heart rate over the 20 minutes. */
  best: number;
  heartRate: number;
  /** FTP by it: 95%. */
  watts: number;
}

const days = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** Hard 20-minute efforts: at 90% of the rider's top heart rate or more, and within 3% of their best for 45 days either side. */
export function hardTwenties(rides: EffortRide[]): HardTwenty[] {
  if (!rides.length) return [];
  const threshold = 0.9 * percentile(rides.map((r) => r.topHeartRate), 95);
  return rides.flatMap((r) => {
    const best = r.best[TWENTY];
    const heartRate = r.heartRate[TWENTY];
    if (best === null || heartRate === null || best <= 80 || heartRate < threshold) return [];
    const around = Math.max(...rides.filter((o) => Math.abs(days(o.date, r.date)) <= 45).map((o) => o.best[TWENTY] ?? 0));
    return best >= 0.97 * around ? [{ date: r.date, best, heartRate, watts: TWENTY_SHARE * best }] : [];
  });
}

export type EffortWait = "noHardEffort" | "fewRides" | "easyRides";

export type EffortEstimate =
  | { wait: EffortWait; reference: HardTwenty | null }
  | { wait: null; reference: HardTwenty; watts: number; low: number; high: number; inputs: EffortInputs; rides: number };

/** Critical power over 3 to 20 minutes, else 95% of 20 (ftp.ts estimateFtp, over these bests). */
function criticalPower(best: number[]): number {
  const points = best.slice(0, TWENTY + 1).flatMap((w, i) => (w > 0 ? [[DURATIONS[i], w * DURATIONS[i]] as const] : []));
  const fit = points.length >= 3 ? linearFit(points) : null;
  return fit && fit.slope > 0 && fit.intercept >= 0 ? fit.slope : TWENTY_SHARE * best[TWENTY];
}

/**
 * FTP from the rides before `today`, starting from the latest hard 20 minutes at least 46 days old. Rides
 * with a hard 20 minutes since then are left out, as they were when it was fitted. `all` is oldest first.
 */
export function estimateFromEfforts(all: EffortRide[], today: string): EffortEstimate {
  const rides = all.filter((r) => r.date < today);
  const hard = hardTwenties(rides).filter((h) => days(h.date, today) >= REFERENCE_AGE[0] && days(h.date, today) <= HISTORY_DAYS);
  const reference = hard.filter((h) => days(h.date, today) <= REFERENCE_AGE[1]).at(-1) ?? null;
  if (!reference) return { wait: "noHardEffort", reference };
  const ftp = reference.watts;
  const top = percentile(rides.map((r) => r.topHeartRate), 95);
  const recent = rides.filter((r) => days(r.date, today) <= RECENT_DAYS && days(reference.date, r.date) > 7 && (r.heartRate[TWENTY] ?? 0) < 0.9 * top);
  const around = rides.filter((r) => Math.abs(days(r.date, reference.date)) <= 21 && !recent.includes(r));
  if (rides.length < MIN_RIDES || recent.length < MIN_RECENT || around.length < MIN_AROUND) return { wait: "fewRides", reference };

  const bests = DURATIONS.map((_, i) => Math.max(0, ...recent.map((r) => r.best[i] ?? 0)));
  // Efforts scaled to the heart rate of the rider's hard 20 minutes.
  const hardBeat = median(hard.map((h) => h.heartRate));
  const scaled = recent.flatMap((r) =>
    r.best.flatMap((w, i) => {
      const share = (r.heartRate[i] ?? 0) / hardBeat;
      return w !== null && share > 0.85 ? [(w * SHARES[i]) / Math.min(1.1, share) ** 1.6] : [];
    }),
  );
  if (scaled.length < 3 || !(bests[TWENTY] > 0)) return { wait: "easyRides", reference };
  const topScaled = scaled.sort((a, b) => b - a).slice(0, Math.max(3, Math.floor(scaled.length / 7)));
  const load = (from: string, to: string) => rides.reduce((t, r) => (r.date >= from && r.date < to ? t + r.kilojoules : t), 0);
  const week = Math.max(1, load(addDays(today, -42), today) / 42);
  const usual = hard.map((h) => Math.log(h.best / reference.best));
  const inputs: EffortInputs = {
    gap: Math.min(200, days(reference.date, today)),
    usual: (mean(usual) * usual.length) / (usual.length + 1),
    seen: Math.min(10, hard.length),
    load: Math.log(week / Math.max(1, load(addDays(reference.date, -42), reference.date) / 42)),
    load_year: Math.log(week / Math.max(1, load(addDays(today, -365), today) / Math.min(365, days(rides[0].date, today) + 1))),
    floor: Math.log(Math.max(...bests.map((w, i) => w * SHARES[i])) / ftp),
    cp: Math.log(criticalPower(bests) / ftp),
    effort: Math.log(mean(topScaled) / ftp),
    reached: Math.max(0.6, ...recent.flatMap((r) => r.heartRate.slice(2, 6).flatMap((h) => (h === null ? [] : [h / hardBeat])))),
    rides: Math.log(recent.length),
  };
  const moved = effortLine(inputs);
  const watts = (shift: number) => Math.round(ftp * Math.exp(moved + shift));
  return { wait: null, reference, watts: watts(0), low: watts(RANGE80[0]), high: watts(RANGE80[1]), inputs, rides: recent.length };
}
