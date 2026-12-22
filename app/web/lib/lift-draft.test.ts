import { describe, expect, it } from "vitest";
import { readDraft } from "./lift-draft";

describe("readDraft", () => {
  it("reads the Watch's draft as the phone keeps it", () => {
    const d = readDraft({
      id: "abc",
      startedAt: "2026-12-22T17:30:00.000Z",
      name: "Strength",
      extraId: null,
      exercises: [{ name: "Back squat", sets: [{ kg: "92.5", reps: "5", done: true }] }],
      rest: 120,
      restEnds: null,
      updatedAt: 5,
    });
    expect(d?.id).toBe("abc");
    expect(d?.exercises[0].sets[0]).toEqual({ kg: "92.5", reps: "5", done: true });
  });

  it("gives an older draft an id and leaves out what isn't one", () => {
    expect(readDraft({ startedAt: "2026-12-22T17:30:00.000Z", exercises: [] })?.id).toBeTruthy();
    expect(readDraft({ exercises: [] })).toBeNull();
    expect(readDraft(null)).toBeNull();
  });
});

describe("readDraft timed sets", () => {
  it("keeps how each exercise is logged and its seconds or metres", () => {
    const d = readDraft({
      startedAt: "2026-12-22T18:00:00Z",
      exercises: [
        { name: "Plank", measure: "time", sets: [{ kg: "0", reps: "", seconds: 60, done: true }] },
        { name: "Farmer's carry", measure: "distance", sets: [{ kg: "32", reps: "", metres: "40", done: false }] },
        { name: "Odd", measure: "laps", sets: [] },
      ],
    });
    expect(d?.exercises[0]).toEqual({ name: "Plank", measure: "time", sets: [{ kg: "0", reps: "", seconds: "60", done: true }] });
    expect(d?.exercises[1].sets[0].metres).toBe("40");
    expect(d?.exercises[2].measure).toBeUndefined();
  });
});
