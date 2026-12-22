"use client";

// The climb a head unit shows: the climb you're on (or the next one, or the road just ahead) filling
// the space, each stretch colored by how steep it is, the steep ones labeled, the ridden part dimmed
// and your dot on it. The numbers come from the engine (lib/engine/course/climb-ahead.ts).

import { useId } from "react";
import type { RouteLive } from "@/lib/ride/route-live";

/** Head-unit grade colors: under 3%, 3–6, 6–9, 9–12, 12 and over. Downhill reads as flat. */
export const GRADE_BANDS = [
  { below: 3, color: "#3fb950", label: "under 3%" },
  { below: 6, color: "#e3c53a", label: "3–6%" },
  { below: 9, color: "#f08c2e", label: "6–9%" },
  { below: 12, color: "#e5484d", label: "9–12%" },
  { below: Infinity, color: "#a2195b", label: "12%+" },
] as const;

export const gradeColor = (grade: number) => GRADE_BANDS.find((b) => grade < b.below)!.color;

/** Stretches this steep or steeper get their grade written on them. */
const LABEL_FROM = 8;

type Climb = NonNullable<RouteLive["climb"]>;

export default function ClimbView({ climb, className = "" }: { climb: Climb; className?: string }) {
  const id = useId();
  const W = 1000;
  const H = 100;
  const length = Math.max(1, climb.to - climb.from);
  const hs = climb.heights;
  const low = Math.min(...hs);
  const high = Math.max(...hs);
  // A gentle stretch still shows as a gentle slope, not stretched to fill the height.
  const range = Math.max(high - low, 40);
  const top = 22;
  const x = (m: number) => (Math.min(length, Math.max(0, m)) / length) * W;
  const heightAt = (m: number) => {
    const f = (Math.min(length, Math.max(0, m)) / length) * (hs.length - 1);
    const i = Math.min(Math.floor(f), hs.length - 2);
    return hs[i] + (hs[i + 1] - hs[i]) * (f - i);
  };
  const y = (e: number) => H - 1 - ((e - low) / range) * (H - 1 - top);
  const ridden = climb.kind === "next" ? 0 : Math.max(0, climb.at);
  const shapes = climb.stretches.map((s) => {
    // The stretch's outline follows every height inside it, not just its ends.
    const pts: [number, number][] = [];
    for (let k = 0; k < hs.length; k++) {
      const m = (k / (hs.length - 1)) * length;
      if (m > s.from && m < s.to) pts.push([x(m), y(hs[k])]);
    }
    const line = [[x(s.from), y(heightAt(s.from))], ...pts, [x(s.to), y(heightAt(s.to))]] as [number, number][];
    const d = `M${line.map(([a, b]) => `${a.toFixed(1)},${b.toFixed(1)}`).join(" L")} L${x(s.to).toFixed(1)},${H} L${x(s.from).toFixed(1)},${H} Z`;
    return { ...s, d, done: s.to <= ridden };
  });
  const here = climb.kind === "next" ? null : { left: (x(climb.at) / W) * 100, top: (y(heightAt(climb.at)) / H) * 100 };
  return (
    <div className={`relative ${className}`}>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full" aria-hidden>
        <defs>
          <clipPath id={`${id}-ridden`}>
            <rect x="0" y="0" width={x(ridden)} height={H} />
          </clipPath>
          <clipPath id={`${id}-ahead`}>
            <rect x={x(ridden)} y="0" width={W} height={H} />
          </clipPath>
        </defs>
        <g clipPath={`url(#${id}-ahead)`}>
          {shapes.map((s, i) => (
            <path key={i} d={s.d} fill={gradeColor(s.grade)} stroke="#000" strokeWidth="1" vectorEffect="non-scaling-stroke" />
          ))}
        </g>
        <g clipPath={`url(#${id}-ridden)`} opacity="0.35">
          {shapes.map((s, i) => (
            <path key={i} d={s.d} fill={gradeColor(s.grade)} />
          ))}
        </g>
        {here && <line x1={x(climb.at)} x2={x(climb.at)} y1={0} y2={H} stroke="#fff" strokeOpacity="0.5" strokeWidth="1" vectorEffect="non-scaling-stroke" />}
      </svg>
      {shapes.map(
        (s, i) =>
          s.grade >= LABEL_FROM &&
          !s.done && (
            <span
              key={i}
              className="num absolute -translate-x-1/2 -translate-y-full pb-[0.15em] text-[clamp(10px,6vh,18px)] font-semibold text-white"
              style={{ left: `${((x(s.from) + x(s.to)) / 2 / W) * 100}%`, top: `${(y(heightAt(s.to)) / H) * 100}%` }}
            >
              {Math.round(s.grade)}%
            </span>
          ),
      )}
      <span className="num absolute left-[0.4em] top-0 text-[clamp(10px,5.5vh,16px)] text-muted">{climb.line}</span>
      {here && (
        <span
          className="absolute size-[clamp(10px,7vh,18px)] -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-white bg-[#5b86ff]"
          style={{ left: `${here.left}%`, top: `${here.top}%` }}
        />
      )}
    </div>
  );
}
