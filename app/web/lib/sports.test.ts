import { describe, expect, it } from "vitest";
import { ALL_SPORTS, parseSports, picked, trainsKind } from "./sports";

describe("sports", () => {
  it("counts a missing choice as everything", () => {
    expect(parseSports(null)).toEqual(ALL_SPORTS);
    expect(parseSports({ running: false })).toEqual({ cycling: true, running: false, strength: true });
  });
  it("never leaves the rider with nothing", () => {
    expect(parseSports({ cycling: false, running: false, strength: false })).toEqual(ALL_SPORTS);
  });
  it("lists the picked sports in order", () => {
    expect(picked({ cycling: false, running: true, strength: true })).toEqual(["running", "strength"]);
  });
  it("matches plan extras to sports", () => {
    const runner = { cycling: false, running: true, strength: false };
    expect(trainsKind(runner, "run")).toBe(true);
    expect(trainsKind(runner, "strength")).toBe(false);
    expect(trainsKind(runner, "yoga")).toBe(false);
  });
});
