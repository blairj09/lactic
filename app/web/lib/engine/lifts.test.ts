import { describe, expect, it } from "vitest";
import { bestSetIndexes, bests, e1rm, musclesOf, newBests, previousSets, readSet, setsByMuscle, volume } from "./lifts";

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
