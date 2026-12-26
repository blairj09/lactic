import { describe, expect, it } from "vitest";
import { addDays } from "./pmc";
import { allOutSign, checkDue, heartRateSign, nextCheck, readFtp, readingSince, steadyBlocks, workoutSign, type FtpReadingInput, type HardSession, type RideChannels } from "./ftp-rides";

const FTP = 250;
const today = "2026-03-01";
const changed = "2026-01-15";
const history = [{ effectiveDate: changed, watts: FTP, method: "manual" }];

/** A ride at 5 s steps: easy, then `minutes` at `share` of FTP, easy again; heart rate follows real fitness `trueFtp`. */
function ride(share: number, trueFtp = FTP, offset = 0, minutes = 20): RideChannels {
  const watts: number[] = [];
  const heartRate: number[] = [];
  const add = (mins: number, w: number) => {
    for (let i = 0; i < mins * 12; i++) {
      watts.push(w + (i % 2 ? 3 : -3));
      heartRate.push(Math.round(85 + (w / trueFtp) * 85 + offset));
    }
  };
  add(10, 0.45 * FTP);
  add(minutes, share * FTP);
  add(5, 0.45 * FTP);
  return { step: 5, watts, heartRate };
}

/** Rides around the FTP change at FTP, then in the last four weeks with fitness at `trueFtp`. */
function rides(trueFtp: number): FtpReadingInput["rides"] {
  const shares = [0.65, 0.8, 0.9, 0.7, 0.85, 0.75, 0.88, 0.68];
  const wobble = [1, -1, 2, -2, 1, -1, 0, 0];
  return [
    ...shares.map((s, i) => ({ date: addDays(changed, -20 + i * 3), ride: ride(s, FTP, wobble[i]) })),
    ...shares.map((s, i) => ({ date: addDays(today, -25 + i * 3), ride: ride(s, trueFtp, -wobble[i]) })),
  ];
}
const sessions = (rpe: number, score = 95, n = 6): HardSession[] => Array.from({ length: n }, (_, i) => ({ date: addDays(today, -2 - i * 3), score, difficulty: "right", rpe }));
const input = (over: Partial<FtpReadingInput>): FtpReadingInput => ({ today, ftp: FTP, history, thresholdHr: 170, rides: rides(FTP), sessions: [], floor: 200, easing: false, ...over });

describe("steadyBlocks", () => {
  it("reads power and settled heart rate from a steady block, and skips easy riding under half of FTP", () => {
    const blocks = steadyBlocks(today, ride(0.8), FTP);
    expect(blocks).toHaveLength(1);
    expect(blocks[0].power).toBeCloseTo(200, -1);
    expect(blocks[0].heartRate).toBeCloseTo(153, 0);
  });
  it("skips intervals, short blocks and heart rate that's still climbing", () => {
    const onOff = ride(0.8);
    onOff.watts = onOff.watts!.map((_, i) => (Math.floor(i / 12) % 2 ? 300 : 120));
    expect(steadyBlocks(today, onOff, FTP)).toEqual([]);
    expect(steadyBlocks(today, ride(0.8, FTP, 0, 6), FTP)).toEqual([]);
    const climbing = ride(0.8);
    climbing.heartRate = climbing.heartRate!.map((_, i) => 100 + i * 0.4);
    expect(steadyBlocks(today, climbing, FTP)).toEqual([]);
  });
  it("needs both channels", () => {
    expect(steadyBlocks(today, { ...ride(0.8), heartRate: null }, FTP)).toEqual([]);
  });
});

describe("heartRateSign", () => {
  const at = (n: number, bpm: number) => Array.from({ length: n }, (_, i) => ({ date: addDays(changed, i), power: 200, heartRate: bpm }));
  it("reads a lower heart rate at the same power as more FTP", () => {
    const s = heartRateSign(at(6, 155), at(6, 151), FTP)!;
    expect(s.change).toBeCloseTo(-4);
    expect(s.watts).toBeGreaterThan(FTP + 8);
  });
  it("needs three days on each side, and counts a day once", () => {
    expect(heartRateSign(at(2, 155), at(6, 151), FTP)).toBeNull();
    expect(heartRateSign([...at(2, 155), ...at(2, 155)], at(6, 151), FTP)).toBeNull();
  });
  it("is less sure with fewer days", () => {
    expect(heartRateSign(at(3, 155), at(3, 151), FTP)!.error).toBeGreaterThan(heartRateSign(at(9, 155), at(9, 151), FTP)!.error);
  });
});

