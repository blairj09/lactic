import { describe, expect, it } from "vitest";
import { steady, type Workout } from "../engine/workout";
import { alertsChanged, intervalAlerts, readLead, readMode, type AlertRide } from "./interval-alerts";

const workout: Workout = {
  name: "Threshold 2x8",
  segments: [steady(600, 0.5), steady(480, 0.95), steady(240, 0.5), steady(480, 0.95), steady(120, 0.5), steady(120, 0.5)],
};
const NOW = 1_800_000_000_000;
const ride = (position: number, extra: Partial<AlertRide> = {}): AlertRide => ({
  workout,
  ftp: 300,
  position,
  running: true,
  free: false,
  finished: false,
  ended: false,
  ...extra,
});

describe("interval alerts", () => {
  it("warns before each change of target, timed from now", () => {
    const alerts = intervalAlerts(ride(0), NOW, "sound", 10);
    expect(alerts.map((a) => a.at - NOW / 1000)).toEqual([590, 1070, 1310, 1790]);
    expect(alerts[0].title).toMatch(/ in 10 s$/);
    expect(alerts[0].body).toBe("285 W for 8:00");
    expect(alerts[1].body).toBe("150 W for 4:00");
  });

  it("skips a change that keeps the same target", () => {
    const alerts = intervalAlerts(ride(0), NOW, "sound", 10);
    // The last two intervals share 150 W: no alert between them.
    expect(alerts).toHaveLength(4);
  });

  it("drops alerts gone by, keeping one for a couple of seconds as it fires", () => {
    expect(intervalAlerts(ride(591), NOW, "sound", 10)).toHaveLength(4);
    expect(intervalAlerts(ride(593), NOW, "sound", 10)).toHaveLength(3);
  });

  it("never warns before the interval ahead of the change has started", () => {
    const short: Workout = { name: "Short", segments: [steady(300, 0.5), steady(5, 1.2), steady(300, 0.5)] };
    const alerts = intervalAlerts({ ...ride(0), workout: short }, NOW, "sound", 10);
    expect(alerts[1].at - NOW / 1000).toBe(300);
    expect(alerts[1].title).toMatch(/ in 5 s$/);
  });

  it("has none when paused, done, in free ERG or off", () => {
    expect(intervalAlerts(ride(0, { running: false }), NOW, "sound")).toEqual([]);
    expect(intervalAlerts(ride(0, { finished: true }), NOW, "sound")).toEqual([]);
    expect(intervalAlerts(ride(0, { free: true }), NOW, "sound")).toEqual([]);
    expect(intervalAlerts(ride(0), NOW, "off")).toEqual([]);
    expect(intervalAlerts(null, NOW, "sound")).toEqual([]);
  });

  it("keeps ids stable as the ride goes on, so the phone isn't handed the same list every second", () => {
    const a = intervalAlerts(ride(100), NOW, "sound");
    const b = intervalAlerts(ride(101), NOW + 1000, "sound");
    expect(alertsChanged({ mode: "sound", alerts: a }, "sound", b)).toBe(false);
    // A skip moves every moment.
    const c = intervalAlerts(ride(400), NOW + 1000, "sound");
    expect(alertsChanged({ mode: "sound", alerts: a }, "sound", c)).toBe(true);
    expect(alertsChanged({ mode: "sound", alerts: a }, "vibrate", a)).toBe(true);
    expect(alertsChanged(null, "sound", [])).toBe(false);
  });

  it("reads its settings", () => {
    expect(readMode(null)).toBe("sound");
    expect(readMode("vibrate")).toBe("vibrate");
    expect(readLead("20")).toBe(20);
    expect(readLead("7")).toBe(10);
  });
});
