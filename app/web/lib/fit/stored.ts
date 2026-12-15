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
