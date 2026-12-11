// Virtual speed and distance for an indoor ride: how fast the rider's power would carry them along a
// flat, windless road, second by second, so ride files carry distance the way Zwift's and
// TrainerRoad's do and Strava counts the miles. Same physics as course pacing (rolling resistance and
// air, 97.6% drivetrain), with the bike's momentum carried between seconds, so easing off or
// stopping pedalling coasts down rather than dropping to zero at once.
// No browser or Node APIs, so it runs and tests anywhere.

import { riderOf } from "./course/pacing";

/** A road bike on the hoods: the setup course pacing uses for a typical ride. */
const ROAD = { cda: 0.32, crr: 0.0045, bikeKg: 8.5 };
const RHO = 1.225; // air at sea level, kg/m³
const G = 9.81;
const DRIVETRAIN = 0.976;
/** Fastest the model goes, m/s (about 80 km/h), so a spike in the power reading can't run away. */
const MAX_SPEED = 22;
/** Integration slices per second. */
const SLICES = 4;

/**
 * Speed in m/s at each sample of `watts` (one every `stepSeconds`), for a rider of `weightKg` (75 kg
 * when not known). Starts from a standstill.
 */
export function virtualSpeeds(watts: readonly number[], weightKg: number | null, stepSeconds = 1): number[] {
  const mass = riderOf({ ftp: null, weightKg }).weightKg + ROAD.bikeKg;
  const rolling = mass * G * ROAD.crr;
  const air = 0.5 * RHO * ROAD.cda;
  const dt = Math.max(1, stepSeconds) / SLICES;
  let v = 0;
  return watts.map((w) => {
    const power = Number.isFinite(w) && w > 0 ? w * DRIVETRAIN : 0;
    for (let i = 0; i < SLICES; i++) {
      // Kinetic energy gains the rider's power and loses what rolling and air take at this speed.
      const energy = 0.5 * mass * v * v + (power - v * (rolling + air * v * v)) * dt;
      v = energy > 0 ? Math.min(MAX_SPEED, Math.sqrt((2 * energy) / mass)) : 0;
    }
    return v;
  });
}

/** Meters covered at `speeds` (m/s, one every `stepSeconds`). */
export function virtualDistance(speeds: readonly number[], stepSeconds = 1): number {
  return speeds.reduce((sum, v) => sum + v * Math.max(1, stepSeconds), 0);
}
