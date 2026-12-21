"use client";

// The live map for a virtual route: a flat map, north up, that follows the rider. Road ridden is
// blue, road still to ride grey, skipped road faint. OpenFreeMap's vector tiles (free, no key)
// drawn by MapLibre GL, loaded only when a route ride shows its map. With no internet the map
// reports it can't load and the card shows the profile instead; the ride itself never needs it.

import { useEffect, useRef, useState } from "react";
import type { GeoJSONSource, Map as MapLibre, Marker } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { legAt, pointAt, type RoutePlan, type RouteRide } from "@/lib/engine/course/route-plan";
import type { VirtualCourse } from "@/lib/engine/course/virtual";
import { courseKey } from "@/lib/ride/route-live";

const STYLE = { light: "https://tiles.openfreemap.org/styles/positron", dark: "https://tiles.openfreemap.org/styles/dark" };
const ZOOM = 14;
/** After a drag or Whole route, the map goes back to following the rider this long after the last touch. */
const FOLLOW_AGAIN_MS = 15_000;
/** One ride second of travel, eased at an even pace so the map glides instead of lurching each second. */
const GLIDE = { duration: 1000, easing: (t: number) => t };

function dark() {
  const theme = document.documentElement.dataset.theme;
  return theme === "dark" || (theme !== "light" && window.matchMedia?.("(prefers-color-scheme: dark)").matches);
}

const line = (course: VirtualCourse, from: number, to: number): [number, number][] => {
  const out: [number, number][] = [];
  const step = Math.max(50, (to - from) / 2000);
  for (let m = from; m < to; m += step) {
    const p = pointAt(course, m);
    if (p) out.push([p[1], p[0]]);
  }
  const end = pointAt(course, to);
  if (end) out.push([end[1], end[0]]);
  return out;
};

const feature = (coords: [number, number][]) => ({ type: "Feature" as const, properties: {}, geometry: { type: "LineString" as const, coordinates: coords } });
const collection = (lines: [number, number][][]) => ({ type: "FeatureCollection" as const, features: lines.filter((l) => l.length > 1).map(feature) });

/** The picked parts on the source course, and how much of them is ridden. */
function roads(source: VirtualCourse, plan: RoutePlan, ride: RouteRide) {
  const { index, into } = legAt(plan, ride.position);
  const ahead: [number, number][][] = [];
  const ridden: [number, number][][] = [];
  plan.legs.forEach((leg, i) => {
    const cut = i < index ? leg.to : i > index ? leg.from : Math.min(leg.to, leg.from + into);
    if (cut > leg.from) ridden.push(line(source, leg.from, cut));
    if (cut < leg.to) ahead.push(line(source, cut, leg.to));
  });
  return { ahead, ridden, here: pointAt(plan.course, ride.position) };
}

