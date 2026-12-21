// A route the rider draws on the map: points clicked in order (Start, then each point, then Finish)
// and the road between each pair, its "leg". A leg follows roads (its path comes from a bike router)
// or runs straight. Every edit returns a new drawing, and a leg whose ends moved loses its path until
// the router answers again. The ride reads the drawing as a track like any course file. No browser
// or Node APIs, so it runs and tests anywhere.

import type { Track } from "../race/track";

/** [lat, lng] */
export type LatLng = [number, number];
export type LegMode = "road" | "straight";

export interface DrawLeg {
  mode: LegMode;
  /** The road from one point to the next, ends included; null while the router hasn't answered. */
  path: LatLng[] | null;
}

export interface Drawing {
  points: LatLng[];
  /** One fewer than the points: legs[i] runs from points[i] to points[i + 1]. */
  legs: DrawLeg[];
}

export const EMPTY_DRAWING: Drawing = { points: [], legs: [] };

/** Longest gap between a drawn route's points, so heights can be looked up along a long straight road. */
export const MAX_GAP_M = 50;

const R = 6371008.8;
const rad = (d: number) => (d * Math.PI) / 180;

export function metersBetween(a: LatLng, b: LatLng): number {
  const dLat = rad(b[0] - a[0]);
  const dLng = rad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export const samePoint = (a: LatLng, b: LatLng) => Math.abs(a[0] - b[0]) < 1e-7 && Math.abs(a[1] - b[1]) < 1e-7;

/** A path with extra points so none are more than `gap` meters apart. */
export function densify(path: LatLng[], gap = MAX_GAP_M): LatLng[] {
  if (path.length < 2) return path.slice();
  const out: LatLng[] = [path[0]];
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1];
    const b = path[i];
    const n = Math.ceil(metersBetween(a, b) / gap);
    for (let k = 1; k < n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
    out.push(b);
  }
  return out;
}

const legFor = (mode: LegMode, a: LatLng, b: LatLng): DrawLeg => ({ mode, path: mode === "straight" ? [a, b] : null });

/** Adds a point at the end. The first point is the Start; each one after it is the new Finish. */
export function addPoint(d: Drawing, p: LatLng, mode: LegMode): Drawing {
  if (!d.points.length) return { points: [p], legs: [] };
  const last = d.points[d.points.length - 1];
  if (samePoint(last, p)) return d;
  return { points: [...d.points, p], legs: [...d.legs, legFor(mode, last, p)] };
}

/** Puts a point partway along leg `leg` (dragging the line), which becomes two legs of the same kind. */
export function insertPoint(d: Drawing, leg: number, p: LatLng): Drawing {
  if (leg < 0 || leg >= d.legs.length) return d;
  const mode = d.legs[leg].mode;
  const points = [...d.points.slice(0, leg + 1), p, ...d.points.slice(leg + 1)];
  const legs = [...d.legs.slice(0, leg), legFor(mode, d.points[leg], p), legFor(mode, p, d.points[leg + 1]), ...d.legs.slice(leg + 1)];
  return { points, legs };
}

/** Moves a point; the legs either side of it are found again. */
export function movePoint(d: Drawing, i: number, p: LatLng): Drawing {
  if (i < 0 || i >= d.points.length) return d;
  const points = d.points.map((q, k) => (k === i ? p : q));
  const legs = d.legs.map((l, k) => (k === i - 1 || k === i ? legFor(l.mode, points[k], points[k + 1]) : l));
  return { points, legs };
}

/** Takes a point off. Between two others, the legs either side become one, of the first leg's kind. */
export function removePoint(d: Drawing, i: number): Drawing {
  if (i < 0 || i >= d.points.length) return d;
  const points = d.points.filter((_, k) => k !== i);
  if (i === 0) return { points, legs: d.legs.slice(1) };
  if (i === d.points.length - 1) return { points, legs: d.legs.slice(0, -1) };
  const legs = [...d.legs.slice(0, i - 1), legFor(d.legs[i - 1].mode, points[i - 1], points[i]), ...d.legs.slice(i + 1)];
  return { points, legs };
}

