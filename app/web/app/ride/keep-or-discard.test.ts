import { describe, expect, it } from "vitest";
import { DISCARD_SETTLE_MS, tapCounts } from "./keep-or-discard";

describe("tapCounts", () => {
  it("ignores a tap before Discard has settled on screen", () => {
    expect(tapCounts(null, 5_000)).toBe(false);
    expect(tapCounts(1_000, 1_000 + DISCARD_SETTLE_MS - 1)).toBe(false);
  });

  it("counts a tap once it has", () => {
    expect(tapCounts(1_000, 1_000 + DISCARD_SETTLE_MS)).toBe(true);
  });
});
