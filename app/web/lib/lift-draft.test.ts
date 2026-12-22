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