export default function RouteMap({ source, plan, ride, onFail, className = "" }: { source: VirtualCourse; plan: RoutePlan; ride: RouteRide; onFail: () => void; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibre | null>(null);
  const marker = useRef<Marker | null>(null);
  const [ready, setReady] = useState(false);
  const [follow, setFollow] = useState(true);
  /** Bumped on each look around, so the wait to follow again starts over. */
  const [looked, setLooked] = useState(0);
  const latest = useRef({ source, plan, ride });
  latest.current = { source, plan, ride };
  const fail = useRef(onFail);
  fail.current = onFail;
  // The same road loaded again (the page reloads its data when anything changes) keeps its map.
  const road = courseKey(source);

  useEffect(() => {
    let gone = false;
    let loaded = false;
    setReady(false);
    void import("maplibre-gl")
      .then(({ default: maplibre }) => {
        if (gone || !box.current) return;
        const { source: s, plan: p, ride: r } = latest.current;
        const start = pointAt(p.course, r.position) ?? pointAt(s, 0)!;
        const m = new maplibre.Map({
          container: box.current,
          style: dark() ? STYLE.dark : STYLE.light,
          center: [start[1], start[0]],
          zoom: ZOOM,
          dragRotate: false,
          pitchWithRotate: false,
          touchPitch: false,
          attributionControl: { compact: true },
        });
        m.touchZoomRotate.disableRotation();
        map.current = m;
        // No tiles in a few seconds (offline): say so, and the card shows the profile.
        const timer = window.setTimeout(() => !loaded && fail.current(), 8000);
        m.on("error", () => !loaded && fail.current());
        m.on("dragstart", () => {
          setFollow(false);
          setLooked((n) => n + 1);
        });
        m.on("load", () => {
          loaded = true;
          window.clearTimeout(timer);
          const all = collection([line(s, 0, s.meters)]);
          m.addSource("course", { type: "geojson", data: all });
          m.addSource("ahead", { type: "geojson", data: collection([]) });
          m.addSource("ridden", { type: "geojson", data: collection([]) });
          const css = getComputedStyle(document.documentElement);
          const accent = css.getPropertyValue("--accent").trim() || "#2b55d6";
          const grey = dark() ? "#8a8f98" : "#6b7280";
          m.addLayer({ id: "course", type: "line", source: "course", paint: { "line-color": grey, "line-width": 3, "line-opacity": 0.35 }, layout: { "line-cap": "round", "line-join": "round" } });
          m.addLayer({ id: "ahead", type: "line", source: "ahead", paint: { "line-color": grey, "line-width": 5 }, layout: { "line-cap": "round", "line-join": "round" } });
          m.addLayer({ id: "ridden", type: "line", source: "ridden", paint: { "line-color": accent, "line-width": 5 }, layout: { "line-cap": "round", "line-join": "round" } });
          const dot = document.createElement("div");
          dot.className = "size-4 rounded-full border-[3px] border-white shadow-[0_0_0_6px_color-mix(in_srgb,var(--accent)_30%,transparent)]";
          dot.style.background = accent;
          marker.current = new maplibre.Marker({ element: dot }).setLngLat([start[1], start[0]]).addTo(m);
          setReady(true);
        });
      })
      .catch(() => fail.current());
    return () => {
      gone = true;
      map.current?.remove();
      map.current = null;
      marker.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [road]);

  // Looking around (a drag, Whole route) pauses following; it picks up again after a while.
  useEffect(() => {
    if (follow) return;
    const id = window.setTimeout(() => setFollow(true), FOLLOW_AGAIN_MS);
    return () => window.clearTimeout(id);
  }, [follow, looked]);

  useEffect(() => {
    const m = map.current;
    if (!ready || !m) return;
    const { ahead, ridden, here } = roads(source, plan, ride);
    (m.getSource("ahead") as GeoJSONSource | undefined)?.setData(collection(ahead));
    (m.getSource("ridden") as GeoJSONSource | undefined)?.setData(collection(ridden));
    if (here) {
      marker.current?.setLngLat([here[1], here[0]]);
      if (follow) m.easeTo({ center: [here[1], here[0]], ...GLIDE });
    }
  }, [ready, source, plan, ride, follow]);

  const zoom = (d: number) => {
    setFollow(true);
    map.current?.zoomTo((map.current.getZoom() ?? ZOOM) + d);
  };
  const whole = () => {
    const m = map.current;
    if (!m) return;
    setFollow(false);
    setLooked((n) => n + 1);
    const pts = plan.legs.flatMap((l) => line(source, l.from, l.to));
    const lngs = pts.map((p) => p[0]);
    const lats = pts.map((p) => p[1]);
    m.fitBounds([Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)], { padding: { top: 40, bottom: 90, left: 40, right: 140 }, duration: 600 });
  };
  const ctl = "flex h-8 min-w-8 items-center justify-center rounded-md bg-surface/95 px-2 text-sm text-ink shadow-sm ring-1 ring-line hover:bg-raised";
  return (
    <div className={`relative overflow-hidden rounded-md bg-raised ${className}`}>
      <div ref={box} className="h-full w-full" />
      <div className="absolute right-2 top-2 flex flex-col items-end gap-1.5">
        <button type="button" className={ctl} aria-label="Zoom in" onClick={() => zoom(1)}>
          +
        </button>
        <button type="button" className={ctl} aria-label="Zoom out" onClick={() => zoom(-1)}>
          −
        </button>
        <button type="button" className={ctl} onClick={whole}>
          Whole route
        </button>
      </div>
    </div>
  );
}
