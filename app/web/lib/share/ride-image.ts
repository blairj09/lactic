// What the Share image picture shows (src/share draws it): the ride's name, a line about the main
// set, the chart thinned to what a picture can hold, and four totals. Totals come from the stored
// ride; nothing here computes a metric of its own beyond means of readings for drawing.
// No browser or Node APIs, so it runs and tests anywhere.

import type { ChartStream, RideInterval } from "../engine/ride-detail";
import { EFFORT_FROM } from "../engine/segment-roles";
import { powerZone, type Workout } from "../engine/workout";
import { formatDuration } from "../format";
import { formatDistance, formatElevation, type UnitSystem } from "../units";

/** A stretch of the chart: from and to are shares of the ride, height a share of the power scale. */
export interface ImageBlock {
  from: number;
  to: number;
  height: number;
  /** 1 to 7; 0 without an FTP to place it. */
  zone: number;
}

export interface ImageStat {
  label: string;
  value: string;
  unit: string;
  /** The heart rate total, which doubles as the key to the chart's heart rate line. */
  heart?: true;
}

export interface RideImage {
  day: string;
  title: string;
  /** "3 × 15 min at 240 W", or the distance and average power of a ride without intervals. */
  line: string;
  stats: ImageStat[];
  chart:
    | { kind: "power"; blocks: ImageBlock[]; power: number[] | null; heart: (number | null)[] | null }
    /** A virtual route: heights as shares of the climb, evenly spaced along the road. */
    | { kind: "route"; profile: number[] }
    | { kind: "none" };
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

/** Points a line is thinned to, and bars a ride without targets is drawn with. */
const LINE_POINTS = 420;
const BARS = 120;
const PROFILE_POINTS = 240;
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

/** The road ridden, heights at even distances, as shares from its lowest to its highest point. */
function routeProfile(altitude: number[], speed: number[], step: number): number[] {
  const n = Math.min(altitude.length, speed.length);
  const at: number[] = [];
  let meters = 0;
  for (let i = 0; i < n; i++) at.push((meters += speed[i] * step));
  if (n < 2 || meters <= 0) return [];
  const low = altitude.slice(0, n).reduce((a, b) => Math.min(a, b), Infinity);
  const high = altitude.slice(0, n).reduce((a, b) => Math.max(a, b), -Infinity);
  // A flat road stays flat rather than having its ripples stretched into hills.
  const span = Math.max(high - low, 40);
  let k = 0;
  return Array.from({ length: PROFILE_POINTS }, (_, i) => {
    const want = (i / (PROFILE_POINTS - 1)) * meters;
    while (k < n - 1 && at[k] < want) k++;
    return (altitude[k] - low) / span;
  });
}

function climbed(altitude: number[]): number {
  let gain = 0;
  for (let i = 1; i < altitude.length; i++) gain += Math.max(0, altitude[i] - altitude[i - 1]);
  return gain;
}

function powerChart(stream: ImageStream, ftp: number | null): RideImage["chart"] {
  const watts = stream.watts?.length ? stream.watts : null;
  const beats = stream.heartRate?.some((v) => v > 0) ? stream.heartRate : null;
  if (!watts && !beats) return { kind: "none" };

  let blocks: ImageBlock[] = [];
  let power: number[] | null = null;
  if (watts) {
    const line = thin(watts, LINE_POINTS, false).map((v) => v ?? 0);
    // What the workout asked for makes the blocks; where it asked for nothing, what was ridden does.
    const ridden = thin(watts, BARS, false);
    const target = stream.target?.some((v) => v !== null && v > 0) ? stream.target : null;
    const heights = watts.map((_, i) => target?.[i] ?? ridden[Math.min(ridden.length - 1, Math.floor((i * ridden.length) / watts.length))] ?? 0);
    const top = Math.max(line.reduce((a, b) => Math.max(a, b), 0), heights.reduce((a, b) => Math.max(a, b), 0), (ftp ?? 0) * 1.05, 1);
    const n = watts.length;
    heights.forEach((h, i) => {
      const last = blocks.at(-1);
      if (last && last.height === h / top) last.to = (i + 1) / n;
      else blocks.push({ from: i / n, to: (i + 1) / n, height: h / top, zone: ftp ? powerZone(h / ftp) : 0 });
    });
    blocks = blocks.filter((b) => b.height > 0);
    power = line.map((v) => v / top);
  }

  let heart: (number | null)[] | null = null;
  if (beats) {
    const line = thin(beats, LINE_POINTS, true);
    const read = line.filter((v): v is number => v !== null);
    const low = read.reduce((a, b) => Math.min(a, b), Infinity);
    const span = Math.max(read.reduce((a, b) => Math.max(a, b), 0) - low, 40);
    heart = line.map((v) => (v === null ? null : (v - low) / span));
  }
  return { kind: "power", blocks, power, heart };
}

/** Everything the picture says about a ride. `day` is the ride's date as shown elsewhere. */
export function rideImage(ride: ImageRide, stream: ImageStream | null, options: { ftp: number | null; units: UnitSystem; day: string }): RideImage {
  const { units } = options;
  const altitude = stream?.virtualAltitude?.length ? stream.virtualAltitude : null;
  const profile = altitude && stream?.virtualSpeed ? routeProfile(altitude, stream.virtualSpeed, stream.step) : [];
  const onRoute = profile.length > 0;
  const distance = ride.distanceMeters ? formatDistance(ride.distanceMeters, units) : null;
  const set = onRoute ? null : mainSet(stream?.workout, stream?.intervals);

  const line = onRoute
    ? ["Virtual route", distance, `${formatElevation(climbed(altitude!), units)} up`]
    : set
      ? [`${set.reps > 1 ? `${set.reps} × ` : ""}${seconds(set.duration)}${set.watts ? ` at ${set.watts} W` : ""}`]
      : [distance && (ride.virtualDistance ? `Virtual · ${distance}` : distance), ride.averagePower ? `${Math.round(ride.averagePower)} W average` : null];

  const stats: ImageStat[] = [{ label: "Time", value: formatDuration(ride.durationSeconds), unit: "" }];
  if (ride.normalizedPower !== null) stats.push({ label: "Normalized", value: String(Math.round(ride.normalizedPower)), unit: "W" });
  if (ride.trainingStress !== null) stats.push({ label: "Stress", value: String(Math.round(ride.trainingStress)), unit: "TSS" });
  if (ride.averageHr !== null) stats.push({ label: "Heart rate", value: String(Math.round(ride.averageHr)), unit: "bpm", heart: true });

  return {
    day: options.day,
    title: ride.name?.trim() || "Ride",
    line: line.filter(Boolean).join(" · "),
    stats,
    chart: onRoute ? { kind: "route", profile } : stream ? powerChart(stream, options.ftp) : { kind: "none" },
  };
}
