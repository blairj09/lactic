import { expect, it, vi } from "vitest";
import type { SensorHub } from "./ble/sensor-hub";
import { isRiding, setLiveRide, subscribeRiding } from "./live-ride";

it("tells listeners when a ride starts and is over, not on every sensor change", () => {
  const heard = vi.fn();
  const stop = subscribeRiding(heard);
  const hub = {} as SensorHub;
  setLiveRide({ hub, riding: false });
  expect(heard).toHaveBeenCalledTimes(0);
  setLiveRide({ hub, riding: true });
  setLiveRide({ hub, riding: true });
  expect(isRiding()).toBe(true);
  expect(heard).toHaveBeenCalledTimes(1);
  // Leaving the Ride screen.
  setLiveRide(null);
  expect(isRiding()).toBe(false);
  expect(heard).toHaveBeenCalledTimes(2);
  stop();
  setLiveRide({ hub, riding: true });
  expect(heard).toHaveBeenCalledTimes(2);
  setLiveRide(null);
});
