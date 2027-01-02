import { describe, expect, it } from "vitest";
import type { Location } from "react-router";
import { isSheetPath, pageShown, pageUnder, sheetDepth, sheetState } from "./sheet-place";

const at = (pathname: string, state: unknown = null, key = pathname): Location => ({ pathname, search: "", hash: "", state, key }) as Location;

describe("sheets", () => {
  it("opens rides and Health numbers over the page, and nothing else", () => {
    for (const p of ["/rides/a1", "/health/sleep?days=90", "/progress/vo2max"]) expect(isSheetPath(p)).toBe(true);
    for (const p of ["/rides", "/rides/a1/race", "/health", "/progress?tab=rides", "/plan/events/a"]) expect(isSheetPath(p)).toBe(false);
  });
  it("keeps the page underneath, through a sheet opened from a sheet", () => {
    const today = at("/");
    const first = at("/health/exertion", sheetState(today, "/health/exertion"));
    expect(pageUnder(first)?.pathname).toBe("/");
    const second = at("/rides/a1", sheetState(first, "/rides/a1"));
    expect(pageUnder(second)?.pathname).toBe("/");
    expect(sheetDepth(second)).toBe(2);
  });
  it("counts a replaced sheet once", () => {
    const first = at("/health/sleep", sheetState(at("/health"), "/health/sleep"));
    expect(sheetState(first, "/health/sleep?days=90", true)).toMatchObject({ depth: 1 });
  });
  it("keeps the very same page while a sheet opens and closes, and only then", () => {
    const page = at("/progress", null, "default");
    const sheet = at("/rides/a1", sheetState(page, "/rides/a1"));
    expect(pageShown({ location: page, page }, sheet)).toBe(page);
    const closed = { ...page, search: "?from=2026-11-01" };
    expect(pageShown({ location: sheet, page }, closed)).toBe(page);
    const plan = at("/plan", null, "default");
    expect(pageShown({ location: page, page }, plan)).toBe(plan);
    expect(pageShown({ location: page, page }, closed)).toBe(closed);
  });
  it("leaves a page of its own alone", () => {
    expect(pageUnder(at("/rides/a1"))).toBeNull();
    expect(sheetState(at("/rides/a1"), "/rides/a1/race")).toBeUndefined();
    expect(sheetState(at("/rides/a1"), "/rides/b2", true)).toBeUndefined();
    // A page reached from a sheet closes it.
    expect(pageUnder(at("/plan", { over: at("/"), depth: 1 }))).toBeNull();
  });
});
