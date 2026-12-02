import { afterEach, describe, expect, it, vi } from "vitest";
import { WATCH_STALE_MS, readHeartSource, watchLine } from "./heart-source";
import { SensorHub } from "./sensor-hub";

describe("heart rate source", () => {
  afterEach(() => vi.useRealTimers());

  it("reads the pick, with the strap as the default", () => {
    expect(readHeartSource("watch")).toBe("watch");
    expect(readHeartSource("strap")).toBe("strap");
    expect(readHeartSource(null)).toBe("strap");
    expect(readHeartSource("garbage")).toBe("strap");
  });

  it("says where the Watch's heart rate comes from", () => {
    expect(watchLine("live", true)).toBe("Apple Watch");
    expect(watchLine("live", false)).toBe("Apple Watch · through iPhone");
    expect(watchLine("ready", false)).toContain("starts with your ride");
  });

  it("takes the Watch's heart rate only once it's picked", () => {
    const hub = new SensorHub();
    hub.watchHeartRate(140);
    expect(hub.getState().heartRate).toBeUndefined();
    hub.setHeartSource("watch");
    expect(hub.getState().watch).toBe("ready");
    hub.watchStarting();
    expect(hub.getState().watch).toBe("starting");
    hub.watchHeartRate(141.6);
    expect(hub.getState()).toMatchObject({ heartRate: 142, watch: "live" });
  });

  it("lets the heart rate go when the Watch goes quiet", () => {
    vi.useFakeTimers();
    const hub = new SensorHub();
    hub.setHeartSource("watch");
    hub.watchHeartRate(150);
    vi.advanceTimersByTime(WATCH_STALE_MS - 1000);
    hub.watchHeartRate(151);
    vi.advanceTimersByTime(WATCH_STALE_MS - 1000);
    expect(hub.getState()).toMatchObject({ heartRate: 151, watch: "live" });
    vi.advanceTimersByTime(2000);
    expect(hub.getState().heartRate).toBeUndefined();
    expect(hub.getState().watch).toBe("waiting");
  });

  it("goes back to the strap", () => {
    const hub = new SensorHub();
    hub.setHeartSource("watch");
    hub.watchHeartRate(150);
    hub.setHeartSource("strap");
    expect(hub.getState()).toMatchObject({ heartSource: "strap", watch: "off", heartRate: undefined });
    hub.watchDone();
    expect(hub.getState().watch).toBe("off");
  });
});
