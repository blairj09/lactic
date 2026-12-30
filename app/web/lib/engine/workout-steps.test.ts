import { describe, expect, it } from "vitest";
import { workoutDuration } from "./workout";
import { freeName, mainSet, readSteps, workoutFromSteps } from "./workout-steps";

const hockey = [
  { seconds: 600, from_percent: 45, to_percent: 75 },
  { repeat: 3, steps: [{ repeat: 4, steps: [{ seconds: 30, percent: 140 }, { seconds: 120, percent: 50 }] }, { seconds: 120, percent: 45 }] },
  { seconds: 240, from_percent: 50, to_percent: 40 },
];

describe("a workout written as steps", () => {
  it("lays repeats out as intervals", () => {
    const w = workoutFromSteps(" Hockey  game ", readSteps(hockey));
    expect(w.name).toBe("Hockey game");
    expect(w.segments).toHaveLength(1 + 3 * 9 + 1);
    expect(w.segments[1]).toEqual({ kind: "steady", duration: 30, target: 1.4 });
    expect(workoutDuration(w)).toBe(50 * 60);
  });

  it("names the main set, sets and unrolled blocks alike", () => {
    expect(mainSet(readSteps(hockey))).toBe("3 sets of 4 × 0:30 at 140%, 2:00 easy");
    const block = { repeat: 4, steps: [{ seconds: 30, percent: 140 }, { seconds: 120, percent: 50 }] };
    const rest = { seconds: 150, percent: 45 };
    const opener = { seconds: 20, percent: 110 };
    expect(mainSet(readSteps([opener, block, rest, block, rest, block]))).toBe("3 sets of 4 × 0:30 at 140%, 2:00 easy");
    expect(mainSet(readSteps([{ seconds: 1200, percent: 90 }, rest, { seconds: 1200, percent: 90 }]))).toBe("2 × 20:00 at 90%");
    expect(mainSet(readSteps([{ seconds: 3600, percent: 65 }]))).toBeNull();
  });

  it("says which step is wrong", () => {
    expect(() => readSteps([])).toThrow(/at least one/);
    expect(() => readSteps([{ seconds: 60, percent: 0.9 }])).toThrow(/steps\[0\].*90 for 90%/);
    expect(() => readSteps([{ repeat: 2, steps: [{ seconds: 60, percent: 900 }] }])).toThrow(/steps\[0\]\.steps\[0\]/);
    expect(() => readSteps([{ seconds: 1, percent: 90 }])).toThrow(/seconds/);
    expect(() => readSteps([{ seconds: 60 }])).toThrow(/percent/);
    expect(() => readSteps([{ repeat: 2, steps: [{ repeat: 2, steps: [{ repeat: 2, steps: [] }] }] }])).toThrow(/nest/);
    expect(() => workoutFromSteps("x", readSteps([{ repeat: 50, steps: [{ repeat: 50, steps: [{ seconds: 5, percent: 90 }] }] }]))).toThrow(/intervals/);
    expect(() => workoutFromSteps("x", readSteps([{ seconds: 60, percent: 90 }]))).toThrow(/at least 5 minutes/);
    expect(() => workoutFromSteps(" ", readSteps(hockey))).toThrow(/name/);
  });

  it("finds a free name", () => {
    expect(freeName("Hockey game", [])).toBe("Hockey game");
    expect(freeName("Hockey game", ["hockey game", "Hockey game 2"])).toBe("Hockey game 3");
  });
});
