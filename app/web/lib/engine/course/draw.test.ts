import { describe, expect, it } from "vitest";
import {
  EMPTY_DRAWING,
  addPoint,
  backToStart,
  densify,
  drawingLine,
  drawingMeters,
  drawingTrack,
  insertPoint,
  metersBetween,
  movePoint,
  nearestLeg,
  outAndBack,
  parseRouter,
  pendingLegs,
  readDrawing,
  removePoint,
  reverseDrawing,
  routerUrl,
  setLegPath,
  storeDrawing,
  trackToGpx,
  type Drawing,
  type LatLng,
} from "./draw";

const A: LatLng = [40, -105];
const B: LatLng = [40, -104.99];
const C: LatLng = [40.01, -104.99];
const D: LatLng = [40.01, -105];

const straight = (...pts: LatLng[]) => pts.reduce<Drawing>((d, p) => addPoint(d, p, "straight"), EMPTY_DRAWING);

describe("drawing a route", () => {
  it("first point is the start, each next one adds a leg", () => {
    let d = addPoint(EMPTY_DRAWING, A, "road");
    expect(d.points).toEqual([A]);
    expect(d.legs).toEqual([]);
    d = addPoint(d, B, "road");
    expect(d.legs).toEqual([{ mode: "road", path: null }]);
    d = addPoint(d, C, "straight");
    expect(d.legs[1]).toEqual({ mode: "straight", path: [B, C] });
    expect(pendingLegs(d)).toEqual([0]);
  });

  it("ignores a second click on the finish", () => {
    const d = straight(A, B);
    expect(addPoint(d, B, "road")).toBe(d);
  });

  it("inserting splits a leg in two of the same kind", () => {
    const d = insertPoint(straight(A, C), 0, B);
    expect(d.points).toEqual([A, B, C]);
    expect(d.legs.map((l) => l.path)).toEqual([
      [A, B],
      [B, C],
    ]);
  });

  it("moving a point resets only the legs touching it", () => {
    let d = addPoint(addPoint(addPoint(addPoint(EMPTY_DRAWING, A, "road"), B, "road"), C, "road"), D, "road");
    d = setLegPath(d, 0, A, B, [A, B]);
    d = setLegPath(d, 2, C, D, [C, D]);
    expect(pendingLegs(d)).toEqual([1]);
    d = setLegPath(d, 1, B, C, [B, C]);
    const moved = movePoint(d, 1, [40.001, -104.99]);
    expect(pendingLegs(moved)).toEqual([0, 1]);
    expect(moved.legs[2].path).toEqual([C, D]);
  });

  it("removing a middle point joins its legs", () => {
    const d = removePoint(straight(A, B, C), 1);
    expect(d.points).toEqual([A, C]);
    expect(d.legs).toEqual([{ mode: "straight", path: [A, C] }]);
    expect(removePoint(straight(A, B, C), 0).legs).toHaveLength(1);
    expect(removePoint(straight(A, B, C), 2).points).toEqual([A, B]);
    expect(removePoint(straight(A), 0)).toEqual(EMPTY_DRAWING);
  });

  it("back to start, out and back, and reverse", () => {
    const d = straight(A, B, C);
    expect(backToStart(d, "straight").points).toEqual([A, B, C, A]);
    const oab = outAndBack(d);
    expect(oab.points).toEqual([A, B, C, B, A]);
    expect(oab.legs[3].path).toEqual([B, A]);
    const r = reverseDrawing(d);
    expect(r.points).toEqual([C, B, A]);
    expect(r.legs[0].path).toEqual([C, B]);
    expect(drawingMeters(r)).toBeCloseTo(drawingMeters(d), 3);
  });

  it("drops a router answer for a leg that has since moved", () => {
    const d = addPoint(addPoint(EMPTY_DRAWING, A, "road"), B, "road");
    const moved = movePoint(d, 1, C);
    expect(setLegPath(moved, 0, A, B, [A, D, B])).toBe(moved);
    expect(setLegPath(moved, 0, A, C, [A, D, C]).legs[0].path).toEqual([A, D, C]);
  });

  it("the line has no doubled joints and no gaps over 50 m", () => {
    const d = straight(A, B, C);
    const line = drawingLine(d);
    for (let i = 1; i < line.length; i++) {
      const gap = metersBetween(line[i - 1], line[i]);
      expect(gap).toBeGreaterThan(0);
      expect(gap).toBeLessThanOrEqual(50.001);
    }
    expect(drawingMeters(d)).toBeCloseTo(metersBetween(A, B) + metersBetween(B, C), 0);
    expect(densify([A, A])).toEqual([A, A]);
  });

  it("makes a course track with heights when known", () => {
    const d = straight(A, B);
    const line = drawingLine(d);
    const t = drawingTrack(d, "Loop", line.map((_, i) => 1500 + i));
    expect(t.name).toBe("Loop");
    expect(t.points[0]).toMatchObject({ lat: 40, lng: -105, ele: 1500, t: null });
    expect(drawingTrack(d, null).points[0].ele).toBeNull();
  });

  it("finds the leg nearest a spot", () => {
    const d = straight(A, B, C, D);
    expect(nearestLeg(d, [40.0001, -104.995])).toBe(0);
    expect(nearestLeg(d, [40.005, -104.9901])).toBe(1);
    expect(nearestLeg(d, [40.0099, -104.995])).toBe(2);
  });
});

describe("the bike router", () => {
  it("asks for lng,lat pairs", () => {
    expect(routerUrl(A, B)).toBe("https://routing.openstreetmap.de/routed-bike/route/v1/driving/-105,40;-104.99,40?overview=full&geometries=geojson");
  });

  it("reads the road as lat,lng", () => {
    expect(
      parseRouter({
        code: "Ok",
        routes: [
          {
            geometry: {
              coordinates: [
                [-105, 40],
                [-104.995, 40.001],
              ],
            },
          },
        ],
      }),
    ).toEqual([
      [40, -105],
      [40.001, -104.995],
    ]);
  });

  it("says when there's no road", () => {
    expect(() => parseRouter({ code: "NoRoute" })).toThrow("No road found");
    expect(() => parseRouter({ code: "TooBig" })).toThrow();
    expect(() => parseRouter({ code: "Ok", routes: [] })).toThrow();
    expect(() => parseRouter(null)).toThrow();
  });
});

describe("keeping a drawing", () => {
  it("round-trips with paths", () => {
    const d = straight(A, B, C);
    expect(readDrawing(JSON.parse(JSON.stringify(storeDrawing(d))))).toEqual(d);
  });

  it("refuses anything else", () => {
    expect(readDrawing(null)).toBeNull();
    expect(readDrawing({ points: [A, B], legs: [] })).toBeNull();
    expect(readDrawing({ points: [[100, 0], B], legs: [{ mode: "road", path: [A, B] }] })).toBeNull();
    expect(readDrawing({ points: [A, B], legs: [{ mode: "fly", path: [A, B] }] })).toBeNull();
  });

  it("writes GPX", () => {
    const gpx = trackToGpx(drawingTrack(straight(A, B), "Hills & <more>", [1, 2]));
    expect(gpx).toContain("<name>Hills &amp; &lt;more&gt;</name>");
    expect(gpx).toContain('<trkpt lat="40.000000" lon="-105.000000"><ele>1.0</ele></trkpt>');
  });
});
