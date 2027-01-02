import { describe, expect, it } from "vitest";
import { effortRide, type EffortRide } from "./ftp-efforts";
import { checkDue, nextCheck, readFtp, type FtpReadingInput } from "./ftp-rides";
import { addDays } from "./pmc";

const today = "2026-12-27";
const ago = (days: number) => addDays(today, -days);
const ride = (days: number, watts: number, bpm: number): EffortRide => ({
  ...effortRide(ago(days), { step: 5, watts: Array(720).fill(watts), heartRate: Array(720).fill(bpm) })!,
  topHeartRate: 185,
});
/** Easy rides every four days for 200 days, a hard 20 minutes at 280 W (266 W FTP) 100 days ago, and any others. */
const season = (easy = 180, ...more: EffortRide[]) =>
  [...Array.from({ length: 50 }, (_, i) => ride(1 + i * 4, easy, 158)), ride(100, 280, 180), ...more].sort((a, b) => a.date.localeCompare(b.date));
const read = (rest: Partial<FtpReadingInput>) => readFtp({ today, ftp: 260, history: [{ effectiveDate: ago(60), watts: 260 }], rides: season(), easing: false, ...rest });

describe("readFtp", () => {
  const estimate = read({}).watts!;

  it("offers a clear change either way, with a range and what it rests on", () => {
    const up = read({ ftp: Math.round(estimate / 1.08) });
    expect(up).toMatchObject({ status: "change", basis: "efforts", watts: estimate, rides: 11 });
    expect(up.effort).toMatchObject({ date: ago(100), best: 280 });
    expect(up.low!).toBeLessThan(estimate);
    expect(up.high!).toBeGreaterThan(estimate);
    expect(up.since).toBeGreaterThan(0);
    expect(read({ ftp: Math.round(estimate * 1.08) }).status).toBe("change");
  });

  it("calls anything within 5% no change", () => {
    expect(read({ ftp: Math.round(estimate * 1.04) }).status).toBe("same");
    expect(read({ ftp: Math.round(estimate / 1.04) }).status).toBe("same");
  });

  it("takes 20 minutes well over FTP as proof, even in a taper", () => {
    const rides = season(180, ride(5, 300, 180));
    expect(read({ rides, easing: true })).toMatchObject({ status: "change", basis: "ridden", watts: 285, low: null });
  });

  it("doesn't count 20 minutes from before FTP last changed as proof", () => {
    const rides = season(180, ride(20, 300, 180));
    expect(read({ rides, history: [{ effectiveDate: ago(10), watts: 260 }] }).basis).not.toBe("ridden");
  });

  it("never goes down on one weak hard effort alone", () => {
    // No older hard effort to start from: 20 minutes at 94% of what FTP needs says nothing.
    const rides = season(180, ride(5, 240, 180)).filter((r) => r.date !== ago(100));
    expect(read({ rides })).toMatchObject({ status: "wait", wait: "noHardEffort", watts: null });
    // Close to FTP, it shows FTP still fits.
    expect(read({ rides, ftp: 235 })).toMatchObject({ status: "same", basis: "ridden" });
  });

  it("waits right after a change and while easing off", () => {
    expect(read({ history: [{ effectiveDate: ago(3), watts: 260 }] }).wait).toBe("recentChange");
    expect(read({ easing: true }).wait).toBe("easing");
    expect(read({ rides: [] }).wait).toBe("noHardEffort");
  });
});

describe("when to check", () => {
  it("is due four weeks after a change or an answer", () => {
    const history = [{ effectiveDate: ago(28), watts: 250 }];
    expect(checkDue(history, null, today)).toBe(true);
    expect(checkDue(history, { date: ago(10) }, today)).toBe(false);
    expect(nextCheck(history, { date: ago(10) }, today)).toBe(addDays(today, 18));
    expect(checkDue([], null, today)).toBe(true);
  });
});
