"use client";

// The virtual route while riding: a Map | Profile switch (the choice is kept), the grade, how far
// to the top and what's next, Trainer feel, a short message as one part ends and the next begins,
// and the Virtual route complete card when the finish asks.

import { lazy, Suspense, useId, useState } from "react";
import { gradeColor } from "./climb-view";
import { Segmented, button } from "@/components/ui";
import type { RoutePlan, RouteRide } from "@/lib/engine/course/route-plan";
import type { VirtualCourse } from "@/lib/engine/course/virtual";
import type { RouteLive } from "@/lib/ride/route-live";
import { formatTime } from "@/lib/format";
import { feelLabel } from "./route-bike";

const RouteMap = lazy(() => import("./route-map"));

const VIEW_PREF = "ride.routeView";
export type RouteView = "map" | "profile";

export function readRouteView(): RouteView {
  try {
    return localStorage.getItem(VIEW_PREF) === "profile" ? "profile" : "map";
  } catch {
    return "map";
  }
}

const gradeTone = (g: number) => (g >= 1 ? "text-warning" : g <= -1 ? "text-accent" : "text-muted");

/**
 * The picked parts end to end, each a filled shape, ridden road in the accent, and the rider's place.
 * `colored`: each stretch in its grade's color instead (as on a head unit), the ridden road dimmed.
 */
