import { describe, expect, it } from "vitest";
import { healthSessions, matchLogged, mergedDetails, sessionEffort, sessionStress } from "./sessions";

const workout = (extra: Record<string, unknown>) => ({ id: "A", type: "strength", start: "2026-12-21T17:00:00Z", duration: 2700, step: 5, ...extra });

describe("healthSessions", () => {
  it("reads lifts, core and yoga with their effort", () => {
    const [lift, yoga, core] = healthSessions({
      workouts: [
        workout({ effort: 8, effortEstimated: false, heartRate: [100, null, 120] }),
        workout({ id: "B", type: "yoga", effort: 4, effortEstimated: true, fitnessPlus: "abc" }),
        workout({ id: "C", type: "core" }),
      ],
    });
    expect(lift).toMatchObject({ sport: "strength", name: "Strength", details: { effort: 8, effortFrom: "rated" } });
    expect(lift.summary.averageHeartRate).toBe(110);
    expect(lift.stream?.heartRate).toEqual([100, 0, 120]);
    expect(yoga).toMatchObject({ sport: "yoga", name: "Fitness+ Yoga", details: { effort: 4, effortFrom: "watch", fitnessPlus: true } });
    expect(core.details).toEqual({});
    expect(core.stream).toBeNull();
  });

  it("leaves out runs, rides, short and unreadable workouts", () => {
    expect(
      healthSessions({
        workouts: [workout({ type: "running" }), workout({ type: "cycling" }), workout({ duration: 60 }), workout({ id: "" }), workout({ start: "never" }), null],
      }),
    ).toEqual([]);
    expect(healthSessions({})).toEqual([]);
  });

  it("reads hikes, swims and other workouts with their distance", () => {
    const [hike, swim, other] = healthSessions({
      workouts: [workout({ type: "hiking", distance: 8200.4 }), workout({ id: "S", type: "swimming", distance: 1500 }), workout({ id: "O", type: "other" })],
    });
    expect(hike).toMatchObject({ sport: "hike", name: "Hike", distanceMeters: 8200 });
    expect(swim).toMatchObject({ sport: "swim", name: "Swim", distanceMeters: 1500 });
    expect(other).toMatchObject({ sport: "workout", name: "Workout", distanceMeters: null });
    // Without a rating, a run's usual effort.
    expect(sessionEffort("hike", null)).toEqual({ effort: 5, from: "usual" });
  });

  it("maps mind and body to its own sport", () => {
    expect(healthSessions({ workouts: [workout({ type: "mindAndBody" })] })[0]).toMatchObject({ sport: "mindandbody", name: "Mind and body" });
  });
});

describe("session effort", () => {
  it("uses the session's effort, else the kind's usual one", () => {
    expect(sessionEffort("strength", { effort: 9, effortFrom: "rated" })).toEqual({ effort: 9, from: "rated" });
    expect(sessionEffort("strength", {})).toEqual({ effort: 7, from: "usual" });
    expect(sessionEffort("pilates", null)).toEqual({ effort: 3, from: "usual" });
    // An hour at effort 7: 49.
    expect(sessionStress("strength", 3600, null)).toBe(49);
  });
});

describe("matchLogged", () => {
  const tz = "America/Denver";
  const logged = [
    { id: "L1", sport: "strength", startedAt: new Date("2026-12-21T19:00:00Z"), effort: 6 },
    { id: "L2", sport: "yoga", startedAt: new Date("2026-12-20T19:00:00Z"), effort: null },
  ];

  it("ties a recorded session to one logged the same day and kind", () => {
    const m = matchLogged(
      [
        { id: "A", sport: "strength", startedAt: "2026-12-21T17:00:00Z" },
        { id: "B", sport: "strength", startedAt: "2026-12-21T23:00:00Z" },
        { id: "C", sport: "pilates", startedAt: "2026-12-21T01:00:00Z" },
      ],
      logged,
      tz,
    );
    expect(m.get("A")?.id).toBe("L1");
    expect(m.has("B")).toBe(false);
    // 01:00Z on the 21st is the evening of the 20th in Denver; pilates counts as yoga.
    expect(m.get("C")?.id).toBe("L2");
  });

  it("keeps a Watch rating over the logged effort, else the logged one", () => {
    expect(mergedDetails({ effort: 9, effortFrom: "rated" }, logged[0])).toEqual({ effort: 9, effortFrom: "rated" });
    expect(mergedDetails({ effort: 5, effortFrom: "watch" }, logged[0])).toEqual({ effort: 6, effortFrom: "logged" });
    expect(mergedDetails({}, logged[1])).toEqual({});
  });
});
