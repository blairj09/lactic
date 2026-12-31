// What the Share image picture shows (src/share draws it): the ride's name, a line about the main
// set, the ride as columns (height is power, color is heart rate), and four totals. Totals come from the stored
// ride; nothing here computes a metric of its own beyond means of readings for drawing.
// No browser or Node APIs, so it runs and tests anywhere.

import type { ChartStream, RideInterval } from "../engine/ride-detail";
import { EFFORT_FROM } from "../engine/segment-roles";
import type { Workout } from "../engine/workout";
import { formatDuration } from "../format";
import { formatDistance, formatElevation, type UnitSystem } from "../units";

/** One column of the chart, both as shares: how tall it is and how hot it's colored (0 easy, 1 all out). */
export interface ImageColumn {
  height: number;
  heat: number;
}

export interface ImageStat {
  label: string;
  value: string;
  unit: string;
  /** The total the chart's colors stand for, so it carries their key. */
  key?: true;
}

export interface RideImage {
  day: string;
  title: string;
  /** "3 × 15 min at 240 W", or the distance and average power of a ride without intervals. */
  line: string;
  stats: ImageStat[];
  /** Even slices of the ride's time, or of the road on a hilly virtual route. Empty without readings. */
  columns: ImageColumn[];
}

export interface ImageRide {
  name: string | null;
  durationSeconds: number;
  distanceMeters: number | null;
  virtualDistance?: boolean;
  averagePower: number | null;
  normalizedPower: number | null;
  trainingStress: number | null;
  averageHr: number | null;
}

export type ImageStream = ChartStream & { workout?: Workout | null; intervals?: RideInterval[] | null };

/** Few enough that each column reads as one of the logo's steps. */
export const COLUMNS = 39;
/** Shares of max heart rate where the colors start and end: easy spinning, and close to all out. */
const COOL = 0.56;
const HOT = 0.95;
/** Max heart rate for a rider who hasn't set one. */
const USUAL_MAX_HR = 185;
/** Without heart rate the colors follow power: shares of FTP where they start and end. */
const COOL_POWER = 0.45;
const HOT_POWER = 1.2;
/** A road with less between its lowest and highest point than this, in meters, is flat: its shape would say nothing about the ride. */
const FLAT_ROAD = 40;
/** An interval counts as ridden from this share of its time. */
const RIDDEN_SHARE = 0.8;

