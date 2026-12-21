import { describe, expect, it } from "vitest";
import { fillBetween, sampleIndexes } from "./draw-heights";
import { densify, type LatLng } from "./engine/course/draw";

describe("heights along a drawn route", () => {
  const line = densify([
    [40, -105],
    [40.009, -105],
  ] as LatLng[]);

  it("samples every 100 m and both ends", () => {
    const idx = sampleIndexes(line);
    expect(idx[0]).toBe(0);
    expect(idx[idx.length - 1]).toBe(line.length - 1);
    expect(idx.length).toBeGreaterThanOrEqual(10);
    expect(idx.length).toBeLessThanOrEqual(12);
  });

  it("fills between samples by distance", () => {
    const h = fillBetween(line, new Map([[0, 100], [line.length - 1, 200]]));
    expect(h).toHaveLength(line.length);
    expect(h[0]).toBe(100);
    expect(h[line.length - 1]).toBe(200);
    const mid = Math.floor(line.length / 2);
    expect(h[mid]).toBeGreaterThan(140);
    expect(h[mid]).toBeLessThan(160);
  });
});
