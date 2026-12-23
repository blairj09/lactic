import { describe, expect, it } from "vitest";
import { plannedId } from "./sport-plan-data";

describe("planned session ids", () => {
  it("are the same for the same session on any device, and differ otherwise", async () => {
    const a = await plannedId({ date: "2026-12-24", kind: "run", run: "easy-40" });
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(await plannedId({ date: "2026-12-24", kind: "run", run: "easy-40" })).toBe(a);
    expect(await plannedId({ date: "2026-12-24", kind: "strength", run: null })).not.toBe(a);
  });
});