export function PartsLine({ live, className = "", labels = true, thin = false, colored = false }: { live: RouteLive; className?: string; labels?: boolean; thin?: boolean; colored?: boolean }) {
  const clip = useId();
  const W = 1000;
  const H = 100;
  const gap = live.legs.length > 1 ? 12 : 0;
  const usable = W - gap * (live.legs.length - 1);
  const range = Math.max(live.high - live.low, 30);
  const y = (e: number) => H - 2 - ((e - live.low) / range) * (H - (thin ? 8 : 14));
  let x0 = 0;
  const shapes = live.legs.map((l) => {
    const w = usable * l.share;
    const d = l.pts.map((e, i) => `${i === 0 ? "M" : "L"}${(x0 + (w * i) / (l.pts.length - 1)).toFixed(1)},${y(e).toFixed(1)}`).join(" ");
    const xs = l.pts.map((_, i) => x0 + (w * i) / (l.pts.length - 1));
    const bits = colored
      ? l.pts.slice(1).map((e, i) => ({
          d: `M${xs[i].toFixed(1)},${y(l.pts[i]).toFixed(1)} L${xs[i + 1].toFixed(1)},${y(e).toFixed(1)} L${xs[i + 1].toFixed(1)},${H} L${xs[i].toFixed(1)},${H} Z`,
          color: gradeColor(l.grades?.[i] ?? 0),
        }))
      : [];
    const shape = { x: x0, w, area: `${d} L${(x0 + w).toFixed(1)},${H} L${x0.toFixed(1)},${H} Z`, name: l.name, share: l.share, bits };
    x0 += w + gap;
    return shape;
  });
  // The rider's place: along the joined road, with the gaps skipped over.
  let acc = 0;
  let px = 0;
  let pIndex = 0;
  for (let i = 0; i < shapes.length; i++) {
    const s = shapes[i];
    if (live.at <= acc + s.share || i === shapes.length - 1) {
      px = s.x + s.w * Math.min(1, Math.max(0, (live.at - acc) / s.share));
      pIndex = i;
      break;
    }
    acc += s.share;
  }
  const leg = live.legs[pIndex];
  const into = (px - shapes[pIndex].x) / Math.max(1, shapes[pIndex].w);
  const py = y(leg.pts[Math.min(leg.pts.length - 1, Math.round(into * (leg.pts.length - 1)))]);
  return (
    <div className={className}>
      <div className="relative h-full min-h-0">
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full" aria-hidden>
          <defs>
            <clipPath id={`${clip}-ridden`}>
              <rect x="0" y="0" width={px} height={H} />
            </clipPath>
            <clipPath id={`${clip}-ahead`}>
              <rect x={px} y="0" width={W} height={H} />
            </clipPath>
          </defs>
          {colored ? (
            <>
              <g clipPath={`url(#${clip}-ahead)`}>
                {shapes.flatMap((s, i) => s.bits.map((b, k) => <path key={`${i}-${k}`} d={b.d} fill={b.color} stroke={b.color} strokeWidth="0.5" />))}
              </g>
              <g clipPath={`url(#${clip}-ridden)`} opacity="0.35">
                {shapes.flatMap((s, i) => s.bits.map((b, k) => <path key={`${i}-${k}`} d={b.d} fill={b.color} stroke={b.color} strokeWidth="0.5" />))}
              </g>
            </>
          ) : (
            <>
              {shapes.map((s, i) => (
                <path key={i} d={s.area} fill="var(--raised)" />
              ))}
              <g clipPath={`url(#${clip}-ridden)`}>
                {shapes.map((s, i) => (
                  <path key={i} d={s.area} fill="var(--accent)" opacity="0.55" />
                ))}
              </g>
            </>
          )}
          <line x1={px} x2={px} y1={0} y2={H} stroke="var(--ink)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" opacity="0.6" />
        </svg>
        <span className="absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-accent" style={{ left: `${(px / W) * 100}%`, top: `${(py / H) * 100}%` }} />
      </div>
      {labels && live.legs.length > 1 && (
        <div className="relative h-4">
          {shapes.map((s, i) => (
            <span key={i} className="absolute -translate-x-1/2 truncate text-[11px] text-muted" style={{ left: `${((s.x + s.w / 2) / W) * 100}%`, maxWidth: `${(s.w / W) * 100}%` }}>
              {s.name}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export function GradeBig({ grade, className = "" }: { grade: number; className?: string }) {
  return (
    <div className={className}>
      <div className={`num text-5xl font-semibold leading-none tracking-tight ${gradeTone(grade)}`}>{grade.toFixed(1)}%</div>
      <div className="mt-1 text-xs uppercase tracking-wider text-muted">Grade</div>
    </div>
  );
}

export default function RouteCard({
  live,
  source,
  plan,
  ride,
  hasMap,
  feel,
  onFeel,
  toast,
  complete,
  free = null,
}: {
  live: RouteLive;
  /** The whole course, for the map. */
  source: VirtualCourse;
  plan: RoutePlan;
  ride: RouteRide;
  hasMap: boolean;
  /** Trainer feel, when the trainer follows the grade (not during a workout). */
  feel: number | null;
  onFeel: (delta: number) => void;
  toast: { title: string; line: string } | null;
  complete: { name: string; distance: string; elapsed: number; onEnd: () => void; onAgain: () => void; onTurn: () => void; onFree: () => void } | null;
  /** A free ride past the finish: the grade the trainer rides at, and − and + for it. */
  free?: { grade: number; onGrade: (delta: number) => void } | null;
}) {
  const [view, setView] = useState<RouteView>(readRouteView);
  const [mapFailed, setMapFailed] = useState(false);
  const canMap = hasMap && !mapFailed;
  const shown: RouteView = canMap ? view : "profile";
  const pick = (v: RouteView) => {
    setView(v);
    try {
      localStorage.setItem(VIEW_PREF, v);
    } catch {}
  };
  return (
    <section aria-label="Virtual route" className="space-y-4 rounded-lg bg-surface p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <h2 className="text-xl font-semibold tracking-tight">{live.title}</h2>
        <div className="flex items-center gap-4">
          <span className="num text-[15px] text-muted">{live.progress}</span>
          {canMap && (
            <Segmented<RouteView>
              label="Route view"
              options={[
                { value: "map", label: "Map" },
                { value: "profile", label: "Profile" },
              ]}
              value={view}
              onChange={pick}
            />
          )}
        </div>
      </div>

      <div className="relative">
        {shown === "map" ? (
          <div className="relative h-72 sm:h-80">
            <Suspense fallback={<div className="h-full w-full rounded-md bg-raised" />}>
              <RouteMap source={source} plan={plan} ride={ride} onFail={() => setMapFailed(true)} className="h-full w-full" />
            </Suspense>
            <div className="pointer-events-none absolute left-2 top-2 rounded-md bg-surface/95 px-3 py-1.5 shadow-sm ring-1 ring-line">
              <div className={`num text-xl font-semibold leading-tight ${gradeTone(live.grade)}`}>{live.grade.toFixed(1)}%</div>
              <div className="text-xs text-muted">{live.ahead}</div>
            </div>
            <div className="pointer-events-none absolute inset-x-2 bottom-6 flex items-end gap-3 rounded-md bg-surface/90 px-3 py-1.5 ring-1 ring-line">
              <PartsLine live={live} labels={false} thin className="h-8 min-w-0 flex-1" />
              <span className="num shrink-0 text-xs text-muted">{live.left}</span>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-6 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
            <GradeBig grade={live.grade} />
            <PartsLine live={live} colored className="h-28" />
            <div className="col-span-2 space-y-1 text-sm sm:col-span-1 sm:text-right">
              <p className="num">{live.ahead}</p>
              {live.then && <p className="text-muted">{live.then}</p>}
            </div>
          </div>
        )}
        {toast && (
          <div role="status" className="absolute left-1/2 top-1/2 z-10 w-max max-w-[90%] -translate-x-1/2 -translate-y-1/2 rounded-lg bg-ink px-5 py-3 text-center text-surface shadow-lg">
            <p className="num font-medium">{toast.title}</p>
            <p className="text-sm opacity-80">{toast.line}</p>
          </div>
        )}
      </div>

      {complete && (
        <div className="space-y-3 rounded-lg border border-line p-4">
          <div>
            <h3 className="font-semibold">Virtual route complete</h3>
            <p className="num text-sm text-muted">
              {complete.name} · {complete.distance} · {formatTime(complete.elapsed)}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={button.primary} onClick={complete.onEnd}>
              End ride
            </button>
            <button type="button" className={button.secondary} onClick={complete.onAgain}>
              Ride it again
            </button>
            <button type="button" className={button.secondary} onClick={complete.onTurn}>
              Turn around
            </button>
            <button type="button" className={button.secondary} onClick={complete.onFree} title="Keep riding on a flat road and set the grade yourself">
              Free ride
            </button>
          </div>
        </div>
      )}

      {feel !== null && !complete && <FeelStepper feel={feel} onFeel={onFeel} />}
      {free && !complete && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="inline-flex items-center gap-1 rounded-md bg-raised text-[15px]">
            <span className="pl-3 pr-1 text-muted">Free ride · Grade</span>
            <button type="button" aria-label="Grade down 1%" className="h-9 px-3 text-muted hover:text-ink" onClick={() => free.onGrade(-1)}>
              −
            </button>
            <span className="num w-11 text-center">{free.grade}%</span>
            <button type="button" aria-label="Grade up 1%" className="h-9 px-3 text-muted hover:text-ink" onClick={() => free.onGrade(1)}>
              +
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

export function FeelStepper({ feel, onFeel, compact = false }: { feel: number; onFeel: (delta: number) => void; compact?: boolean }) {
  return (
    <div className={`inline-flex items-center gap-1 rounded-md bg-raised ${compact ? "text-sm" : "text-[15px]"}`}>
      <span className="pl-3 pr-1 text-muted">Trainer feel</span>
      <button type="button" aria-label="Easier" className="h-9 px-3 text-muted hover:text-ink" onClick={() => onFeel(-0.05)}>
        −
      </button>
      <span className="num w-11 text-center">{feelLabel(feel)}</span>
      <button type="button" aria-label="Harder" className="h-9 px-3 text-muted hover:text-ink" onClick={() => onFeel(0.05)}>
        +
      </button>
    </div>
  );
}
