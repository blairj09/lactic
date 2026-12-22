"use client";

// The overlay's route map: the road as plain [lat, lng] points (the overlay window only gets plain
// data), ridden road in the accent, road ahead white, each with a dark edge, and a dot that the map
// follows. Dark like the overlay but with its streets, water and names lifted so they read at a
// glance from the saddle, and hands off: no drag or zoom, so a press anywhere still moves the window.

import { useEffect, useRef, useState } from "react";
import type { GeoJSONSource, Map as MapLibre, Marker } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { splitPath } from "@/lib/ride/route-live";

const STYLE = "https://tiles.openfreemap.org/styles/dark";
const ZOOM = 13;

type Path = [number, number][];

const lngLat = (p: [number, number]): [number, number] => [p[1], p[0]];
/** Streets, names and water a step brighter than the dark style's, which almost vanish on a dim screen. */
const ROAD = /road|street|highway|transportation|bridge|tunnel|path|track/i;
function liftDarkMap(m: MapLibre) {
  for (const layer of m.getStyle().layers ?? []) {
    try {
      if (layer.type === "line" && ROAD.test(layer.id)) {
        m.setPaintProperty(layer.id, "line-color", /path|track/i.test(layer.id) ? "#4b515a" : "#6b7280");
        m.setPaintProperty(layer.id, "line-opacity", 1);
      } else if (layer.type === "fill" && /water/i.test(layer.id)) m.setPaintProperty(layer.id, "fill-color", "#22405f");
      else if (layer.type === "line" && /water|river|stream/i.test(layer.id)) m.setPaintProperty(layer.id, "line-color", "#2f5478");
      else if (layer.type === "background") m.setPaintProperty(layer.id, "background-color", "#1d2024");
      else if (layer.type === "symbol" && m.getLayoutProperty(layer.id, "text-field") !== undefined) {
        m.setPaintProperty(layer.id, "text-color", "#c4c8cf");
        m.setPaintProperty(layer.id, "text-halo-color", "#000000");
        m.setPaintProperty(layer.id, "text-halo-width", 1.2);
      }
    } catch {
      // A layer without that paint: leave it as the style drew it.
    }
  }
}

const lineOf = (pts: Path) => ({ type: "Feature" as const, properties: {}, geometry: { type: "LineString" as const, coordinates: pts.map(lngLat) } });

export default function OverlayRouteMap({ path, at, onFail, className = "" }: { path: Path; at: number; onFail: () => void; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibre | null>(null);
  const marker = useRef<Marker | null>(null);
  const [ready, setReady] = useState(false);
  const latest = useRef({ path, at });
  latest.current = { path, at };
  const fail = useRef(onFail);
  fail.current = onFail;
  // A new road (another route, or its parts changed) starts the map again.
  const key = `${path.length}:${path[0]}:${path[path.length - 1]}`;

  useEffect(() => {
    let gone = false;
    let loaded = false;
    setReady(false);
    void import("maplibre-gl")
      .then(({ default: maplibre }) => {
        if (gone || !box.current) return;
        const { path: p, at: a } = latest.current;
        const { here } = splitPath(p, a);
        const m = new maplibre.Map({ container: box.current, style: STYLE, center: lngLat(here), zoom: ZOOM, interactive: false, attributionControl: { compact: true } });
        map.current = m;
        // No tiles in a few seconds (offline): the overlay shows the profile instead.
        const timer = window.setTimeout(() => !loaded && fail.current(), 8000);
        m.on("error", () => !loaded && fail.current());
        m.on("load", () => {
          loaded = true;
          window.clearTimeout(timer);
          const accent = getComputedStyle(box.current ?? document.documentElement).getPropertyValue("--accent").trim() || "#2b55d6";
          m.addSource("ahead", { type: "geojson", data: lineOf([]) });
          m.addSource("ridden", { type: "geojson", data: lineOf([]) });
          liftDarkMap(m);
          const round = { "line-cap": "round", "line-join": "round" } as const;
          m.addLayer({ id: "ahead-edge", type: "line", source: "ahead", paint: { "line-color": "#0b0d10", "line-width": 9 }, layout: round });
          m.addLayer({ id: "ahead", type: "line", source: "ahead", paint: { "line-color": "#f4f4f5", "line-width": 4.5 }, layout: round });
          m.addLayer({ id: "ridden-edge", type: "line", source: "ridden", paint: { "line-color": "#0b0d10", "line-width": 10 }, layout: round });
          m.addLayer({ id: "ridden", type: "line", source: "ridden", paint: { "line-color": accent, "line-width": 5.5 }, layout: round });
          const dot = box.current!.ownerDocument.createElement("div");
          dot.className = "size-[18px] rounded-full border-[3px] border-white shadow-[0_0_0_2px_#0b0d10]";
          dot.style.background = accent;
          marker.current = new maplibre.Marker({ element: dot }).setLngLat(lngLat(here)).addTo(m);
          setReady(true);
        });
      })
      .catch(() => fail.current());
    return () => {
      gone = true;
      map.current?.remove();
      map.current = null;
    };
  }, [key]);

  // Each message from the Ride page brings a fresh copy of the road, so only a move redraws: easing
  // again on every message would keep restarting the glide and the map would hardly move.
  useEffect(() => {
    const m = map.current;
    if (!ready || !m) return;
    const { path, at } = latest.current;
    const { ridden, ahead, here } = splitPath(path, at);
    (m.getSource("ridden") as GeoJSONSource | undefined)?.setData(lineOf(ridden));
    (m.getSource("ahead") as GeoJSONSource | undefined)?.setData(lineOf(ahead));
    marker.current?.setLngLat(lngLat(here));
    m.easeTo({ center: lngLat(here), duration: 1000, easing: (t) => t });
  }, [ready, key, at]);

  return <div ref={box} className={`overflow-hidden rounded-[1vh] bg-raised ${className}`} />;
}
