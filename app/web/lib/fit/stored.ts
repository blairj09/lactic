// Where a stored ride went, as the FIT encoder takes it: a GPS track outdoors, a virtual route with
// its speed and elevation, or flat-road virtual speed indoors. File exports and Strava uploads both
// use it, so they write the same ride.
// No browser or Node APIs, so it runs and tests anywhere.

import { virtualSpeeds } from "../engine/virtual-speed";
import type { RideSamples } from "./encode";

type Point = [number, number, number?];

export interface StoredPlace {
  /** The ride's source: "app" for rides ridden in Lactic. */
  source: string;
  /** Seconds between samples of every channel. */
  step: number;
  watts: readonly number[];
  route?: Point[] | null;
  virtualSpeed?: number[] | null;
  virtualAltitude?: number[] | null;
  virtualRoute?: Point[] | null;
}

export function storedRidePlace(ride: StoredPlace, weightKg: number | null): Pick<RideSamples, "indoor" | "route" | "speeds" | "altitudes"> {
  // A virtual route, or an imported virtual ride, keeps the speed it was ridden at.
  if (ride.virtualSpeed?.length) return { indoor: true, route: ride.virtualRoute ?? null, speeds: ride.virtualSpeed, altitudes: ride.virtualAltitude ?? null };
  const outdoor = !!ride.route?.length;
  // Other rides ridden in Lactic get flat-road virtual speed; an imported ride keeps what its own file had.
  const speeds = !outdoor && ride.source === "app" ? virtualSpeeds(ride.watts, weightKg, ride.step) : null;
  return { indoor: !outdoor, route: ride.route ?? null, speeds, altitudes: null };
}

/** The second-by-second readings kept for rides recorded in Lactic, for files made from them later. */
export interface RideSeconds {
  watts: number[];
  heartRate: number[];
  cadence: number[];
}

export interface StoredReadings extends Omit<StoredPlace, "watts"> {
  watts: (number | null)[] | null;
  heartRate: (number | null)[] | null;
  cadence: (number | null)[] | null;
  peaks?: RideSamples["peaks"];
  /** Rides recorded before these were kept, and imported ones, have only the chart's means. */
  seconds?: RideSeconds | null;
  bestSecond?: number | null;
}

/**
 * A stored ride's readings and place for the FIT encoder: every second when they were kept, else the
 * chart's means with the maxes put right. Null when it has no readings.
 */
export function storedRideSamples(ride: StoredReadings, weightKg: number | null): Omit<RideSamples, "startedAt" | "laps"> | null {
  const filled = (values: (number | null)[] | null) => (values ?? []).map((v) => v ?? 0);
  const means = { watts: filled(ride.watts), heartRate: filled(ride.heartRate), cadence: filled(ride.cadence) };
  const points = Math.max(means.watts.length, means.heartRate.length, means.cadence.length);
  if (!points) return null;
  const s = ride.seconds;
  const length = s?.watts.length ?? 0;
  // Only if they cover the ride the chart does.
  if (s && Math.ceil(length / ride.step) === points && s.heartRate.length === length && s.cadence.length === length) {
    const place = {
      ...ride,
      step: 1,
      watts: s.watts,
      virtualSpeed: ride.virtualSpeed?.length ? s.watts.map((_, i) => ride.virtualSpeed![Math.floor(i / ride.step)] ?? 0) : null,
      virtualAltitude: ride.virtualAltitude?.length ? secondsOfAltitude(ride.virtualAltitude, ride.step, length) : null,
    };
    return { stepSeconds: 1, watts: s.watts, heartRate: s.heartRate, cadence: s.cadence, ...storedRidePlace(place, weightKg) };
  }
  return { stepSeconds: ride.step, ...means, peaks: ride.peaks, bestSecond: ride.bestSecond, ...storedRidePlace({ ...ride, watts: means.watts }, weightKg) };
}

/** Elevation each second, on straight lines between the stored points, each of which is its point's last second. */
function secondsOfAltitude(points: number[], step: number, length: number): number[] {
  const endOf = (point: number) => Math.min((point + 1) * step, length) - 1;
  return Array.from({ length }, (_, i) => {
    const point = Math.min(Math.floor(i / step), points.length - 1);
    if (point === 0) return points[0];
    const from = endOf(point - 1);
    return points[point - 1] + ((points[point] - points[point - 1]) * Math.min(1, (i - from) / (endOf(point) - from)));
  });
}
