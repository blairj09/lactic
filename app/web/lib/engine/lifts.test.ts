import { describe, expect, it } from "vitest";
import { EXERCISES, holdBestIndexes, holdText, measureOf, newHoldBests, readHold, bestSetIndexes, bests, e1rm, musclesOf, newBests, prWeights, previousSets, readSet, setsByMuscle, volume, watchLiftKit, type PastLift } from "./lifts";

const history = [
  { at: "2026-12-10T18:00:00Z", sets: [{ exercise: "Back squat", kg: 85, reps: 5 }, { exercise: "Romanian deadlift", kg: 70, reps: 8 }] },
  { at: "2026-12-17T18:00:00Z", sets: [{ exercise: "Back squat", kg: 90, reps: 5 }, { exercise: "back squat", kg: 90, reps: 5 }] },
];

describe("lifts", () => {
  it("estimates one-rep maxes, not for bodyweight or high reps", () => {
    expect(e1rm(100, 1)).toBe(100);
    expect(e1rm(92.5, 6)).toBe(111);
    expect(e1rm(0, 10)).toBeNull();
    expect(e1rm(40, 15)).toBeNull();
  });

  it("finds last time's sets from the newest session with the exercise", () => {
    expect(previousSets(history, "back squat")).toHaveLength(2);
    expect(previousSets(history, "Romanian deadlift")).toEqual([{ exercise: "Romanian deadlift", kg: 70, reps: 8 }]);
    expect(previousSets(history, "Plank")).toEqual([]);
  });

  it("marks a best only when it beats an earlier session", () => {
    const before = bests(history);
    expect(before.get("back squat")).toBe(105);
    const today = [
      { exercise: "Back squat", kg: 92.5, reps: 5 },
      { exercise: "Back squat", kg: 92.5, reps: 6 },
      { exercise: "Hip thrust", kg: 100, reps: 8 },
    ];
    expect(newBests(today, before)).toEqual([{ exercise: "Back squat", kg: 92.5, reps: 6, e1rm: 111 }]);
    expect([...bestSetIndexes(today, before)]).toEqual([1]);
  });

  it("adds up volume and sets per muscle", () => {
    const sets = [
      { exercise: "Back squat", kg: 90, reps: 5 },
      { exercise: "Romanian deadlift", kg: 70, reps: 8 },
      { exercise: "Plank", kg: 0, reps: 1 },
      { exercise: "Mystery lift", kg: 10, reps: 10 },
    ];
    expect(volume(sets)).toBe(450 + 560 + 100);
    expect(setsByMuscle(sets)).toEqual([
      { muscle: "Glutes", sets: 2 },
      { muscle: "Quads", sets: 1 },
      { muscle: "Hamstrings", sets: 1 },
      { muscle: "Core", sets: 1 },
    ]);
    expect(musclesOf("mystery lift")).toEqual([]);
  });

  it("reads typed sets", () => {
    expect(readSet({ exercise: " Back squat ", kg: "92.5", reps: 5 })).toEqual({ exercise: "Back squat", kg: 92.5, reps: 5 });
    expect(readSet({ exercise: "Back squat", kg: 50, reps: 0 })).toBeNull();
    expect(readSet({ exercise: "", kg: 50, reps: 5 })).toBeNull();
  });
});

describe("prWeights", () => {
  it("is the lightest weight that beats the best, for each rep count", () => {
    const pr = prWeights(110);
    expect(pr).toHaveLength(12);
    pr.forEach((kg, i) => {
      expect(e1rm(kg!, i + 1)!).toBeGreaterThan(110);
      expect(e1rm(kg! - 0.25, i + 1) ?? 0).toBeLessThanOrEqual(110);
    });
    expect(pr[0]).toBe(110.25);
  });

  it("has nothing to beat without a best", () => {
    expect(prWeights(null).every((v) => v === null)).toBe(true);
  });
});

describe("watchLiftKit", () => {
  const history: PastLift[] = [
    { at: "2026-12-01T17:00:00Z", sets: [{ exercise: "Deadlift", kg: 120, reps: 5 }] },
    { at: "2026-12-15T17:00:00Z", sets: [{ exercise: "Back squat", kg: 90, reps: 5 }, { exercise: "Back squat", kg: 92.5, reps: 5 }, { exercise: "Romanian deadlift", kg: 70, reps: 8 }] },
  ];

  it("starts from the last session and lists the rider's exercises first", () => {
    const kit = watchLiftKit(history, null, "2026-12-22");
    expect(kit.start).toEqual(["Back squat", "Romanian deadlift"]);
    expect(kit.exercises.slice(0, 3).map((e) => e.name)).toEqual(["Back squat", "Romanian deadlift", "Deadlift"]);
    const squat = kit.exercises[0];
    expect(squat.last).toEqual([{ kg: 90, reps: 5 }, { kg: 92.5, reps: 5 }]);
    expect(squat.best).toBe(e1rm(92.5, 5));
    expect(kit.exercises.filter((e) => e.name.toLowerCase() === "back squat")).toHaveLength(1);
    expect(kit.exercises.find((e) => e.name === "Plank")?.best).toBeNull();
    expect(squat.muscles).toEqual(musclesOf("Back squat"));
  });
});

