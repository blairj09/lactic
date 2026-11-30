/** What a ride is, for whether a power meter alone can start it. */
export interface StartRide {
  /** A free ride with another app (Zwift, Rouvy) on the trainer: Lactic only reads and records. */
  appTrainer: boolean;
  /** A free ride with Lactic on the trainer: one ERG target or a grade, so it needs the trainer. */
  erg: boolean;
  /** A ramp or 20-minute FTP test: the trainer holds its targets. */
  ftpTest: boolean;
}

/**
 * A power meter alone starts the ride with another app on the trainer, or in a planned workout
 * followed by hand: Lactic shows the targets and the rider turns the resistance to hit them.
 */
export const powerMeterStarts = (ride: StartRide): boolean => ride.appTrainer || (!ride.erg && !ride.ftpTest);

/** Something to ride with: the trainer, or the power meter when that's enough. */
export const canStartRide = (ride: StartRide, connected: { trainer?: unknown; powerMeter?: unknown }): boolean =>
  !!connected.trainer || (powerMeterStarts(ride) && !!connected.powerMeter);

/** Why the ride can't start yet, for the play button's tooltip. */
export const startNeeds = (ride: StartRide): string =>
  ride.appTrainer ? "Connect a sensor first" : powerMeterStarts(ride) ? "Connect a trainer or power meter first" : "Connect the trainer first";
