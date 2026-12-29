// Writes a ride as a FIT activity file, so it can go to intervals.icu like any head unit's file, or
// be exported to Garmin Connect, Strava and the rest. Records of power, heart rate and cadence (and
// position where there's a GPS track, or virtual speed and distance indoors), a lap per workout block (or one for the whole ride) and one
// cycling session, each lap and the session with power, heart rate, cadence, work and calorie totals.
// No browser or Node APIs, so it runs and tests anywhere.

import { kcalFromWork } from "../engine/health-export";
import { FIT_SPORT_CYCLING } from "./decode";
import { FIT_EPOCH, fitWriter, type FitMessage } from "./writer";
import { GARMIN_MODELS } from "./garmin-devices";

export { fitCrc } from "./writer";

/** FIT's manufacturer id for software that isn't a registered device. */
export const FIT_MANUFACTURER_DEVELOPMENT = 255;
/**
 * Lactic's manufacturer id in files it writes. Still "development" until Lactic has its own id in
 * the FIT SDK; then this changes, and Strava (after a device mapping) shows "Lactic" as the device.
 */
export const FIT_MANUFACTURER_LACTIC = FIT_MANUFACTURER_DEVELOPMENT;
/** Written as the file's product name, which apps that don't know the manufacturer id can show. */
export const FIT_PRODUCT_NAME = "Lactic";
const SUB_SPORT_INDOOR_CYCLING = 6;
const SUB_SPORT_ROAD = 7;
/** What Zwift writes: Strava makes these a Virtual Ride and counts their distance. */
const SUB_SPORT_VIRTUAL_ACTIVITY = 58;

export interface RideSamples {
  startedAt: Date;
  /** One value per second; heart rate 0 means no reading. */
  watts: number[];
  heartRate: number[];
  cadence: number[];
  /** Seconds between samples. Default 1. */
  stepSeconds?: number;
  /** Indoor (the default) or a road ride outside. An indoor ride's `route` is a virtual course. */
  indoor?: boolean;
  /** GPS points as [lat, lng, ride second]. */
  route?: [number, number, number?][] | null;
  /** Ride seconds where a new lap starts (each workout block), from `lapStarts`. One lap when empty. */
  laps?: number[];
  /**
   * Virtual speed, m/s per sample (`virtualSpeeds`), for an indoor ride: written as speed and
   * distance, and the ride becomes a virtual ride. Left out of outdoor rides.
   */
  speeds?: number[] | null;
  /** Virtual course elevation, meters per sample, written with `speeds` on an indoor route ride. */
  altitudes?: number[] | null;
  /** Highest second within each sample, for samples that are means (stored rides): the lap and ride maxes come from these. */
  peaks?: { watts?: number[] | null; heartRate?: number[] | null } | null;
  /** The ride's best second of power when `peaks` doesn't have it: its max power is at least this. */
  bestSecond?: number | null;
}

// The writer defines each local number once per file, so every message written to the same file
// needs its own number. fileId and garminFileId share 0 because a file has only one of them.
const MESSAGES = {
  fileId: { local: 0, global: 0, fields: [[0, "enum"], [1, "uint16"], [2, "uint16"], [3, "uint32z"], [4, "uint32"], [8, "string16"]] },
  garminFileId: { local: 0, global: 0, fields: [[0, "enum"], [1, "uint16"], [2, "uint16"], [3, "uint32z"], [4, "uint32"]] },
  fileCreator: { local: 8, global: 49, fields: [[0, "uint16"]] },
  deviceInfo: { local: 9, global: 23, fields: [[253, "uint32"], [0, "uint8"], [2, "uint16"], [3, "uint32z"], [4, "uint16"], [5, "uint16"], [25, "enum"]] },
  event: { local: 1, global: 21, fields: [[253, "uint32"], [0, "enum"], [1, "enum"]] },
  record: { local: 2, global: 20, fields: [[253, "uint32"], [7, "uint16"], [3, "uint8"], [4, "uint8"]] },
  lap: {
    local: 3,
    global: 19,
    fields: [
      [253, "uint32"], [254, "uint16"], [2, "uint32"], [7, "uint32"], [8, "uint32"],
      [19, "uint16"], [20, "uint16"], [15, "uint8"], [16, "uint8"], [17, "uint8"],
      [0, "enum"], [1, "enum"], [24, "enum"], [9, "uint32"], [41, "uint32"], [11, "uint16"],
    ],
  },
  session: {
    local: 4,
    global: 18,
    fields: [[253, "uint32"], [2, "uint32"], [7, "uint32"], [8, "uint32"], [5, "enum"], [6, "enum"], [25, "uint16"], [26, "uint16"], [0, "enum"], [1, "enum"],
      [9, "uint32"], [14, "uint16"], [15, "uint16"],
      [48, "uint32"], [11, "uint16"], [20, "uint16"], [21, "uint16"], [16, "uint8"], [17, "uint8"], [18, "uint8"],
    ],
  },
  activity: { local: 5, global: 34, fields: [[253, "uint32"], [0, "uint32"], [1, "uint16"], [2, "enum"], [3, "enum"], [4, "enum"]] },
  /** A record with a GPS position. */
  placed: { local: 6, global: 20, fields: [[253, "uint32"], [7, "uint16"], [3, "uint8"], [4, "uint8"], [0, "sint32"], [1, "sint32"]] },
  /** A record with virtual distance (m × 100) and speed (m/s × 1000). */
  moving: { local: 7, global: 20, fields: [[253, "uint32"], [7, "uint16"], [3, "uint8"], [4, "uint8"], [5, "uint32"], [6, "uint16"]] },
  /** A virtual route record: distance, speed and elevation (m × 5 + 500). */
  climbing: { local: 10, global: 20, fields: [[253, "uint32"], [7, "uint16"], [3, "uint8"], [4, "uint8"], [5, "uint32"], [6, "uint16"], [2, "uint16"]] },
  /** A virtual route record at a point on an imported course. */
  routed: { local: 11, global: 20, fields: [[253, "uint32"], [7, "uint16"], [3, "uint8"], [4, "uint8"], [5, "uint32"], [6, "uint16"], [2, "uint16"], [0, "sint32"], [1, "sint32"]] },
} satisfies Record<string, FitMessage>;

