"use client";

// Draw a route to ride: click the map for the Start, then each point to the Finish. Each leg follows
// roads (the bike router) or runs straight. Drag a point to move it, drag the line to add a point,
// and the profile and climbing fill in as you go. Saved, it's one of the rider's routes on the
// Virtual route tab, on this computer and the phone. The numbers come from the engine.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import type { GeoJSONSource, Map as MapLibre, MapLayerMouseEvent, MapLayerTouchEvent, MapMouseEvent, MapTouchEvent, Marker, MarkerOptions } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import Nav from "@/components/nav";
import { Page, Segmented, button, input } from "@/components/ui";
import {
  EMPTY_DRAWING,
  addPoint,
  backToStart,
  drawingLine,
  drawingMeters,
  drawingTrack,
  insertPoint,
  legPath,
  movePoint,
  outAndBack,
  pendingLegs,
  removePoint,
  reverseDrawing,
  samePoint,
  setLegPath,
  storeDrawing,
  trackToGpx,
  type Drawing,
  type LatLng,
  type LegMode,
} from "@/lib/engine/course/draw";
import { courseProfile, type CourseProfile } from "@/lib/engine/course/profile";
import { roadBetween } from "@/lib/draw-router";
import { heightsAlong } from "@/lib/draw-heights";
import { distanceIn, distanceUnit, readUnits, type UnitSystem } from "@/lib/units";
import { climbing } from "../route-picker";
import { saveDrawing } from "../actions";
import { isPhone } from "~/platform/native";
import { safeName, saveBytes } from "~/data/export";

const STYLE = { light: "https://tiles.openfreemap.org/styles/positron", dark: "https://tiles.openfreemap.org/styles/dark" };
const MIN_METERS = 500;
const HOLD_MS = 550;

function dark() {
  const theme = document.documentElement.dataset.theme;
  return theme === "dark" || (theme !== "light" && window.matchMedia?.("(prefers-color-scheme: dark)").matches);
}

/** Grade bands for the profile, from the zone scale: easy, steady, steep, very steep. */
export function gradeColor(grade: number): string {
  if (grade >= 0.09) return "var(--zone-7)";
  if (grade >= 0.06) return "var(--zone-6)";
  if (grade >= 0.03) return "var(--zone-4)";
  return "var(--zone-2)";
}

const pointName = (d: Drawing, i: number) => (i === 0 ? "Start" : i === d.points.length - 1 ? (samePoint(d.points[i], d.points[0]) ? "Finish · back at start" : "Finish") : `Point ${i}`);

type Heights = { for: Drawing; h: number[] } | null;

