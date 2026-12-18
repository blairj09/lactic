// The rider's own routes (web/lib/routes.ts) on the local database: kept, listed and removed.

import { beforeEach, describe, expect, it } from "vitest";
import { openSqlJs } from "./sqljs";
import { setSql } from "./sql";
import { migrate } from "./migrate";
import { createLocalClient } from "./supa";
import { addRoute, loadRoutes, readRouteFile, removeRoute, routeName } from "@/lib/routes";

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
});