describe("EXERCISES", () => {
  it("has about 100 lifts with unique names, each working a muscle", () => {
    expect(EXERCISES.length).toBeGreaterThanOrEqual(100);
    expect(new Set(EXERCISES.map((e) => e.name.toLowerCase())).size).toBe(EXERCISES.length);
    for (const e of EXERCISES) expect(e.muscles.length).toBeGreaterThan(0);
  });

  it("covers arms and grip", () => {
    const working = (m: string) => EXERCISES.filter((e) => e.muscles[0] === m).length;
    expect(working("Biceps")).toBeGreaterThanOrEqual(10);
    expect(working("Triceps")).toBeGreaterThanOrEqual(8);
    expect(musclesOf("Hammer curl")).toEqual(["Biceps", "Forearms"]);
  });

  it("lets the Watch have the whole list", () => {
    expect(watchLiftKit([], null, "2026-12-22").exercises).toHaveLength(EXERCISES.length);
  });
});

describe("watchLiftKit units", () => {
  it("tells the Watch which unit to show, kg by default", () => {
    expect(watchLiftKit([], null, "2026-12-22").units).toBe("kg");
    expect(watchLiftKit([], null, "2026-12-22", "lb").units).toBe("lb");
  });
});

describe("timed and distance sets", () => {
  it("knows how Lactic's lifts are logged and remembers the rider's own choice", () => {
    expect(measureOf("Plank")).toBe("time");
    expect(measureOf("farmer's carry")).toBe("distance");
    expect(measureOf("Back squat")).toBe("reps");
    expect(measureOf("Ring support hold")).toBe("reps");
    const mine: PastLift[] = [{ at: "2026-12-20T18:00:00Z", sets: [{ exercise: "Ring support hold", kg: 0, reps: 0, seconds: 30 }] }];
    expect(measureOf("Ring support hold", mine)).toBe("time");
  });

  it("reads holds and carries, with reps 0", () => {
    expect(readSet({ exercise: "Plank", kg: 0, seconds: 75 })).toEqual({ exercise: "Plank", kg: 0, reps: 0, seconds: 75 });
    expect(readSet({ exercise: "Farmer's carry", kg: 32, metres: "40" })).toEqual({ exercise: "Farmer's carry", kg: 32, reps: 0, metres: 40 });
    expect(readSet({ exercise: "Plank", kg: 0, seconds: 0 })).toBeNull();
    expect(readSet({ exercise: "Plank", kg: 0, seconds: -1 })).toBeNull();
    expect(readSet({ exercise: "Farmer's carry", kg: 32, metres: -1 })).toBeNull();
    expect(readHold("1:15")).toBe(75);
    expect(readHold("90")).toBe(90);
    expect(readHold("1:75")).toBeNull();
    expect(holdText(75)).toBe("1:15");
  });

  it("leaves holds and carries out of volume and one-rep maxes but counts their muscles", () => {
    const sets = [
      { exercise: "Plank", kg: 10, reps: 0, seconds: 60 },
      { exercise: "Farmer's carry", kg: 32, reps: 0, metres: 40 },
    ];
    expect(volume(sets)).toBe(0);
    expect(bests([{ at: "2026-12-01T00:00:00Z", sets }]).size).toBe(0);
    expect(setsByMuscle(sets).find((m) => m.muscle === "Core")?.sets).toBe(2);
  });

  it("marks a hold best only when it's longer than before at that weight or more", () => {
    const history: PastLift[] = [{ at: "2026-12-10T18:00:00Z", sets: [{ exercise: "Plank", kg: 0, reps: 0, seconds: 60 }, { exercise: "Plank", kg: 10, reps: 0, seconds: 45 }] }];
    const today = [
      { exercise: "Plank", kg: 0, reps: 0, seconds: 50 },
      { exercise: "Plank", kg: 0, reps: 0, seconds: 75 },
    ];
    expect(newHoldBests(today, history)).toEqual([today[1]]);
    expect(holdBestIndexes(today, history)).toEqual(new Set([1]));
    expect(newHoldBests([{ exercise: "Plank", kg: 0, reps: 0, seconds: 55 }], history)).toEqual([]);
    expect(newHoldBests([{ exercise: "Side plank", kg: 0, reps: 0, seconds: 55 }], history)).toEqual([]);
  });

  it("tells the Watch each exercise's measure and last holds", () => {
    const history: PastLift[] = [{ at: "2026-12-10T18:00:00Z", sets: [{ exercise: "Plank", kg: 0, reps: 0, seconds: 60 }] }];
    const plank = watchLiftKit(history, null, "2026-12-22").exercises[0];
    expect(plank).toMatchObject({ name: "Plank", measure: "time", last: [{ kg: 0, reps: 0, seconds: 60 }] });
  });
});
