// Asks the bike router (engine/course/draw ROUTER_HOST) for the road between two points. One request
// at a time and at most one a second, as its rules ask; answers are remembered, so undo and redo
// don't ask again.

import { parseRouter, routerUrl, type LatLng } from "./engine/course/draw";

const GAP_MS = 1100;
const TIMEOUT_MS = 15_000;
const known = new Map<string, LatLng[]>();
let queue: Promise<unknown> = Promise.resolve();
let lastAt = 0;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function roadBetween(from: LatLng, to: LatLng): Promise<LatLng[]> {
  const url = routerUrl(from, to);
  const hit = known.get(url);
  if (hit) return Promise.resolve(hit);
  const run = queue.then(async () => {
    const again = known.get(url);
    if (again) return again;
    const gap = lastAt + GAP_MS - Date.now();
    if (gap > 0) await wait(gap);
    lastAt = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const response = await fetch(url, { signal: controller.signal, headers: { accept: "application/json" } });
      // 400 is how OSRM says there's no road; the body says why.
      if (!response.ok && response.status !== 400) throw new Error(`The bike router answered ${response.status}.`);
      const path = parseRouter(await response.json());
      known.set(url, path);
      return path;
    } catch (e) {
      if (e instanceof Error && e.name === "AbortError") throw new Error("The bike router didn't answer.");
      throw e;
    } finally {
      clearTimeout(timer);
    }
  });
  queue = run.catch(() => undefined);
  return run;
}
