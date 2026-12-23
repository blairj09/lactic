// Runs, measured by heart rate: reading them from the phone's workouts, their load, time in zones
// and pace. Pure: no browser or Node APIs.

import type { RideSummary } from "./activity";
import { CHART_STEP } from "./ride-detail";
import { hrZones, type ZoneRange } from "./zones";

/** Threshold heart rate usually sits a little higher running than riding, so an unset one is guessed from the cycling one. */
export const RUN_THRESHOLD_ABOVE_RIDE = 5;

/** Threshold heart rate sits near 90% of max for most runners (Friel): a start for runners who only know their max. */
export const RUN_THRESHOLD_OF_MAX = 0.9;

/** The threshold heart rate runs are measured against: the rider's own, else a guess from the cycling one, else from max heart rate. */
export function runThresholdHr(athlete: { thresholdHr: number | null; runThresholdHr: number | null; maxHr?: number | null }): number | null {
  if (athlete.runThresholdHr) return athlete.runThresholdHr;
  if (athlete.thresholdHr) return athlete.thresholdHr + RUN_THRESHOLD_ABOVE_RIDE;
  return athlete.maxHr ? Math.round(athlete.maxHr * RUN_THRESHOLD_OF_MAX) : null;
}

/** Running form as the watch measured it, averages over the run. Any may be missing. */
export interface RunDetails {
  indoor?: boolean;
  /** Steps a minute. */
  cadence?: number;
  /** Running power, W. Not comparable with cycling power. */
  power?: number;
  strideMeters?: number;
  groundContactMs?: number;
  verticalOscillationCm?: number;
  /** The app or watch that recorded it, as Health names it. */
  recordedBy?: string;
  /** The planned session (plan_extras.id) Apple Watch ran it from. */
  planId?: string;
}

export interface HealthRun {
  /** Health's id for the workout. */
  id: string;
  /** ISO instant. */
  startedAt: string;
  name: string;
  distanceMeters: number | null;
  summary: RideSummary;
  details: RunDetails;
  /** Channels with paused time taken out; null when there was no heart rate or speed to chart. */
  stream: { step: number; heartRate: number[] | null; speed: (number | null)[] | null } | null;
}

/** A gap in readings up to this long holds the last one (many watches save heart rate every minute or less). */
const HOLD_SECONDS = 60;
const MIN_RUN_SECONDS = 60;

const number = (v: unknown, low: number, high: number): number | null => {
  const n = typeof v === "number" ? v : NaN;
  return Number.isFinite(n) && n >= low && n <= high ? n : null;
};

/** Holds the last reading over short gaps; longer ones stay empty. */
function held(values: (number | null)[], step: number): (number | null)[] {
  const most = Math.floor(HOLD_SECONDS / step);
  let last: number | null = null;
  let since = 0;
  return values.map((v) => {
    if (v !== null) {
      last = v;
      since = 0;
      return v;
    }
    since++;
    return last !== null && since <= most ? last : null;
  });
}

const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;

/**
 * Runs from the phone's `workouts` list (LacticPhonePlugin.swift): each with its times, totals and
 * channels averaged over `step` seconds from the start, null where nothing was read. Workouts of
 * other types, too short ones and unreadable ones are left out.
 */
export function healthRuns(body: Record<string, unknown>): HealthRun[] {
  if (!Array.isArray(body.workouts)) return [];
  return body.workouts.flatMap((raw): HealthRun[] => {
    if (!raw || typeof raw !== "object") return [];
    const w = raw as Record<string, unknown>;
    const start = typeof w.start === "string" ? Date.parse(w.start) : NaN;
    const duration = number(w.duration, MIN_RUN_SECONDS, 48 * 3600);
    if (w.type !== "running" || typeof w.id !== "string" || !w.id || !Number.isFinite(start) || duration === null) return [];

    const step = number(w.step, 1, 60) ?? CHART_STEP;
    const pauses = (Array.isArray(w.pauses) ? w.pauses : []).flatMap((p) =>
      Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]) && p[1] > p[0] ? [[Number(p[0]), Number(p[1])] as const] : [],
    );
    const running = (i: number) => !pauses.some(([from, to]) => (i + 0.5) * step >= from && (i + 0.5) * step < to);
    const channel = (values: unknown, low: number, high: number): (number | null)[] | null => {
      if (!Array.isArray(values)) return null;
      const read = held(values.map((v) => number(v, low, high)), step).filter((_, i) => running(i));
      return read.some((v) => v !== null) ? read : null;
    };
    const heart = channel(w.heartRate, 30, 240);
    const speed = channel(w.speed, 0.3, 12);
    const beats = heart?.filter((v): v is number => v !== null) ?? [];
    const average = beats.length ? mean(beats) : number(w.averageHeartRate, 30, 240);

    const details: RunDetails = {};
    if (typeof w.indoor === "boolean") details.indoor = w.indoor;
    if (typeof w.recordedBy === "string" && w.recordedBy) details.recordedBy = w.recordedBy.slice(0, 80);
    if (typeof w.planId === "string" && w.planId) details.planId = w.planId.toLowerCase().slice(0, 40);
    const steps = number(w.steps, 1, 500_000);
    const cadence = steps === null ? null : number(Math.round(steps / (duration / 60)), 60, 260);
    const power = number(w.power, 20, 1500);
    const stride = number(w.strideMeters, 0.2, 4);
    const contact = number(w.groundContactMs, 80, 600);
    const bounce = number(w.verticalOscillationCm, 1, 30);
    if (cadence !== null) details.cadence = cadence;
    if (power !== null) details.power = Math.round(power);
    if (stride !== null) details.strideMeters = Math.round(stride * 100) / 100;
    if (contact !== null) details.groundContactMs = Math.round(contact);
    if (bounce !== null) details.verticalOscillationCm = Math.round(bounce * 10) / 10;

    return [
      {
        id: w.id,
        startedAt: new Date(start).toISOString(),
        name: details.indoor ? "Treadmill run" : "Run",
        distanceMeters: number(w.distance, 1, 500_000),
        summary: { durationSeconds: Math.round(duration), averagePower: null, normalizedPower: null, averageHeartRate: average, powerCurve: null, powerHistogram: null },
        details,
        stream:
          heart || speed
            ? { step, heartRate: heart?.map((v) => Math.round(v ?? 0)) ?? null, speed: speed?.map((v) => (v === null ? null : Math.round(v * 100) / 100)) ?? null }
            : null,
      },
    ];
  });
}

export interface ZoneTime extends ZoneRange {
  seconds: number;
}

/** Seconds of a heart rate stream in each zone. Points with no reading (0) are left out. */
export function timeInHrZones(heartRate: (number | null)[], step: number, thresholdHr: number, maxHr: number | null = null): ZoneTime[] {
  const zones = hrZones(thresholdHr, maxHr).map((z) => ({ ...z, seconds: 0 }));
  for (const bpm of heartRate) {
    if (!bpm) continue;
    const at = zones.findLastIndex((z) => bpm >= z.low);
    zones[Math.max(0, at)].seconds += step;
  }
  return zones;
}

/** Seconds per kilometer; null without a distance. */
export const paceOf = (durationSeconds: number, distanceMeters: number | null): number | null =>
  distanceMeters && distanceMeters > 0 ? durationSeconds / (distanceMeters / 1000) : null;
