import { describe, expect, it } from "vitest";
import { DEFAULT_PER_WEEK, DEFAULT_SPORTS, parsePerWeek, parseSports, trainsKind } from "./sports";

describe("sports", () => {
  it("keeps riders with no saved choice on cycling only", () => {
    expect(parseSports(null)).toEqual(DEFAULT_SPORTS);
    expect(parseSports(undefined)).toEqual(DEFAULT_SPORTS);
  });
  it("always rides, and keeps running hidden even when it was saved on", () => {
    expect(parseSports({ cycling: false, running: true, strength: false })).toEqual({ ...DEFAULT_SPORTS, cycling: true, running: false });
  });
  it("has core and flexibility follow the old strength switch until they're saved", () => {
    expect(parseSports({ cycling: true, running: false, strength: true })).toMatchObject({ strength: true, core: true, flexibility: true });
    expect(parseSports({ cycling: true, running: false, strength: false })).toMatchObject({ strength: false, core: false, flexibility: false });
    expect(parseSports({ strength: false, core: true, flexibility: false })).toMatchObject({ strength: false, core: true, flexibility: false });
  });
  it("reads sessions a week, only from the choices", () => {
    expect(parsePerWeek(null)).toEqual(DEFAULT_PER_WEEK);
    expect(parsePerWeek({ perWeek: { strength: 3, core: 9, flexibility: 4 } })).toEqual({ strength: 3, core: DEFAULT_PER_WEEK.core, flexibility: 4 });
  });
  it("matches plan extras to what's on", () => {
    const s = { ...DEFAULT_SPORTS, strength: false, core: true, flexibility: true };
    expect(trainsKind(s, "run")).toBe(false);
    expect(trainsKind(s, "hyrox")).toBe(false);
    expect(trainsKind(s, "strength")).toBe(false);
    expect(trainsKind(s, "core")).toBe(true);
    expect(trainsKind(s, "yoga")).toBe(true);
  });
});