/** Finishes where it started. */
export function backToStart(d: Drawing, mode: LegMode): Drawing {
  if (d.points.length < 2) return d;
  return addPoint(d, d.points[0], mode);
}

const flip = (l: DrawLeg): DrawLeg => ({ mode: l.mode, path: l.path ? [...l.path].reverse() : null });

/** Rides back the same way to the Start. */
export function outAndBack(d: Drawing): Drawing {
  if (d.points.length < 2) return d;
  const back = d.points.slice(0, -1).reverse();
  return { points: [...d.points, ...back], legs: [...d.legs, ...[...d.legs].reverse().map(flip)] };
}

/** The same route ridden the other way. */
export function reverseDrawing(d: Drawing): Drawing {
  return { points: [...d.points].reverse(), legs: [...d.legs].reverse().map(flip) };
}

/** Legs waiting on the router. */
export function pendingLegs(d: Drawing): number[] {
  return d.legs.flatMap((l, i) => (l.path === null ? [i] : []));
}

/**
 * Puts the router's road on a leg, if the leg still runs between the same two points (the rider may
 * have moved on since asking). The road starts and ends on the road nearest each point.
 */
export function setLegPath(d: Drawing, leg: number, from: LatLng, to: LatLng, path: LatLng[]): Drawing {
  const l = d.legs[leg];
  if (!l || l.path || !samePoint(d.points[leg], from) || !samePoint(d.points[leg + 1], to)) return d;
  const road = path.length >= 2 ? path : [from, to];
  const legs = d.legs.map((x, k) => (k === leg ? { mode: x.mode, path: road } : x));
  return { points: d.points, legs };
}

/** A leg's path, or a straight line while it waits on the router. */
export const legPath = (d: Drawing, i: number): LatLng[] => d.legs[i].path ?? [d.points[i], d.points[i + 1]];

/** The whole route as one line, joints not doubled, points no more than MAX_GAP_M apart. */
export function drawingLine(d: Drawing): LatLng[] {
  if (d.points.length < 2) return d.points.slice();
  const out: LatLng[] = [];
  d.legs.forEach((_, i) => {
    const path = densify(legPath(d, i));
    out.push(...(out.length && samePoint(out[out.length - 1], path[0]) ? path.slice(1) : path));
  });
  return out;
}

/** The drawing as a course track. Heights, when known, by point of drawingLine. */
export function drawingTrack(d: Drawing, name: string | null, heights?: (number | null)[]): Track {
  const line = drawingLine(d);
  return { name, points: line.map(([lat, lng], i) => ({ t: null, lat, lng, ele: heights?.[i] ?? null, hr: null, watts: null, cadence: null })) };
}

export function drawingMeters(d: Drawing): number {
  const line = drawingLine(d);
  let m = 0;
  for (let i = 1; i < line.length; i++) m += metersBetween(line[i - 1], line[i]);
  return m;
}

/** Which leg a spot is closest to, for dragging the line. */
export function nearestLeg(d: Drawing, p: LatLng): number {
  let best = -1;
  let bestD = Infinity;
  const cos = Math.cos(rad(p[0]));
  d.legs.forEach((_, i) => {
    const path = legPath(d, i);
    for (let k = 1; k < path.length; k++) {
      const [ay, ax] = [path[k - 1][0], path[k - 1][1] * cos];
      const [by, bx] = [path[k][0], path[k][1] * cos];
      const [py, px] = [p[0], p[1] * cos];
      const len = (bx - ax) ** 2 + (by - ay) ** 2;
      const t = len ? Math.max(0, Math.min(1, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / len)) : 0;
      const dist = (ax + t * (bx - ax) - px) ** 2 + (ay + t * (by - ay) - py) ** 2;
      if (dist < bestD) {
        bestD = dist;
        best = i;
      }
    }
  });
  return best;
}

