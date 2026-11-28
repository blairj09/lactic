import { describe, expect, it } from "vitest";
import { canStartRide, isManualRide, playBlocked, type RideGear, type RideKind } from "./start";

const none: RideGear = { trainer: false, powerMeter: false, heartRate: false };
const trainer: RideGear = { ...none, trainer: true };
const powerMeter: RideGear = { ...none, powerMeter: true };
const heartRate: RideGear = { ...none, heartRate: true };

const workout: RideKind = { free: false, appTrainer: false, ftpTest: false };
const ftpTest: RideKind = { ...workout, ftpTest: true };
const freeErg: RideKind = { free: true, appTrainer: false, ftpTest: false };
const appTrainer: RideKind = { free: true, appTrainer: true, ftpTest: false };

describe("starting a ride", () => {
  it("starts anything with a trainer", () => {
    for (const kind of [workout, ftpTest, freeErg, appTrainer]) {
      expect(canStartRide(trainer, kind)).toBe(true);
      expect(playBlocked(trainer, kind)).toBeNull();
    }
  });

  it("starts a planned workout on a power meter alone, ridden by hand", () => {
    expect(canStartRide(powerMeter, workout)).toBe(true);
    expect(playBlocked(powerMeter, workout)).toBeNull();
    expect(isManualRide(powerMeter, workout)).toBe(true);
    expect(isManualRide(trainer, workout)).toBe(false);
    expect(isManualRide({ ...trainer, powerMeter: true }, workout)).toBe(false);
    // Nothing paired yet: not manual, so a trainer owner still sees ERG before the trainer connects.
    expect(isManualRide(none, workout)).toBe(false);
  });

  it("keeps FTP tests to a trainer", () => {
    expect(canStartRide(powerMeter, ftpTest)).toBe(false);
    expect(playBlocked(powerMeter, ftpTest)).toBe("This test needs a trainer");
  });

  it("doesn't start a planned workout on heart rate alone", () => {
    expect(canStartRide(heartRate, workout)).toBe(false);
    expect(playBlocked(heartRate, workout)).toBe("Connect a trainer or power meter first");
    expect(playBlocked(none, workout)).toBe("Connect a trainer or power meter first");
  });

  it("keeps a free ride with Lactic on the trainer to a trainer", () => {
    expect(canStartRide(powerMeter, freeErg)).toBe(false);
    expect(playBlocked(powerMeter, freeErg)).toBe("Connect the trainer first");
    expect(isManualRide(none, freeErg)).toBe(false);
  });

  it("starts a free ride with another app on the trainer on a power meter, or heart rate by Play", () => {
    expect(canStartRide(powerMeter, appTrainer)).toBe(true);
    expect(canStartRide(heartRate, appTrainer)).toBe(false);
    expect(playBlocked(heartRate, appTrainer)).toBeNull();
    expect(playBlocked(none, appTrainer)).toBe("Connect a sensor first");
  });
});
