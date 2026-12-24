import { describe, expect, it } from "vitest";
import { LIFT_ROUTINES, readRoutine, routineById, routineFromLift, routineLine, routineMuscles, unknownRoutineLifts } from "./lift-routines";

describe("starter lift routines", () => {
  it("only use lifts the catalog knows, logged the way the catalog logs them", () => {
    expect(unknownRoutineLifts()).toEqual([]);
    expect(new Set(LIFT_ROUTINES.map((r) => r.id)).size).toBe(LIFT_ROUTINES.length);
  });

  it("names muscles and reads as one line", () => {
    const a = routineById("full-a")!;
    expect(routineMuscles(a)).toContain("Quads");
    expect(routineLine(a)).toMatch(/^Back squat 3×5, bench press 3×6/);
    expect(routineLine(routineById("core-quick")!)).toContain("Plank 2×45 s");
  });

  it("reads a stored routine back and drops what isn't one", () => {
    const a = routineById("full-a")!;
    expect(readRoutine(JSON.parse(JSON.stringify(a)))).toEqual(a);
    expect(readRoutine({ name: "x", lifts: [{ name: "Squat", sets: 0, reps: 5 }] })).toBeNull();
    expect(readRoutine(null)).toBeNull();
    expect(readRoutine({ name: "x", lifts: [{ name: "Plank", sets: 2, seconds: 30 }] })?.lifts[0]).toEqual({ name: "Plank", sets: 2, seconds: 30 });
  });
});

describe("repeating a lift", () => {
  it("groups sets by exercise and keeps holds", () => {
    const r = routineFromLift(
      [
        { exercise: "Back squat", reps: 5 },
        { exercise: "Back squat", reps: 5 },
        { exercise: "Plank", reps: 0, seconds: 60 },
      ],
      "Again",
    )!;
    expect(r.lifts).toEqual([{ name: "Back squat", sets: 2, reps: 5 }, { name: "Plank", sets: 1, seconds: 60 }]);
    expect(routineFromLift([], "x")).toBeNull();
  });
});
