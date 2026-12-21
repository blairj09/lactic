// Heights along a route as it's drawn, so the builder's profile and climbing fill in as you go. One
// height every 100 m from Open-Meteo's terrain model (free, no account; the same lookup a course
// file without heights gets), remembered by spot, so an edit only asks about the road that changed.

import type { LatLng } from "./engine/course/draw";
import { metersBetween } from "./engine/course/draw";
import { elevationUrl } from "./engine/course/weather";

const SPACING_M = 100;
const PER_REQUEST = 100;
const known = new Map<string, number>();
const key = (p: LatLng) => `${p[0].toFixed(4)},${p[1].toFixed(4)}`;

/** Which points of the line get a height of their own: every 100 m and the ends. */
export function sampleIndexes(line: LatLng[], spacing = SPACING_M): number[] {
  const out: number[] = [];
  let run = 0;
  let next = 0;
  line.forEach((p, i) => {
    if (i) run += metersBetween(line[i - 1], p);
    if (run >= next || i === line.length - 1) {
      out.push(i);
      while (next <= run) next += spacing;
    }
  });
  return out;
}

/** Heights between sampled points, straight across by distance. */
export function fillBetween(line: LatLng[], at: Map<number, number>): number[] {
  const idx = [...at.keys()].sort((a, b) => a - b);
  if (!idx.length) return [];
  const d = [0];
  for (let i = 1; i < line.length; i++) d.push(d[i - 1] + metersBetween(line[i - 1], line[i]));
  let s = 0;
  return line.map((_, i) => {
    while (s < idx.length - 1 && idx[s + 1] <= i) s++;
    const a = idx[s];
    const b = idx[Math.min(s + 1, idx.length - 1)];
    if (i <= a || a === b) return at.get(a)!;
    const f = (d[i] - d[a]) / (d[b] - d[a] || 1);
    return at.get(a)! + (at.get(b)! - at.get(a)!) * f;
  });
}

/** A height for every point of the line. Throws when the terrain lookup can't be reached. */
export async function heightsAlong(line: LatLng[], signal?: AbortSignal): Promise<number[]> {
  if (line.length < 2) return line.map(() => 0);
  const idx = sampleIndexes(line);
  const missing = [...new Set(idx.map((i) => key(line[i])).filter((k) => !known.has(k)))];
  for (let i = 0; i < missing.length; i += PER_REQUEST) {
    const chunk = missing.slice(i, i + PER_REQUEST);
    const points = chunk.map((k) => {
      const [lat, lng] = k.split(",").map(Number);
      return { lat, lng };
    });
    const response = await fetch(elevationUrl(points), { signal });
    if (!response.ok) throw new Error(`The terrain lookup answered ${response.status}`);
    const json = (await response.json()) as { elevation?: number[] };
    if (!Array.isArray(json.elevation) || json.elevation.length !== chunk.length) throw new Error("The terrain lookup came back incomplete");
    chunk.forEach((k, j) => known.set(k, json.elevation![j]));
  }
  return fillBetween(line, new Map(idx.map((i) => [i, known.get(key(line[i]))!])));
}
