"use client";

import { useState } from "react";
import type { ChartStream } from "@/lib/engine/ride-detail";
import RideChart, { type Span } from "./ride-chart";

/** A run's heart rate and pace, with the ride chart's reading and zooming. */
export default function RunChart({ stream }: { stream: ChartStream }) {
  const [zoom, setZoom] = useState<Span | null>(null);
  return <RideChart stream={stream} targetLabel="Target" zoom={zoom} onZoom={setZoom} highlight={null} noun="run" />;
}
