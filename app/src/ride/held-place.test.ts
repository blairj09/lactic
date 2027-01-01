import { describe, expect, it } from "vitest";
import { HeldPlace } from "./held-place";

const place = (pathname: string, key: string) => ({ pathname, key });

describe("the Ride screen's address", () => {
  it("is up only on Ride before a ride", () => {
    const h = new HeldPlace();
    expect(h.at(place("/", "a"), false)).toBeNull();
    expect(h.at(place("/ride", "b"), false)?.key).toBe("b");
    expect(h.at(place("/ride", "c"), false)?.key).toBe("c");
    expect(h.at(place("/plan", "d"), false)).toBeNull();
  });

  it("stays where the ride began through other screens and links back to Ride", () => {
    const h = new HeldPlace();
    h.at(place("/ride", "a"), false);
    for (const [path, key] of [["/ride", "a"], ["/plan", "b"], ["/settings", "c"], ["/ride", "d"]]) expect(h.at(place(path, key), true)?.key).toBe("a");
  });

  it("keeps a saved ride up until the rider goes somewhere", () => {
    const h = new HeldPlace();
    h.at(place("/ride", "a"), false);
    h.at(place("/plan", "b"), true);
    h.at(place("/ride", "c"), true);
    expect(h.at(place("/ride", "c"), false)?.key).toBe("a");
    expect(h.at(place("/ride", "d"), false)?.key).toBe("d");
  });

  it("goes when a ride is over while on another screen", () => {
    const h = new HeldPlace();
    h.at(place("/ride", "a"), false);
    h.at(place("/plan", "b"), true);
    expect(h.at(place("/plan", "b"), false)).toBeNull();
  });
});
