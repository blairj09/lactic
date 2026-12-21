"use client";

// Weekly training load stacked by sport: rides, runs, lifting and anything else. Numbers come from
// engine/all-training.ts; this only draws them.

import { useState } from "react";
import { SPORT_GROUPS, type SportGroup, type WeekLoad } from "@/lib/engine/all-training";
import { hoursMinutes } from "./chart-utils";

const COLORS: Record<SportGroup, string> = { ride: "var(--accent)", run: "var(--zone-3)", strength: "var(--series-2)", mobility: "var(--zone-1)", other: "var(--series-3)" };
export const SPORT_LABELS: Record<SportGroup, string> = { ride: "Ride", run: "Run", strength: "Strength", mobility: "Yoga", other: "Other" };
/** How each sport's load is measured, and whether that's an estimate on the same scale as power. */
const MEASURE: Record<SportGroup, { by: string; estimate: boolean }> = {
  ride: { by: "power", estimate: false },
  run: { by: "heart rate", estimate: true },
  strength: { by: "effort × time", estimate: true },
  mobility: { by: "effort × time", estimate: true },
  other: { by: "heart rate or effort", estimate: true },
};

const W = 640;
const H = 160;

export default function SportLoadChart({ weeks }: { weeks: WeekLoad[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const shown = SPORT_GROUPS.filter((g) => weeks.some((w) => w.stress[g] > 0 || w.seconds[g] > 0));
  const total = (w: WeekLoad) => shown.reduce((s, g) => s + w.stress[g], 0);
  const max = Math.max(1, ...weeks.map(total));
  const slot = W / Math.max(weeks.length, 1);
  const bar = Math.max(2, Math.min(40, slot * 0.7));
  const picked = hover === null ? weeks.at(-1) : weeks[hover];
  return (
    <div className="space-y-3">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-40 w-full" preserveAspectRatio="none" onMouseLeave={() => setHover(null)} role="img" aria-label="Weekly load by sport">
        {weeks.map((w, i) => {
          let y = H;
          return (
            <g key={w.start} onMouseEnter={() => setHover(i)} onTouchStart={() => setHover(i)}>
              <rect x={i * slot} y={0} width={slot} height={H} fill="transparent" />
              {shown.map((g) => {
                const h = (w.stress[g] / max) * (H - 4);
                y -= h;
                return h > 0 ? <rect key={g} x={i * slot + (slot - bar) / 2} y={y} width={bar} height={h} fill={COLORS[g]} opacity={hover === null || hover === i ? 1 : 0.5} /> : null;
              })}
            </g>
          );
        })}
      </svg>
      {picked && (
        <p className="text-sm text-muted">
          Week of {new Date(`${picked.start}T00:00:00Z`).toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" })}:{" "}
          {shown
            .filter((g) => picked.seconds[g] > 0)
            .map((g) => `${SPORT_LABELS[g]} ${hoursMinutes(picked.seconds[g])}, ${Math.round(picked.stress[g])} TSS`)
            .join(" · ") || "nothing recorded"}
        </p>
      )}
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
        {shown.map((g) => (
          <span key={g} className="inline-flex items-center gap-1.5">
            <span className="inline-block size-2.5 rounded-sm" style={{ background: COLORS[g] }} />
            {SPORT_LABELS[g]} · {MEASURE[g].by}
            {MEASURE[g].estimate && <span className="rounded-full border border-line px-1.5 text-xs text-faint">estimate</span>}
          </span>
        ))}
      </div>
    </div>
  );
}