// ─── The bike router ──────────────────────────────────────────────────────────────────────────

/**
 * FOSSGIS's public OSRM server with its bike profile (routing.openstreetmap.de): free, no key, built
 * on OpenStreetMap. Its rules: at most one request a second, a real user agent (the core sends
 * Lactic's), and credit to OpenStreetMap on the map.
 */
export const ROUTER_HOST = "routing.openstreetmap.de";

const fixed = (v: number) => Math.round(v * 1e6) / 1e6;

export function routerUrl(from: LatLng, to: LatLng): string {
  return `https://${ROUTER_HOST}/routed-bike/route/v1/driving/${fixed(from[1])},${fixed(from[0])};${fixed(to[1])},${fixed(to[0])}?overview=full&geometries=geojson`;
}

/** The road from the router's answer, as [lat, lng]. Throws with a rider-facing message when there isn't one. */
export function parseRouter(json: unknown): LatLng[] {
  const j = json as { code?: string; routes?: { geometry?: { coordinates?: unknown } }[] };
  if (j?.code === "NoRoute" || j?.code === "NoSegment") throw new Error("No road found between those points.");
  if (j?.code !== "Ok") throw new Error("The router couldn't find that road.");
  const coords = j.routes?.[0]?.geometry?.coordinates;
  if (!Array.isArray(coords) || coords.length < 2) throw new Error("No road found between those points.");
  return coords.map((c) => {
    if (!Array.isArray(c) || typeof c[0] !== "number" || typeof c[1] !== "number") throw new Error("The router's answer didn't read.");
    return [c[1], c[0]] as LatLng;
  });
}

// ─── Keeping and sharing ──────────────────────────────────────────────────────────────────────

/** How a drawing is kept with the route, so Edit opens it as it was. Coordinates to about 1 m. */
export interface StoredDrawing {
  points: LatLng[];
  legs: { mode: LegMode; path: LatLng[] }[];
}

const r5 = (p: LatLng): LatLng => [Math.round(p[0] * 1e5) / 1e5, Math.round(p[1] * 1e5) / 1e5];

export function storeDrawing(d: Drawing): StoredDrawing {
  return { points: d.points.map(r5), legs: d.legs.map((l, i) => ({ mode: l.mode, path: legPath(d, i).map(r5) })) };
}

const isLatLng = (v: unknown): v is LatLng => Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === "number" && Number.isFinite(n)) && Math.abs(v[0]) <= 90 && Math.abs(v[1]) <= 180;

/** A kept drawing, or null when it isn't one. */
export function readDrawing(v: unknown): Drawing | null {
  const s = v as StoredDrawing | null;
  if (!s || !Array.isArray(s.points) || !Array.isArray(s.legs) || !s.points.every(isLatLng)) return null;
  if (s.points.length && s.legs.length !== s.points.length - 1) return null;
  const legs: DrawLeg[] = [];
  for (const l of s.legs) {
    if ((l?.mode !== "road" && l?.mode !== "straight") || !Array.isArray(l.path) || l.path.length < 2 || !l.path.every(isLatLng)) return null;
    legs.push({ mode: l.mode, path: l.path });
  }
  return { points: s.points, legs };
}

const esc = (s: string) => s.replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[c]!);

/** A track as a GPX course file, for Ride with GPS, a head unit or anywhere else. */
export function trackToGpx(track: Track): string {
  const pts = track.points
    .map((p) => `      <trkpt lat="${p.lat.toFixed(6)}" lon="${p.lng.toFixed(6)}">${p.ele === null ? "" : `<ele>${p.ele.toFixed(1)}</ele>`}</trkpt>`)
    .join("\n");
  const name = esc(track.name ?? "Route");
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Lactic" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata><name>${name}</name></metadata>
  <trk>
    <name>${name}</name>
    <trkseg>
${pts}
    </trkseg>
  </trk>
</gpx>
`;
}