export default function RouteBuilder({ near, editing = null, from }: { /** The route picked on the Ride page, to go back to. */ from?: string; near: LatLng | null; editing?: { id: string; name: string; drawing: Drawing } | null }) {
  const router = useRouter();
  const back = from ? `/ride?route=${encodeURIComponent(from)}` : "/ride";
  const phone = isPhone();
  const [units] = useState<UnitSystem>(() => readUnits());
  const [name, setName] = useState(editing?.name ?? "");
  const [drawing, setDrawing] = useState<Drawing>(editing?.drawing ?? EMPTY_DRAWING);
  const [past, setPast] = useState<Drawing[]>([]);
  const [mode, setMode] = useState<LegMode>("road");
  const [heights, setHeights] = useState<Heights>(null);
  const [heightTrouble, setHeightTrouble] = useState(false);
  const [roadTrouble, setRoadTrouble] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [mapTrouble, setMapTrouble] = useState(false);
  const [hover, setHover] = useState<number | null>(null);

  const latest = useRef(drawing);
  latest.current = drawing;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  /** Every change the rider makes goes through here, so Undo can take it back. */
  const change = (next: Drawing) => {
    const now = latest.current;
    if (next === now) return;
    setPast((p) => [...p.slice(-99), now]);
    latest.current = next;
    setDrawing(next);
    setProblem(null);
  };
  const undo = () => {
    const prev = past[past.length - 1];
    if (!prev) return;
    setPast((p) => p.slice(0, -1));
    latest.current = prev;
    setDrawing(prev);
  };

  // Roads for legs that need one, one request at a time. A leg the router can't do runs straight.
  const asking = useRef(new Set<string>());
  useEffect(() => {
    for (const i of pendingLegs(drawing)) {
      const from = drawing.points[i];
      const to = drawing.points[i + 1];
      const key = `${from}|${to}`;
      if (asking.current.has(key)) continue;
      asking.current.add(key);
      roadBetween(from, to)
        .then((path) => {
          setRoadTrouble(null);
          setDrawing((d) => {
            const leg = d.legs.findIndex((l, k) => !l.path && samePoint(d.points[k], from) && samePoint(d.points[k + 1], to));
            const next = leg < 0 ? d : setLegPath(d, leg, from, to, path);
            latest.current = next;
            return next;
          });
        })
        .catch((e: unknown) => {
          setRoadTrouble(`${e instanceof Error ? e.message : String(e)} That part is a straight line.`);
          setDrawing((d) => {
            const leg = d.legs.findIndex((l, k) => !l.path && samePoint(d.points[k], from) && samePoint(d.points[k + 1], to));
            if (leg < 0) return d;
            const next = { points: d.points, legs: d.legs.map((l, k) => (k === leg ? { mode: "straight" as const, path: [from, to] } : l)) };
            latest.current = next;
            return next;
          });
        })
        .finally(() => asking.current.delete(key));
    }
  }, [drawing]);

  const pending = pendingLegs(drawing).length > 0;
  const line = useMemo(() => drawingLine(drawing), [drawing]);
  const meters = useMemo(() => drawingMeters(drawing), [drawing]);

  // Heights once the roads are in, a moment after the last change.
  useEffect(() => {
    if (pending || line.length < 2 || meters < MIN_METERS) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      heightsAlong(line, controller.signal)
        .then((h) => {
          setHeights({ for: drawing, h });
          setHeightTrouble(false);
        })
        .catch(() => !controller.signal.aborted && setHeightTrouble(true));
    }, 700);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [drawing, line, meters, pending]);

  const current = heights?.for === drawing ? heights.h : null;
  const shown = current ?? heights?.h ?? null;
  const profile: CourseProfile | null = useMemo(() => {
    if (meters < MIN_METERS) return null;
    try {
      return courseProfile(drawingTrack(drawing, null, current ?? undefined));
    } catch {
      return null;
    }
  }, [drawing, current, meters]);
  const steepest = profile?.hasElevation ? Math.max(0, ...profile.grade) : null;

  const canSave = drawing.points.length >= 2 && meters >= MIN_METERS && !pending && !saving;
  const save = () => {
    if (!canSave) return;
    setSaving(true);
    void saveDrawing({ id: editing?.id, name: name.trim() || "My route", drawing: storeDrawing(drawing), heights: current })
      .then((r) => {
        if (!r.ok) return setProblem(r.message);
        router.push(`/ride?route=${r.id}`);
      })
      .catch((e: unknown) => setProblem(e instanceof Error ? e.message : String(e)))
      .finally(() => setSaving(false));
  };
  const exportGpx = () => {
    const title = name.trim() || "My route";
    const gpx = trackToGpx(drawingTrack(drawing, title, current ?? undefined));
    void saveBytes(`${safeName(title)}.gpx`, new TextEncoder().encode(gpx), { name: "GPX", extensions: ["gpx"] }).catch((e: unknown) => setProblem(e instanceof Error ? e.message : String(e)));
  };

  const hint =
    drawing.points.length === 0
      ? phone
        ? "Tap the map to set the Start."
        : "Click the map to set the Start."
      : drawing.points.length === 1
        ? phone
          ? "Tap again for the Finish."
          : "Click again for the Finish."
        : phone
          ? "Tap the map to add a point. Hold a point to remove it."
          : "Click to add a point. Drag the line to reshape it.";

  const stats = (
    <p className="num text-xl font-semibold">
      {distanceIn(meters, units).toFixed(1)} {distanceUnit(units)}
      {profile?.hasElevation && <> · {climbing(profile.gain, units)}</>}
    </p>
  );
  const status = pending ? "Finding the road…" : roadTrouble ?? (heightTrouble ? "Couldn't look up heights, so it's flat for now. Saving tries again." : null);
  const actions = (
    <div className="flex flex-wrap gap-2">
      <button type="button" className={button.small} onClick={undo} disabled={!past.length}>
        ↶ Undo
      </button>
      <button type="button" className={button.small} onClick={() => change(backToStart(drawing, mode))} disabled={drawing.points.length < 2 || samePoint(drawing.points[0], drawing.points[drawing.points.length - 1])}>
        Back to start
      </button>
      <button type="button" className={button.small} onClick={() => change(outAndBack(drawing))} disabled={drawing.points.length < 2}>
        Out and back
      </button>
      <button type="button" className={button.small} onClick={() => change(reverseDrawing(drawing))} disabled={drawing.points.length < 2}>
        Reverse
      </button>
    </div>
  );
  const modePick = (
    <Segmented<LegMode>
      label="Between points"
      options={[
        { value: "road", label: "Follow roads" },
        { value: "straight", label: phone ? "Straight" : "Straight lines" },
      ]}
      value={mode}
      onChange={setMode}
    />
  );
  const map = (
    <DrawMap
      drawing={drawing}
      near={near}
      hover={hover !== null && profile ? [profile.lat[hover], profile.lng[hover]] : null}
      onAdd={(p) => change(addPoint(latest.current, p, modeRef.current))}
      onMove={(i, p) => change(movePoint(latest.current, i, p))}
      onInsert={(leg, p) => change(insertPoint(latest.current, leg, p))}
      onRemove={(i) => change(removePoint(latest.current, i))}
      onFail={() => setMapTrouble(true)}
      phone={phone}
    />
  );
  const mapNote = mapTrouble && <p className="text-sm text-negative">The map couldn't load. Drawing a route needs the internet.</p>;

  if (phone) {
    return (
      <div className="fixed inset-0 z-40 flex flex-col bg-ground pt-[env(safe-area-inset-top)]">
        <div className="flex items-center gap-2 px-3 py-2">
          <Link href={back} className="text-sm text-accent">
            Cancel
          </Link>
          <input aria-label="Route name" placeholder="Name this route" value={name} onChange={(e) => setName(e.target.value)} className="min-w-0 flex-1 bg-transparent text-center text-[15px] font-semibold outline-none" />
          <button type="button" className="text-sm font-semibold text-accent disabled:opacity-40" onClick={save} disabled={!canSave}>
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
        <div className="relative min-h-0 flex-1">
          {map}
          <div className="absolute left-2 top-2">{modePick}</div>
        </div>
        <div className="space-y-2 rounded-t-2xl bg-surface px-4 pb-[calc(env(safe-area-inset-bottom)+1rem)] pt-3 shadow-[0_-4px_14px_rgba(0,0,0,0.12)]">
          {stats}
          {profile && <ProfileStrip profile={profile} units={units} compact />}
          {actions}
          <p className="text-xs text-muted">{problem ?? status ?? hint}</p>
          {mapNote}
        </div>
      </div>
    );
  }

  return (
    <>
      <Nav current="/ride" />
      <Page>
        <div className="overflow-hidden rounded-lg border border-line bg-surface">
          <div className="flex flex-wrap items-center gap-3 border-b border-rule px-5 py-3">
            <Link href={back} className="text-sm text-muted hover:text-ink">
              ‹ Ride
            </Link>
            <input aria-label="Route name" placeholder="Name this route" value={name} onChange={(e) => setName(e.target.value)} className={`${input} max-w-xs text-base font-semibold`} />
            <span className="flex-1" />
            {drawing.points.length >= 2 && (
              <button type="button" className={button.ghost} onClick={exportGpx} disabled={pending}>
                Export GPX
              </button>
            )}
            <Link href={back} className={button.secondary}>
              Cancel
            </Link>
            <button type="button" className={button.primary} onClick={save} disabled={!canSave}>
              {saving ? "Saving…" : editing ? "Save changes" : "Save route"}
            </button>
          </div>
          <div className="grid md:grid-cols-[18rem_minmax(0,1fr)]">
            <div className="space-y-5 border-rule p-5 md:border-r">
              <div className="space-y-2">
                <p className="text-sm text-muted">Between points</p>
                {modePick}
              </div>
              <div className="space-y-2">
                <p className="text-sm text-muted">Points</p>
                {drawing.points.length ? (
                  <ul className="max-h-64 divide-y divide-rule overflow-y-auto border-y border-rule">
                    {drawing.points.map((_, i) => (
                      <li key={i} className="group flex items-center gap-3 px-1 py-1.5 text-sm">
                        <PointDot drawing={drawing} i={i} />
                        <span className="flex-1">{pointName(drawing, i)}</span>
                        <button type="button" aria-label={`Remove ${pointName(drawing, i)}`} className="px-1 text-faint hover:text-ink" onClick={() => change(removePoint(drawing, i))}>
                          ×
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
                <p className="text-sm text-muted">{hint}</p>
              </div>
              {actions}
              <div>
                {stats}
                {steepest !== null && <p className="num text-sm text-muted">Steepest {(steepest * 100).toFixed(1)}%</p>}
                {meters > 0 && meters < MIN_METERS && <p className="text-sm text-muted">A route needs at least {units === "imperial" ? "0.3 mi" : "0.5 km"}.</p>}
              </div>
              {(problem || status) && <p className={`text-sm ${problem ? "text-negative" : "text-muted"}`}>{problem ?? status}</p>}
              <p className="text-xs text-muted">Follow roads asks the free FOSSGIS bike router, built on OpenStreetMap, for the road between your points. It sees only the points, with no account or name.</p>
            </div>
            <div className="space-y-2 p-2">
              <div className="h-[min(68vh,620px)] min-h-80">{map}</div>
              {mapNote}
            </div>
          </div>
          <div className="border-t border-rule px-5 py-3">
            {profile ? (
              <ProfileStrip profile={profile} units={units} onHover={setHover} />
            ) : (
              <p className="py-6 text-center text-sm text-muted">The profile shows once the route is {units === "imperial" ? "0.3 mi" : "half a kilometer"} long.</p>
            )}
            {profile && !current && shown === null && !heightTrouble && <p className="text-xs text-muted">Looking up heights…</p>}
          </div>
        </div>
      </Page>
    </>
  );
}

function PointDot({ drawing, i }: { drawing: Drawing; i: number }) {
  const last = i === drawing.points.length - 1 && i > 0;
  if (i === 0) return <span className="flex size-5 items-center justify-center rounded-full border-[3px] border-accent bg-surface text-[9px] font-bold text-accent">S</span>;
  if (last) return <span className="flex size-5 items-center justify-center rounded-full bg-primary text-[9px] font-bold text-on-primary">F</span>;
  return <span className="mx-[3px] size-3.5 rounded-full border-2 border-accent bg-surface" />;
}

/** The route's height along its length, each 100 m colored by how steep it is. */
function ProfileStrip({ profile, units, compact = false, onHover }: { profile: CourseProfile; units: UnitSystem; compact?: boolean; onHover?: (k: number | null) => void }) {
  const ele = profile.ele;
  const lo = Math.min(...ele);
  const hi = Math.max(...ele);
  const range = Math.max(hi - lo, 40);
  const W = 1000;
  const H = 100;
  const n = ele.length;
  const x = (k: number) => (k / Math.max(1, n - 1)) * W;
  const y = (e: number) => H - 4 - ((e - lo) / range) * (H - 12);
  const total = distanceIn(profile.meters, units);
  const tickStep = [1, 2, 5, 10, 20, 25, 50, 100, 200].find((t) => total / t <= 6) ?? 500;
  const ticks = Array.from({ length: Math.floor(total / tickStep) + 1 }, (_, i) => i * tickStep);
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<number | null>(null);
  const bands = ele.slice(0, -1).map((e, k) => (
    <path key={k} d={`M${x(k)},${y(e)} L${x(k + 1)},${y(ele[k + 1])} L${x(k + 1)},${H} L${x(k)},${H} Z`} fill={profile.hasElevation ? gradeColor(profile.grade[k]) : "var(--raised)"} stroke={profile.hasElevation ? gradeColor(profile.grade[k]) : "var(--raised)"} strokeWidth="0.6" />
  ));
  return (
    <div>
      <div
        ref={box}
        className={`relative ${compact ? "h-12" : "h-24"}`}
        onPointerMove={(e) => {
          if (!onHover || !box.current) return;
          const r = box.current.getBoundingClientRect();
          const k = Math.round(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * (n - 1));
          setAt(k);
          onHover(k);
        }}
        onPointerLeave={() => {
          setAt(null);
          onHover?.(null);
        }}
      >
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full" aria-label="Route profile">
          {bands}
          {at !== null && <line x1={x(at)} x2={x(at)} y1={0} y2={H} stroke="var(--ink)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />}
        </svg>
        {at !== null && profile.hasElevation && (
          <span className="num pointer-events-none absolute top-0 rounded bg-surface/90 px-1 text-[11px] text-ink" style={{ left: `${(at / Math.max(1, n - 1)) * 100}%` }}>
            {(profile.grade[Math.min(at, n - 2)] * 100).toFixed(1)}%
          </span>
        )}
      </div>
      {!compact && (
        <div className="num relative h-5 pt-1 text-[11px] text-faint">
          {ticks.map((t) => (
            <span key={t} className={`absolute ${t === 0 ? "" : "-translate-x-1/2"}`} style={{ left: `${(t / total) * 100}%` }}>
              {t}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

const feature = (coords: LatLng[], leg: number, pending: boolean) => ({
  type: "Feature" as const,
  properties: { leg, pending },
  geometry: { type: "LineString" as const, coordinates: coords.map(([lat, lng]) => [lng, lat]) },
});
const legsOf = (d: Drawing) => ({ type: "FeatureCollection" as const, features: d.legs.map((l, i) => feature(legPath(d, i), i, l.path === null)) });

/**
 * The map to draw on: OpenFreeMap tiles (free, no key) through MapLibre, north up. Clicks add points,
 * points drag, the line drags to add a point, and a held (or right-clicked) point comes off.
 */
function DrawMap({
  drawing,
  near,
  hover,
  onAdd,
  onMove,
  onInsert,
  onRemove,
  onFail,
  phone,
}: {
  drawing: Drawing;
  near: LatLng | null;
  hover: LatLng | null;
  onAdd: (p: LatLng) => void;
  onMove: (i: number, p: LatLng) => void;
  onInsert: (leg: number, p: LatLng) => void;
  onRemove: (i: number) => void;
  onFail: () => void;
  phone: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibre | null>(null);
  const lib = useRef<{ Marker: new (options?: MarkerOptions) => Marker } | null>(null);
  const markers = useRef<Marker[]>([]);
  const hoverMarker = useRef<Marker | null>(null);
  const dragging = useRef(false);
  const [ready, setReady] = useState(false);
  const [search, setSearch] = useState("");
  const [places, setPlaces] = useState<{ name: string; bbox: [number, number, number, number] }[] | null>(null);
  const calls = useRef({ onAdd, onMove, onInsert, onRemove, onFail });
  calls.current = { onAdd, onMove, onInsert, onRemove, onFail };
  const first = useRef(drawing);
  const latestDrawing = useRef(drawing);
  latestDrawing.current = drawing;

  useEffect(() => {
    let gone = false;
    let loaded = false;
    void import("maplibre-gl")
      .then((mod) => {
        if (gone || !box.current) return;
        const maplibre = mod.default;
        lib.current = maplibre;
        const d = first.current;
        const m = new maplibre.Map({
          container: box.current,
          style: dark() ? STYLE.dark : STYLE.light,
          center: near ? [near[1], near[0]] : d.points[0] ? [d.points[0][1], d.points[0][0]] : [-40, 30],
          zoom: near || d.points.length ? 12 : 1.5,
          dragRotate: false,
          pitchWithRotate: false,
          touchPitch: false,
          attributionControl: { compact: true, customAttribution: "Roads: FOSSGIS bike router" },
        });
        m.touchZoomRotate.disableRotation();
        m.getCanvas().style.cursor = "crosshair";
        map.current = m;
        const timer = window.setTimeout(() => !loaded && calls.current.onFail(), 8000);
        m.on("error", () => !loaded && calls.current.onFail());
        m.on("load", () => {
          loaded = true;
          window.clearTimeout(timer);
          const accent = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || "#2b55d6";
          m.addSource("legs", { type: "geojson", data: legsOf(latestDrawing.current) });
          m.addLayer({ id: "legs-casing", type: "line", source: "legs", paint: { "line-color": "#ffffff", "line-width": 8, "line-opacity": 0.9 }, layout: { "line-cap": "round", "line-join": "round" } });
          m.addLayer({ id: "legs", type: "line", source: "legs", filter: ["!", ["get", "pending"]], paint: { "line-color": accent, "line-width": 4.5 }, layout: { "line-cap": "round", "line-join": "round" } });
          m.addLayer({ id: "legs-pending", type: "line", source: "legs", filter: ["get", "pending"], paint: { "line-color": accent, "line-width": 3, "line-dasharray": [2, 2], "line-opacity": 0.7 } });
          m.addLayer({ id: "legs-hit", type: "line", source: "legs", paint: { "line-color": "#000000", "line-width": phone ? 26 : 16, "line-opacity": 0 } });
          if (d.points.length > 1) {
            const lngs = d.legs.flatMap((_, i) => legPath(d, i).map((p) => p[1]));
            const lats = d.legs.flatMap((_, i) => legPath(d, i).map((p) => p[0]));
            m.fitBounds([Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)], { padding: 50, duration: 0 });
          }

          // Clicking empty map adds a point; a click that ends a line drag doesn't.
          let lineDrag: { leg: number; start: { x: number; y: number }; ghost: Marker | null } | null = null;
          let swallowClick = false;
          m.on("click", (e: MapMouseEvent) => {
            if (swallowClick) {
              swallowClick = false;
              return;
            }
            const hit = m.queryRenderedFeatures(e.point, { layers: ["legs-hit"] });
            if (hit.length && !phone) return;
            calls.current.onAdd([e.lngLat.lat, e.lngLat.lng]);
          });
          const startLineDrag = (e: MapLayerMouseEvent | MapLayerTouchEvent) => {
            const f = e.features?.[0];
            if (!f || dragging.current) return;
            if ("originalEvent" in e && "touches" in e.originalEvent && e.originalEvent.touches.length > 1) return;
            e.preventDefault();
            lineDrag = { leg: Number(f.properties?.leg), start: { x: e.point.x, y: e.point.y }, ghost: null };
          };
          const moveLineDrag = (e: MapMouseEvent | MapTouchEvent) => {
            if (!lineDrag) return;
            if (!lineDrag.ghost) {
              if (Math.hypot(e.point.x - lineDrag.start.x, e.point.y - lineDrag.start.y) < 4) return;
              const el = document.createElement("div");
              el.className = "size-4 rounded-full border-2 border-dashed border-accent bg-surface";
              lineDrag.ghost = new maplibre.Marker({ element: el }).setLngLat(e.lngLat).addTo(m);
            }
            lineDrag.ghost.setLngLat(e.lngLat);
          };
          const endLineDrag = (e: MapMouseEvent | MapTouchEvent) => {
            if (!lineDrag) return;
            const { leg, ghost } = lineDrag;
            lineDrag = null;
            if (!ghost) return;
            ghost.remove();
            swallowClick = true;
            window.setTimeout(() => (swallowClick = false), 300);
            calls.current.onInsert(leg, [e.lngLat.lat, e.lngLat.lng]);
          };
          m.on("mousedown", "legs-hit", startLineDrag);
          m.on("touchstart", "legs-hit", startLineDrag);
          m.on("mousemove", moveLineDrag);
          m.on("touchmove", moveLineDrag);
          m.on("mouseup", endLineDrag);
          m.on("touchend", endLineDrag);
          m.on("mouseenter", "legs-hit", () => (m.getCanvas().style.cursor = "grab"));
          m.on("mouseleave", "legs-hit", () => (m.getCanvas().style.cursor = "crosshair"));
          setReady(true);
        });
      })
      .catch(() => calls.current.onFail());
    return () => {
      gone = true;
      map.current?.remove();
      map.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the map is made once
  }, []);

  // The line, and a marker per point (remade after each change, never mid-drag).
  useEffect(() => {
    const m = map.current;
    const mod = lib.current;
    if (!ready || !m || !mod) return;
    (m.getSource("legs") as GeoJSONSource | undefined)?.setData(legsOf(drawing));
    if (dragging.current) return;
    markers.current.forEach((mk) => mk.remove());
    const loop = drawing.points.length > 2 && samePoint(drawing.points[0], drawing.points[drawing.points.length - 1]);
    markers.current = drawing.points.map((p, i) => {
      const last = i === drawing.points.length - 1 && i > 0;
      const el = document.createElement("div");
      const big = phone ? "size-7" : "size-6";
      el.className =
        i === 0
          ? `${big} flex items-center justify-center rounded-full border-[3px] border-accent bg-surface text-[10px] font-bold text-accent shadow`
          : last
            ? `${phone ? "size-6" : "size-5"} flex items-center justify-center rounded-full bg-primary text-[10px] font-bold text-on-primary shadow`
            : `${phone ? "size-5" : "size-3.5"} rounded-full border-2 border-accent bg-surface shadow`;
      if (i === 0) el.textContent = "S";
      if (last) el.textContent = "F";
      el.setAttribute("aria-label", i === 0 ? "Start" : last ? "Finish" : `Point ${i}`);
      el.addEventListener("click", (e) => e.stopPropagation());
      el.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        e.stopPropagation();
        calls.current.onRemove(i);
      });
      // Hold to remove (a phone has no right click).
      let hold: number | null = null;
      let at = { x: 0, y: 0 };
      el.addEventListener("pointerdown", (e) => {
        at = { x: e.clientX, y: e.clientY };
        hold = window.setTimeout(() => {
          hold = null;
          if (!dragging.current) calls.current.onRemove(i);
        }, HOLD_MS);
      });
      el.addEventListener("pointermove", (e) => {
        if (hold !== null && Math.hypot(e.clientX - at.x, e.clientY - at.y) > 6) {
          window.clearTimeout(hold);
          hold = null;
        }
      });
      const cancel = () => {
        if (hold !== null) window.clearTimeout(hold);
        hold = null;
      };
      el.addEventListener("pointerup", cancel);
      el.addEventListener("pointercancel", cancel);
      const mk = new mod.Marker({ element: el, draggable: true }).setLngLat([p[1], p[0]]).addTo(m);
      // The Finish of a loop sits beside the Start, so both can be grabbed.
      if (loop && last) mk.setOffset([14, 14]);
      mk.on("dragstart", () => {
        cancel();
        dragging.current = true;
      });
      mk.on("dragend", () => {
        dragging.current = false;
        const ll = mk.getLngLat();
        calls.current.onMove(i, [ll.lat, ll.lng]);
      });
      return mk;
    });
  }, [ready, drawing, phone]);

  // Where the profile is pointed at.
  useEffect(() => {
    const m = map.current;
    const mod = lib.current;
    if (!ready || !m || !mod) return;
    if (!hover) {
      hoverMarker.current?.remove();
      hoverMarker.current = null;
      return;
    }
    if (!hoverMarker.current) {
      const el = document.createElement("div");
      el.className = "size-3.5 rounded-full border-2 border-white bg-primary shadow";
      hoverMarker.current = new mod.Marker({ element: el }).setLngLat([hover[1], hover[0]]).addTo(m);
    } else hoverMarker.current.setLngLat([hover[1], hover[0]]);
  }, [ready, hover]);

  /** Nominatim (OpenStreetMap's place search, free, no key) on Enter only, as its rules ask. */
  const find = async () => {
    const q = search.trim();
    if (!q) return;
    try {
      const response = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&q=${encodeURIComponent(q)}`, { headers: { accept: "application/json" } });
      const json = (await response.json()) as { display_name?: string; boundingbox?: string[] }[];
      const found = (Array.isArray(json) ? json : []).flatMap((r) => {
        const b = r.boundingbox?.map(Number);
        return r.display_name && b?.length === 4 && b.every(Number.isFinite) ? [{ name: r.display_name, bbox: [b[2], b[0], b[3], b[1]] as [number, number, number, number] }] : [];
      });
      setPlaces(found);
      if (found.length === 1) go(found[0].bbox);
    } catch {
      setPlaces([]);
    }
  };
  const go = (bbox: [number, number, number, number]) => {
    setPlaces(null);
    map.current?.fitBounds(bbox, { padding: 30, maxZoom: 14, duration: 600 });
  };
  const zoom = (d: number) => map.current?.zoomTo((map.current.getZoom() ?? 12) + d);
  const ctl = "flex h-8 min-w-8 items-center justify-center rounded-md bg-surface/95 px-2 text-sm text-ink shadow-sm ring-1 ring-line hover:bg-raised";

  return (
    <div className="relative h-full w-full overflow-hidden rounded-md bg-raised">
      <div ref={box} className="h-full w-full" />
      <form
        className={`absolute ${phone ? "right-2 top-12 w-[min(16rem,calc(100%-1rem))]" : "left-2 top-2 w-64"}`}
        onSubmit={(e) => {
          e.preventDefault();
          void find();
        }}
      >
        <input aria-label="Find a place" placeholder="Find a place" value={search} onChange={(e) => setSearch(e.target.value)} className="h-9 w-full rounded-md bg-surface/95 px-3 text-sm shadow-sm ring-1 ring-line outline-none focus:ring-accent" />
        {places && (
          <ul className="mt-1 max-h-60 overflow-y-auto rounded-md bg-surface text-sm shadow ring-1 ring-line">
            {places.length ? (
              places.map((p) => (
                <li key={p.name}>
                  <button type="button" className="block w-full truncate px-3 py-2 text-left hover:bg-raised" onClick={() => go(p.bbox)}>
                    {p.name}
                  </button>
                </li>
              ))
            ) : (
              <li className="px-3 py-2 text-muted">Nothing found.</li>
            )}
          </ul>
        )}
      </form>
      {!phone && (
        <div className="absolute right-2 top-2 flex flex-col gap-1.5">
          <button type="button" className={ctl} aria-label="Zoom in" onClick={() => zoom(1)}>
            +
          </button>
          <button type="button" className={ctl} aria-label="Zoom out" onClick={() => zoom(-1)}>
            −
          </button>
        </div>
      )}
    </div>
  );
}
