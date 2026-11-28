// What a ride can start with. A trainer starts anything. Without one, a power meter starts a planned
// workout, ridden by hand (the rider turns the resistance to the target), or a free ride with
// another app on the trainer. FTP tests still need a trainer. Pure, so it tests in Node.

/** What's connected. */
export interface RideGear {
  trainer: boolean;
  powerMeter: boolean;
  heartRate: boolean;
}

/** The ride picked. */
export interface RideKind {
  /** A free ride, no workout to follow. */
  free: boolean;
  /** A free ride with another app on the trainer: Lactic only reads and records. */
  appTrainer: boolean;
  /** The ramp test or the 20-minute test. */
  ftpTest: boolean;
}

/** A planned workout on a power meter with no trainer: the targets are a guide and the rider sets the resistance. */
export const isManualRide = (gear: Pick<RideGear, "trainer" | "powerMeter">, kind: Pick<RideKind, "free">) => !kind.free && !gear.trainer && gear.powerMeter;

/** Something that reads power to ride with, so pedaling can start the ride too. */
export function canStartRide(gear: RideGear, kind: RideKind): boolean {
  if (gear.trainer) return true;
  if (!gear.powerMeter) return false;
  return kind.appTrainer || (!kind.free && !kind.ftpTest);
}

/** Why Play is off, or null when it's on. A free ride with another app on the trainer starts on heart rate alone. */
export function playBlocked(gear: RideGear, kind: RideKind): string | null {
  if (canStartRide(gear, kind) || (kind.appTrainer && gear.heartRate)) return null;
  if (kind.appTrainer) return "Connect a sensor first";
  if (kind.free) return "Connect the trainer first";
  if (kind.ftpTest) return "This test needs a trainer";
  return "Connect a trainer or power meter first";
}