describe("workoutSign", () => {
  it("goes up when hard sessions feel easy and down when they aren't finished, a few percent at most", () => {
    expect(workoutSign(sessions(5), FTP)!.watts).toBeCloseTo(255);
    expect(workoutSign(sessions(1), FTP)!.watts).toBeCloseTo(260);
    expect(workoutSign(sessions(7, 40), FTP)!.watts).toBeCloseTo(240);
  });
  it("ignores finished sessions with no rating, since ERG finishes them at any FTP that's too low or right", () => {
    expect(workoutSign(sessions(5).map((s) => ({ ...s, rpe: null, difficulty: null })), FTP)).toBeNull();
  });
});

describe("allOutSign", () => {
  it("counts 20 minutes at threshold heart rate, not a steady ride under it", () => {
    const hard = { date: today, ride: ride(1, FTP, 0, 22) };
    expect(allOutSign([hard], 168)!.watts).toBeCloseTo(237.5, 0);
    expect(allOutSign([hard], 175)).toBeNull();
    expect(allOutSign([hard], null)).toBeNull();
  });
});

describe("readFtp", () => {
  it("finds a fitter rider from heart rate and workouts", () => {
    const r = readFtp(input({ rides: rides(265), sessions: sessions(5) }));
    expect(r.status).toBe("change");
    expect(r.watts!).toBeGreaterThan(254);
    expect(r.watts!).toBeLessThan(270);
    expect(r.low!).toBeLessThan(r.watts!);
    expect(r.high!).toBeGreaterThan(r.watts!);
  });
  it("leaves FTP alone when nothing moved", () => {
    expect(readFtp(input({ sessions: sessions(7) })).status).toBe("same");
  });
  it("goes down only when two signs say so", () => {
    const both = readFtp(input({ rides: rides(236), sessions: sessions(9, 60) }));
    expect(both.status).toBe("change");
    expect(both.watts!).toBeLessThan(FTP);
    // One lower sign isn't "still right" either.
    expect(readFtp(input({ rides: rides(236) })).wait).toBe("oneSign");
  });
  it("doesn't take a tired 20 minutes at threshold heart rate for an all-out effort", () => {
    const tired = { date: addDays(today, -4), ride: ride(0.8, 0.75 * FTP, 0, 30) };
    expect(allOutSign([tired], 170)).not.toBeNull();
    const r = readFtp(input({ rides: [...rides(FTP), tired], sessions: sessions(7) }));
    expect(r.signs.allOut).toBeNull();
    expect(r.status).toBe("same");
  });
  it("waits when the signs disagree", () => {
    expect(readFtp(input({ rides: rides(275), sessions: sessions(9, 40) })).wait).toBe("disagree");
  });
  it("waits with few rides, while easing off and right after a change", () => {
    expect(readFtp(input({ rides: rides(265).slice(-3) })).wait).toBe("fewRides");
    expect(readFtp(input({ easing: true })).wait).toBe("easing");
    expect(readFtp(input({ history: [{ effectiveDate: addDays(today, -3), watts: FTP }] })).wait).toBe("recentChange");
  });
  it("never goes under what best efforts prove, and takes them on their own", () => {
    const r = readFtp(input({ rides: rides(265).slice(-3), floor: 262 }));
    expect(r).toMatchObject({ status: "change", watts: 262 });
    expect(readFtp(input({ rides: rides(236), sessions: sessions(9, 60), floor: 249 })).status).toBe("same");
  });
  it("says how much each sign counts, adding up to one", () => {
    const { weights } = readFtp(input({ rides: rides(265), sessions: sessions(6, 95) }));
    expect(weights!.heartRate + weights!.workouts + weights!.allOut + weights!.floor).toBeCloseTo(1);
    expect(weights!.floor).toBe(0);
    expect(readFtp(input({ rides: rides(265).slice(-3), floor: 262 })).weights).toEqual({ heartRate: 0, workouts: 0, allOut: 0, floor: 1 });
  });
  it("doesn't use the same rides as before and now", () => {
    const recent = [{ effectiveDate: addDays(today, -10), watts: FTP }];
    expect(readFtp(input({ history: recent })).from).toBe(addDays(today, -3));
  });
});

describe("when to check", () => {
  it("is due four weeks after a change or an answer", () => {
    expect(checkDue(history, null, today)).toBe(true);
    expect(checkDue(history, { date: addDays(today, -5) }, today)).toBe(false);
    expect(checkDue([{ effectiveDate: addDays(today, -27), watts: 250 }], null, today)).toBe(false);
    expect(nextCheck(history, { date: addDays(today, -5) }, today)).toBe(addDays(today, 23));
  });
  it("reads back to the weeks around the last change", () => {
    expect(readingSince(history, today)).toBe(addDays(changed, -21));
    expect(readingSince([], today)).toBe(addDays(today, -28));
  });
});
