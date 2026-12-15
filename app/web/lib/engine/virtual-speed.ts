// Virtual speed and distance for an indoor ride: how fast the rider's power would carry them along a
// road, second by second, so ride files carry distance the way Zwift's and TrainerRoad's do and
// Strava counts the miles. Same forces as course pacing (gravity on the grade, rolling resistance and
// air, 97.6% drivetrain), with the bike's momentum carried between seconds, so easing off or
// stopping pedalling coasts down rather than dropping to zero at once, and a descent carries speed.
// A plain indoor ride is a flat, windless road at sea level; a virtual route sets grade, air
// density and wind each second.
// No browser or Node APIs, so it runs and tests anywhere.

import { riderOf } from "./course/pacing";

/** The bike in the model. */
export interface VirtualBike {
  /** Drag area, m². */
  cda: number;
  /** Rolling resistance coefficient. */
  crr: number;
  bikeKg: number;
}

/** The road under the rider for one step. */
export interface VirtualRoad {
  /** Rise over run; negative is downhill. Default 0. */
  grade?: number;
  /** Air density, kg/m³. Default sea level. */
  rho?: number;
  /** Headwind, m/s; negative is a tailwind. Default 0. */
  headwind?: number;
}

/** A road bike on the hoods: the setup course pacing uses for a typical ride. */
export const ROAD_BIKE: VirtualBike = { cda: 0.32, crr: 0.0045, bikeKg: 8.5 };
const SEA_LEVEL_RHO = 1.225; // kg/m³
const G = 9.81;
const DRIVETRAIN = 0.976;
/** Fastest the model goes, m/s (about 80 km/h), so a spike in the power reading can't run away. */
const MAX_SPEED = 22;
/** Integration slices per second. */
const SLICES = 4;

/**
 * Speed in m/s after `seconds` at `watts`, starting at `speed`, for a rider of `weightKg` (75 kg
 * when not known) on `bike` and `road`. Missing, negative or zero power coasts.
 */
export function virtualStep(speed: number, watts: number, weightKg: number | null, bike: VirtualBike, road: VirtualRoad = {}, seconds = 1): number {
  const mass = riderOf({ ftp: null, weightKg }).weightKg + bike.bikeKg;
  const theta = Math.atan(road.grade ?? 0);
  const gravityAndRolling = mass * G * (Math.sin(theta) + bike.crr * Math.cos(theta));
  const air = 0.5 * (road.rho ?? SEA_LEVEL_RHO) * bike.cda;
  const headwind = road.headwind ?? 0;
  const power = Number.isFinite(watts) && watts > 0 ? watts * DRIVETRAIN : 0;
  const dt = Math.max(1, seconds) / SLICES;
  let v = Number.isFinite(speed) && speed > 0 ? speed : 0;
  for (let i = 0; i < SLICES; i++) {
    // The rider's power adds kinetic energy; then the grade, rolling and air push back (or a descent
    // pulls), as forces, so gravity moves a bike that is standing still.
    const pedalled = Math.sqrt(v * v + (2 * power * dt) / mass);
    const wind = pedalled + headwind;
    const force = gravityAndRolling + air * wind * Math.abs(wind);
    v = Math.min(MAX_SPEED, Math.max(0, pedalled - (force / mass) * dt));
  }
  return v;
}

/**
 * Speed in m/s at each sample of `watts` (one every `stepSeconds`) on a flat, windless road with a
 * typical road bike, for a rider of `weightKg` (75 kg when not known). Starts from a standstill.
 */
export function virtualSpeeds(watts: readonly number[], weightKg: number | null, stepSeconds = 1): number[] {
  let v = 0;
  return watts.map((w) => (v = virtualStep(v, w, weightKg, ROAD_BIKE, {}, stepSeconds)));
}

/** Meters covered at `speeds` (m/s, one every `stepSeconds`). */
export function virtualDistance(speeds: readonly number[], stepSeconds = 1): number {
  return speeds.reduce((sum, v) => sum + v * Math.max(1, stepSeconds), 0);
}
