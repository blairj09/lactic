// The rider's own routes (web/lib/routes.ts) on the local database: kept, listed and removed.

import { beforeEach, describe, expect, it } from "vitest";
import { openSqlJs } from "./sqljs";
import { setSql } from "./sql";
import { migrate } from "./migrate";
import { createLocalClient } from "./supa";
import { addRoute, loadDrawnRoute, loadRoutes, readRouteFile, removeRoute, routeName, saveDrawnRoute } from "@/lib/routes";
import { EMPTY_DRAWING, addPoint, drawingLine, drawingTrack, type LatLng } from "@/lib/engine/course/draw";

// The web code types its client as supabase-js; the local one speaks the part it uses.
type Client = Parameters<typeof loadRoutes>[0];
let supabase: Client;

beforeEach(async () => {
  const db = await openSqlJs({ persist: false });
  await migrate(db);
  setSql(db);
  supabase = createLocalClient() as unknown as Client;
});

/** A 2 km climb going north with heights, as a GPX file. */
function gpx(name: string | null): Uint8Array {
  const points = Array.from({ length: 41 }, (_, i) => `<trkpt lat="${(40.75 + i * 0.00045).toFixed(6)}" lon="-111.80"><ele>${1500 + i * 3}</ele></trkpt>`).join("");
  return new TextEncoder().encode(`<?xml version="1.0"?><gpx version="1.1" creator="test"><trk>${name ? `<name>${name}</name>` : ""}<trkseg>${points}</trkseg></trk></gpx>`);
}

describe("routes", () => {
  it("names a route from the file, else from its file name", () => {
    expect(routeName("Emigration_Canyon.gpx", null)).toBe("Emigration Canyon");
    expect(routeName("/tmp/x/ride.FIT", "  Big Cottonwood ")).toBe("Big Cottonwood");
    expect(routeName(".gpx", null)).toBe("Route");
  });

  it("keeps a GPX as a route and lists it with its profile", async () => {
    const route = readRouteFile("Emigration_Canyon.gpx", gpx("Emigration Canyon"));
    const id = await addRoute(supabase, "Emigration_Canyon.gpx", route);
    const routes = await loadRoutes(supabase);
    expect(routes).toHaveLength(1);
    expect(routes[0]).toMatchObject({ id, name: "Emigration Canyon" });
    expect(routes[0].profile.hasElevation).toBe(true);
    expect(routes[0].profile.meters).toBeGreaterThan(1900);
    expect(routes[0].profile.meters).toBeLessThan(2100);
    await removeRoute(supabase, id);
    expect(await loadRoutes(supabase)).toEqual([]);
  });

  it("turns down a file that isn't a course", () => {
    expect(() => readRouteFile("notes.gpx", new TextEncoder().encode("hello"))).toThrow(/GPX, TCX or FIT/);
  });

  it("keeps a drawn route, opens it for editing and saves changes", async () => {
    const pts: LatLng[] = [
      [40.75, -111.8],
      [40.76, -111.8],
      [40.76, -111.79],
    ];
    const drawing = pts.reduce((d, p) => addPoint(d, p, "straight"), EMPTY_DRAWING);
    const heights = drawingLine(drawing).map((_, i) => 1500 + i);
    const id = await saveDrawnRoute(supabase, { name: "Loop", drawing, track: drawingTrack(drawing, "Loop", heights) });
    const [route] = await loadRoutes(supabase);
    expect(route).toMatchObject({ id, name: "Loop", drawn: true });
    expect(route.profile.hasElevation).toBe(true);
    expect(route.profile.meters).toBeGreaterThan(1900);
    const opened = await loadDrawnRoute(supabase, id);
    expect(opened?.drawing.points).toEqual(pts);
    const longer = addPoint(drawing, [40.77, -111.79], "straight");
    await saveDrawnRoute(supabase, { id, name: "Longer loop", drawing: longer, track: drawingTrack(longer, "Longer loop", drawingLine(longer).map(() => 1500)) });
    const after = await loadRoutes(supabase);
    expect(after).toHaveLength(1);
    expect(after[0].name).toBe("Longer loop");
    expect((await loadDrawnRoute(supabase, id))?.drawing.points).toHaveLength(4);
  });

  it("a course file isn't a drawn route", async () => {
    const id = await addRoute(supabase, "x.gpx", readRouteFile("x.gpx", gpx("X")));
    expect((await loadRoutes(supabase))[0].drawn).toBe(false);
    expect(await loadDrawnRoute(supabase, id)).toBeNull();
  });
});
