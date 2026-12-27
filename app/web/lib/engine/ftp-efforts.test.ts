import { describe, expect, it } from "vitest";
import { effortLine, effortRide, estimateFromEfforts, hardTwenties, type EffortRide } from "./ftp-efforts";
import { addDays } from "./pmc";

const TODAY = "2026-12-27";
/** An hour at a steady power and heart rate, with a moment near top heart rate, `ago` days before today. */
const ride = (ago: number, watts: number, bpm: number, minutes = 60): EffortRide => ({
  ...effortRide(addDays(TODAY, -ago), { step: 5, watts: Array(minutes * 12).fill(watts), heartRate: Array(minutes * 12).fill(bpm) })!,
  topHeartRate: 185,
});
const byDate = (rides: EffortRide[]) => [...rides].sort((a, b) => a.date.localeCompare(b.date));
/** Easy rides every four days for 200 days, and one hard 20 minutes 100 days ago. */
const season = (easyWatts = 180) => byDate([...Array.from({ length: 50 }, (_, i) => ride(1 + i * 4, easyWatts, 158)), ride(100, 280, 180)]);

describe("the effort line", () => {
  it("gives the experiment's worked example", () => {
    // research/ftp/weights.json, "example"
    const inputs = {
      gap: 175, usual: -0.005165668, seen: 5, load: -0.025888476, load_year: -0.038421725,
      floor: 0.084199483, cp: -0.162422071, effort: 0.110299403, reached: 0.998576475, rides: 2.890371758,
    };
    expect(effortLine(inputs)).toBeCloseTo(0.00487872767, 7);
  });
});

describe("a ride's efforts", () => {
  it("reads best watts and heart rate, and leaves out what it can't", () => {
    const r = ride(1, 200, 150, 30);
    expect(r.best.slice(0, 6)).toEqual([200, 200, 200, 200, 200, 200]);
    expect(r.best[6]).toBeNull();
    expect(r.heartRate[5]).toBe(150);
    expect(r.kilojoules).toBe(360);
    expect(effortRide(TODAY, { step: 5, watts: Array(200).fill(200), heartRate: Array(200).fill(150) })).toBeNull();
    expect(effortRide(TODAY, { step: 5, watts: Array(400).fill(200), heartRate: Array(400).fill(null) })).toBeNull();
  });
});

describe("FTP from efforts", () => {
  it("finds the hard 20 minutes and corrects it by the rides since", () => {
    const rides = season();
    expect(hardTwenties(rides).map((h) => h.date)).toEqual([addDays(TODAY, -100)]);
    const e = estimateFromEfforts(rides, TODAY);
    if (e.wait !== null) throw new Error(e.wait);
    expect(e.reference.watts).toBeCloseTo(266);
    expect(e.low).toBeLessThan(e.watts);
    expect(e.high).toBeGreaterThan(e.watts);
    const stronger = estimateFromEfforts(season(215), TODAY);
    expect(stronger.wait === null && stronger.watts).toBeGreaterThan(e.watts);
  });

  it("waits without a hard 20 minutes, enough rides, or efforts near its heart rate", () => {
    expect(estimateFromEfforts([], TODAY).wait).toBe("noHardEffort");
    // The only hard effort is too recent to start from.
    expect(estimateFromEfforts(byDate([...season().filter((r) => r.best[5] !== 280), ride(20, 280, 180)]), TODAY).wait).toBe("noHardEffort");
    expect(estimateFromEfforts(season().filter((r) => r.date < addDays(TODAY, -24)), TODAY).wait).toBe("fewRides");
    const easy = season().map((r) => (r.best[5] === 280 ? r : { ...r, heartRate: r.heartRate.map((h) => h && 120) }));
    expect(estimateFromEfforts(easy, TODAY).wait).toBe("easyRides");
  });
});
