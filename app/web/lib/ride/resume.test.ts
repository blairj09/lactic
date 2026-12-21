import { describe, expect, it } from "vitest";
import { RESUME_WITHIN_MS, freshMarker, readResume, type RideResume } from "./resume";

const kept: RideResume = {
  source: "library",
  todayPick: "plan",
  baseWorkout: { name: "Sweet spot 3×12", segments: [{ kind: "steady", duration: 720, target: 0.9 }] } as RideResume["baseWorkout"],
  customId: null,
  starterId: null,
  edited: false,
  ftp: 270,
  intensity: 102,
  offset: 30,
  pausedByHand: false,
  finished: false,
  ergOn: true,
  ergWatts: 180,
  grade: 1.5,
  trainer: "lactic",
  ergChanges: [{ at: 0, watts: 180 }],
  intensityChanges: [{ at: 0, percent: 100 }, { at: 600, percent: 102 }],
  trace: [[1, 200, 140, 90]],
  virtual: { distance: 1234, speed: 9.5 },
  adaptOn: true,
  factors: [[2, 0.95]],
  adaptLog: [],
  repsRead: [0],
  pausedIn: [],
  plannedDay: "2026-12-21",
  route: {
    tab: true,
    withWorkout: false,
    id: "made-up:rolling",
    pick: { whole: true, climbs: [], last: null, own: null },
    finish: "loop",
    feel: 1,
    ride: { distance: 900, speed: 8, position: 880, direction: 1, done: false },
    leg: { index: 0, since: 0, flatUntil: 5 },
    places: [{ lat: 40, lng: -111, t: 0 }, {}],
  },
  overlay: true,
};

describe("readResume", () => {
  it("reads back what the ride screen wrote", () => {
    expect(readResume(JSON.parse(JSON.stringify(kept)))).toEqual(kept);
  });

  it("refuses a damaged one, so the ride is offered as unfinished instead", () => {
    expect(readResume(null)).toBeNull();
    expect(readResume({ ...kept, baseWorkout: null })).toBeNull();
    expect(readResume({ ...kept, offset: "30" })).toBeNull();
  });

  it("drops a damaged route and fills what's missing", () => {
    const r = readResume({ ...kept, route: { id: "x" }, trace: [[1, 2]], ergOn: undefined, plannedDay: 3 });
    expect(r?.route).toBeUndefined();
    expect(r?.trace).toEqual([]);
    expect(r?.ergOn).toBe(true);
    expect(r?.plannedDay).toBeUndefined();
  });
});

describe("freshMarker", () => {
  const now = Date.parse("2026-12-21T20:00:00Z");
  it("picks up a ride kept moments ago", () => {
    expect(freshMarker({ startedAt: "2026-12-21T19:30:00.000Z", at: now - 20_000 }, now)).toEqual({ startedAt: "2026-12-21T19:30:00.000Z", at: now - 20_000 });
  });
  it("lets an old one go to Unfinished ride", () => {
    expect(freshMarker({ startedAt: "2026-12-21T19:30:00.000Z", at: now - RESUME_WITHIN_MS - 1 }, now)).toBeNull();
    expect(freshMarker({ startedAt: 5, at: now }, now)).toBeNull();
    expect(freshMarker(null, now)).toBeNull();
  });
});