const seconds = (s: number) => (s < 60 ? `${s} s` : s % 60 === 0 ? `${s / 60} min` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`);

/** The workout's main set as ridden: the repeated effort with the most time in it. Null without efforts. */
export function mainSet(workout: Workout | null | undefined, intervals: RideInterval[] | null | undefined): { reps: number; duration: number; watts: number | null } | null {
  if (!workout || !intervals) return null;
  const sets = new Map<string, { reps: number; duration: number; joules: number; powered: number }>();
  workout.segments.forEach((s, i) => {
    if (s.kind !== "steady" || s.opener || s.target < EFFORT_FROM) return;
    const done = intervals.find((v) => v.index === i);
    if (!done || done.ridden < s.duration * RIDDEN_SHARE) return;
    const key = `${s.duration}@${s.target.toFixed(2)}`;
    const set = sets.get(key) ?? { reps: 0, duration: s.duration, joules: 0, powered: 0 };
    set.reps++;
    if (done.power !== null) {
      set.joules += done.power * done.ridden;
      set.powered += done.ridden;
    }
    sets.set(key, set);
  });
  let best: { reps: number; duration: number; joules: number; powered: number } | null = null;
  for (const set of sets.values()) if (!best || set.reps * set.duration > best.reps * best.duration) best = set;
  return best && { reps: best.reps, duration: best.duration, watts: best.powered ? Math.round(best.joules / best.powered) : null };
}

/** Means over `count` even slices; a slice without readings is null. */
function thin(values: (number | null)[], count: number, skipZeros: boolean): (number | null)[] {
  const n = Math.min(count, values.length);
  return Array.from({ length: n }, (_, i) => {
    const slice = values.slice(Math.floor((i * values.length) / n), Math.floor(((i + 1) * values.length) / n)).filter((v): v is number => v !== null && (!skipZeros || v > 0));
    return slice.length ? slice.reduce((a, b) => a + b, 0) / slice.length : null;
  });
}

const share = (v: number, low: number, high: number) => Math.max(0, Math.min(1, (v - low) / (high - low)));
const highest = (values: (number | null)[]) => values.reduce<number>((a, b) => Math.max(a, b ?? 0), 0);

/** A color for each slice: by heart rate, else by power against FTP, else all the same. */
function heats(watts: (number | null)[], beats: (number | null)[] | null, ftp: number | null, maxHr: number): number[] {
  if (!beats) return watts.map((w) => (ftp ? share((w ?? 0) / ftp, COOL_POWER, HOT_POWER) : 0.25));
  // A dropped strap keeps the last reading's color.
  let last = beats.find((v) => v !== null) ?? 0;
  return beats.map((v) => share((last = v ?? last) / maxHr, COOL, HOT));
}

/** Which slice of the road each reading was on, for a virtual route; the road is cut into even distances. */
function alongRoad(speed: number[], step: number): number[] {
  const total = speed.reduce((a, b) => a + b * step, 0);
  if (total <= 0) return [];
  let meters = 0;
  return speed.map((v) => Math.min(COLUMNS - 1, Math.floor(((meters += v * step) / total) * COLUMNS)));
}

/** Means of the readings in each slice; a slice a fast descent skipped over takes the one before it. */
function bySlice(values: number[], slices: number[], skipZeros: boolean): (number | null)[] {
  const sums = Array.from({ length: COLUMNS }, () => ({ sum: 0, n: 0 }));
  slices.forEach((at, i) => {
    if (values[i] === undefined || (skipZeros && values[i] <= 0)) return;
    sums[at].sum += values[i];
    sums[at].n++;
  });
  let last: number | null = null;
  return sums.map(({ sum, n }) => (last = n ? sum / n : last));
}

function climbed(altitude: number[]): number {
  let gain = 0;
  for (let i = 1; i < altitude.length; i++) gain += Math.max(0, altitude[i] - altitude[i - 1]);
  return gain;
}

/** The road's elevation when it has hills to show. A flat virtual road (many Zwift courses) is pictured by its power, like any other ride. */
function hills(stream: ImageStream | null): number[] | null {
  const altitude = stream?.virtualAltitude;
  if (!altitude?.length || !stream?.virtualSpeed?.length) return null;
  const low = altitude.reduce((a, b) => Math.min(a, b), Infinity);
  const high = altitude.reduce((a, b) => Math.max(a, b), -Infinity);
  return high - low >= FLAT_ROAD ? altitude : null;
}

function columnsOf(stream: ImageStream, ftp: number | null, maxHr: number | null): ImageColumn[] {
  const watts = stream.watts?.length ? stream.watts : null;
  const beats = stream.heartRate?.some((v) => v > 0) ? stream.heartRate : null;
  const top = Math.max(maxHr ?? USUAL_MAX_HR, highest(beats ?? []));

  const altitude = hills(stream);
  const slices = altitude ? alongRoad(stream.virtualSpeed!.slice(0, altitude.length), stream.step) : [];
  if (slices.length) {
    const road = bySlice(altitude!, slices, false).map((v) => v ?? altitude![0]);
    const low = road.reduce((a, b) => Math.min(a, b), Infinity);
    // Averaging can take the top off a short, sharp hill; it isn't stretched back up.
    const climb = Math.max(highest(road.map((v) => v - low)), FLAT_ROAD);
    const heat = heats(bySlice(watts ?? [], slices, false), beats && bySlice(beats, slices, true), ftp, top);
    return road.map((v, i) => ({ height: (v - low) / climb, heat: heat[i] }));
  }

  if (!watts && !beats) return [];
  const power = watts && thin(watts, COLUMNS, false);
  const heart = beats && thin(beats, COLUMNS, true);
  const heat = heats(power ?? [], heart, ftp, top);
  // An easy ride stays low: the scale reaches FTP even when the ride didn't. Without power, heart rate is the shape too.
  if (!power) return heat.map((h) => ({ height: 0.15 + h * 0.85, heat: h }));
  const scale = Math.max(highest(power), (ftp ?? 0) * 1.1, 1);
  return power.map((w, i) => ({ height: (w ?? 0) / scale, heat: heat[i] ?? heat.at(-1) ?? 0 }));
}

/** Everything the picture says about a ride. `day` is the ride's date as shown elsewhere. */
export function rideImage(ride: ImageRide, stream: ImageStream | null, options: { ftp: number | null; maxHr: number | null; units: UnitSystem; day: string }): RideImage {
  const { units } = options;
  const altitude = hills(stream);
  const distance = ride.distanceMeters ? formatDistance(ride.distanceMeters, units) : null;
  const set = altitude ? null : mainSet(stream?.workout, stream?.intervals);

  const line = altitude
    ? ["Virtual route", distance, `${formatElevation(climbed(altitude), units)} up`]
    : set
      ? [`${set.reps > 1 ? `${set.reps} × ` : ""}${seconds(set.duration)}${set.watts ? ` at ${set.watts} W` : ""}`]
      : [distance && (ride.virtualDistance ? `Virtual · ${distance}` : distance), ride.averagePower ? `${Math.round(ride.averagePower)} W average` : null];

  const columns = stream ? columnsOf(stream, options.ftp, options.maxHr) : [];
  const byHeart = !!stream?.heartRate?.some((v) => v > 0);
  const byPower = !byHeart && !!options.ftp && !!stream?.watts?.length;
  const stats: ImageStat[] = [{ label: "Time", value: formatDuration(ride.durationSeconds), unit: "" }];
  if (ride.normalizedPower !== null) stats.push({ label: "Normalized", value: String(Math.round(ride.normalizedPower)), unit: "W", ...(byPower && { key: true as const }) });
  if (ride.trainingStress !== null) stats.push({ label: "Stress", value: String(Math.round(ride.trainingStress)), unit: "TSS" });
  if (ride.averageHr !== null) stats.push({ label: "Heart rate", value: String(Math.round(ride.averageHr)), unit: "bpm", ...(byHeart && { key: true as const }) });

  return {
    day: options.day,
    title: ride.name?.trim() || "Ride",
    line: line.filter(Boolean).join(" · "),
    stats,
    columns,
  };
}