export interface GarminIdentity {
  product: number;
  unitId?: number;
}

export function encodeRideFit(ride: RideSamples, garmin?: GarminIdentity): Uint8Array {
  if (garmin && (!Number.isInteger(garmin.product) || garmin.product < 1 || garmin.product >= 0xffff ||
    (garmin.unitId !== undefined && (!Number.isInteger(garmin.unitId) || garmin.unitId < 1 || garmin.unitId > 0xffffffff)))) {
    throw new Error("Invalid Garmin model or unit ID");
  }
  const { write, finish } = fitWriter();

  const start = Math.round(ride.startedAt.getTime() / 1000) - FIT_EPOCH;
  const step = Math.max(1, Math.round(ride.stepSeconds ?? 1));
  const samples = Math.max(ride.watts.length, ride.heartRate.length, ride.cadence.length);
  const seconds = samples * step;
  const end = start + Math.max(seconds - step, 0);
  const millis = seconds * 1000;
  // Virtual speed only for indoor rides, where it's all the distance there is.
  const speeds =
    ride.indoor !== false && ride.speeds && ride.speeds.length > 0
      ? Array.from({ length: samples }, (_, i) => {
          const v = ride.speeds![i];
          return Number.isFinite(v) && v > 0 ? v : 0;
        })
      : null;
  const subSport = ride.indoor === false ? SUB_SPORT_ROAD : speeds ? SUB_SPORT_VIRTUAL_ACTIVITY : SUB_SPORT_INDOOR_CYCLING;
  // Meters covered by the end of each sample.
  const distance: number[] = [];
  speeds?.reduce((sum, v, i) => (distance[i] = sum + v * step), 0);
  const centimeters = (meters: number) => Math.min(Math.round(meters * 100), 0xfffffffe);
  const millimetersPerSecond = (v: number) => Math.min(Math.round(v * 1000), 0xfffe);
  const altitudes = speeds && ride.altitudes?.length ? ride.altitudes : null;
  const altitude = (meters: number | undefined) => (meters !== undefined && Number.isFinite(meters) ? Math.min(Math.max(Math.round((meters + 500) * 5), 0), 0xfffe) : null);
  // Each timed GPS point goes on the sample nearest its second.
  const positions = new Map<number, [number, number]>();
  for (const [lat, lng, second] of ride.route ?? []) {
    if (second === undefined || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    const i = Math.round(second / step);
    if (i >= 0 && i < samples && !positions.has(i)) positions.set(i, [semicircles(lat), semicircles(lng)]);
  }
  const reading = (v: number | undefined, max: number) => (v !== undefined && Number.isFinite(v) && v >= 0 ? Math.min(Math.round(v), max) : null);

  if (garmin) {
    write(MESSAGES.garminFileId, [4, 1, garmin.product, garmin.unitId ?? null, start]);
    const software = GARMIN_MODELS.find((model) => model.product === garmin.product)?.software;
    if (software !== undefined) write(MESSAGES.fileCreator, [software]);
    // Index 0 is the recording device; source 5 means local, not a paired sensor.
    write(MESSAGES.deviceInfo, [start, 0, 1, garmin.unitId ?? null, garmin.product, software ?? null, 5]);
  } else {
    write(MESSAGES.fileId, [4, FIT_MANUFACTURER_LACTIC, 0, 1, start, FIT_PRODUCT_NAME]);
  }
  write(MESSAGES.event, [start, 0, 0]); // timer start
  for (let i = 0; i < samples; i++) {
    const hr = reading(ride.heartRate[i], 254);
    const values = [start + i * step, reading(ride.watts[i], 0xfffe), hr === 0 ? null : hr, reading(ride.cadence[i], 254)];
    const at = positions.get(i);
    const moved = speeds ? [...values, centimeters(distance[i]), millimetersPerSecond(speeds[i])] : null;
    if (moved && (at || altitudes)) write(at ? MESSAGES.routed : MESSAGES.climbing, [...moved, altitude(altitudes?.[i]), ...(at ?? [])]);
    else if (at) write(MESSAGES.placed, [...values, ...at]);
    else if (moved) write(MESSAGES.moving, moved);
    else write(MESSAGES.record, values);
  }
  write(MESSAGES.event, [end, 0, 4]); // timer stop all
  // Lap boundaries as sample indexes, each inside the ride and after the one before.
  const firsts = [0];
  for (const second of ride.laps ?? []) {
    const i = Math.round(second / step);
    if (i > firsts.at(-1)! && i < samples) firsts.push(i);
  }
  // Power, heart rate and cadence over samples [first, next): means and maxes (heart rate leaves
  // out its 0, no reading, seconds), the work in joules and the kcal that work burned.
  const summary = (first: number, next: number) => {
    const stats = (values: number[], max: number, skipZeros: boolean, peaks?: number[] | null): [number | null, number | null] => {
      let sum = 0, count = 0, top = 0;
      for (let i = first; i < next; i++) {
        const v = reading(values[i], max);
        if (v === null || (skipZeros && v === 0)) continue;
        sum += v;
        count++;
        top = Math.max(top, v, reading(peaks?.[i], max) ?? 0);
      }
      return top > 0 ? [Math.round(sum / count), top] : [null, null];
    };
    let joules = 0;
    for (let i = first; i < next; i++) joules += (reading(ride.watts[i], 0xfffe) ?? 0) * step;
    const [avgPower, maxPower] = stats(ride.watts, 0xfffe, false, ride.peaks?.watts);
    const [avgHr, maxHr] = stats(ride.heartRate, 254, true, ride.peaks?.heartRate);
    const [avgCadence] = stats(ride.cadence, 254, false);
    // Calories only from power: a heart-rate-only ride leaves them out rather than guess.
    const kcal = kcalFromWork(joules);
    return {
      avgPower, maxPower, avgHr, maxHr, avgCadence,
      work: joules > 0 ? Math.min(Math.round(joules), 0xfffffffe) : null,
      kcal: kcal === null ? null : Math.min(kcal, 0xfffe),
    };
  };
  firsts.forEach((first, n) => {
    const next = firsts[n + 1] ?? samples;
    const lapMillis = (next - first) * step * 1000;
    const { avgPower, maxPower, avgHr, maxHr, avgCadence, work, kcal } = summary(first, next);
    const last = n === firsts.length - 1;
    // lap_trigger 0 = manual (a new block), 7 = session end.
    write(MESSAGES.lap, [start + (next - 1) * step, n, start + first * step, lapMillis, lapMillis, avgPower, maxPower, avgHr, maxHr, avgCadence, 9, 1, last ? 7 : 0, speeds ? centimeters(distance[next - 1] - (first > 0 ? distance[first - 1] : 0)) : null, work, kcal]);
  });
  const total = speeds ? (distance[samples - 1] ?? 0) : null;
  const whole = summary(0, samples);
  const best = reading(ride.bestSecond ?? undefined, 0xfffe);
  if (whole.maxPower !== null && best !== null) whole.maxPower = Math.max(whole.maxPower, best);
  const top = speeds ? speeds.reduce((a, v) => Math.max(a, v), 0) : null;
  write(MESSAGES.session, [
    end, start, millis, millis, FIT_SPORT_CYCLING, subSport, 0, firsts.length, 8, 1,
    total === null ? null : centimeters(total),
    total === null || seconds === 0 ? null : millimetersPerSecond(total / seconds),
    top === null ? null : millimetersPerSecond(top),
    whole.work, whole.kcal, whole.avgPower, whole.maxPower, whole.avgHr, whole.maxHr, whole.avgCadence,
  ]);
  write(MESSAGES.activity, [end, millis, 1, 0, 26, 1]);

  return finish();
}

/** Degrees to FIT's semicircles. */
const semicircles = (degrees: number) => Math.round((degrees * 2 ** 31) / 180);
