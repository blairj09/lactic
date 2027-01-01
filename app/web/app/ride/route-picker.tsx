"use client";

// The Virtual route tab of the ride picker: which road (an event's course, a made-up road or a
// course file), which parts of it (the whole route, its climbs, the last few miles or a stretch
// dragged on the profile), what happens at the finish, and whether the trainer follows the grade
// or holds a workout's targets while the route sets the speed and the map.

import Link from "next/link";
import { useRef, useState, type ReactNode } from "react";
import { isPhone } from "~/platform/native";
import { Segmented, button } from "@/components/ui";
import { climbParts, lastPart, ownPart, profileLine, wholeRoute, type RouteCourse, type RouteFinish, type RoutePart } from "@/lib/engine/course/route-plan";
import { M_PER_MILE, distanceIn, distanceUnit, elevationIn, elevationUnit, type UnitSystem } from "@/lib/units";
import { FixLink } from "~/setup/fix";

export interface RouteChoice {
  id: string;
  name: string;
  /** Event course, one of the rider's own routes (a course file they added) or a made-up road. */
  kind: "event" | "saved" | "made-up";
  /** One of the rider's own routes drawn in Lactic, so it can be edited. */
  drawn?: boolean;
  course: RouteCourse;
}

/** Which parts are ticked: the whole route, climbs by number, the last stretch and a dragged one. */
export interface PartsPick {
  whole: boolean;
  climbs: number[];
  /** The last stretch, in the rider's units (miles or km); null when not ticked. */
  last: number | null;
  /** Meters on the course; null when not ticked. */
  own: [number, number] | null;
}

export const WHOLE_ROUTE: PartsPick = { whole: true, climbs: [], last: null, own: null };

const unitMeters = (units: UnitSystem) => (units === "imperial" ? M_PER_MILE : 1000);

/** The picked parts as stretches of the course. Nothing ticked rides the whole route. */
export function pickedParts(course: RouteCourse, pick: PartsPick, units: UnitSystem): RoutePart[] {
  if (pick.whole) return [wholeRoute(course)];
  const parts: RoutePart[] = climbParts(course).filter((_, i) => pick.climbs.includes(course.climbs[i].n));
  if (pick.last !== null) parts.push(lastPart(course, pick.last * unitMeters(units), `Last ${pick.last} ${distanceUnit(units)}`));
  if (pick.own) parts.push(ownPart(course, pick.own[0], pick.own[1]));
  return parts.length ? parts : [wholeRoute(course)];
}

export const miles = (meters: number, units: UnitSystem, decimals = 1) => `${distanceIn(meters, units).toFixed(decimals)} ${distanceUnit(units)}`;
export const climbing = (meters: number, units: UnitSystem) => `${Math.round(elevationIn(meters, units)).toLocaleString("en-US")} ${elevationUnit(units)}`;
const span = (from: number, to: number, units: UnitSystem) => `${distanceUnit(units)} ${distanceIn(from, units).toFixed(1)}–${distanceIn(to, units).toFixed(1)}`;

/** A small elevation line for a route's row. */
export function Sparkline({ course, className = "" }: { course: RouteCourse; className?: string }) {
  const pts = profileLine(course, 60);
  const lo = Math.min(...pts);
  const hi = Math.max(...pts);
  const range = Math.max(hi - lo, 30);
  const d = pts.map((e, i) => `${i === 0 ? "M" : "L"}${(i / (pts.length - 1)) * 100},${22 - ((e - lo) / range) * 20}`).join(" ");
  return (
    <svg viewBox="0 0 100 24" preserveAspectRatio="none" aria-hidden className={className}>
      <path d={`${d} L100,24 L0,24 Z`} fill="var(--raised)" />
      <path d={d} fill="none" stroke="var(--accent)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export default function RoutePicker({
  routes,
  routeId,
  onRoute,
  onFile,
  adding = false,
  onRemove,
  pick,
  onPick,
  finish,
  onFinish,
  withWorkout,
  onWithWorkout,
  workoutName,
  onChangeWorkout,
  weightKg,
  feel,
  units,
}: {
  routes: RouteChoice[];
  routeId: string;
  onRoute: (id: string) => void;
  onFile: (file: File) => void;
  /** A course file is being read and kept. */
  adding?: boolean;
  /** Takes one of the rider's own routes off the list (its id, without `saved:`). */
  onRemove?: (id: string) => void;
  pick: PartsPick;
  onPick: (pick: PartsPick) => void;
  finish: RouteFinish;
  onFinish: (finish: RouteFinish) => void;
  /** A workout's ERG targets hold the trainer; the route only sets speed and the map. */
  withWorkout: boolean;
  onWithWorkout: (on: boolean) => void;
  workoutName: string;
  onChangeWorkout: () => void;
  weightKg: number | null;
  feel: number;
  units: UnitSystem;
}) {
  const route = routes.find((r) => r.id === routeId) ?? routes[0];
  const course = route.course;
  const parts = pickedParts(course, pick, units);
  const total = parts.reduce((sum, p) => sum + (p.to - p.from), 0);
  const climbs = climbParts(course);
  const set = (patch: Partial<PartsPick>) => {
    const next = { ...pick, whole: false, ...patch };
    const any = next.climbs.length || next.last !== null || next.own;
    onPick(any ? next : WHOLE_ROUTE);
  };
  const lastStep = (n: number, d: 1 | -1) => {
    const max = Math.max(1, Math.floor(distanceIn(course.meters, units)));
    const step = n + d <= 5 || (d === -1 && n <= 5) ? 1 : 5;
    return Math.min(max, Math.max(1, n + d * step));
  };
  const lastN = pick.last ?? Math.min(10, Math.max(1, Math.floor(distanceIn(course.meters, units) / 4)));
  const last = lastPart(course, lastN * unitMeters(units), "");
  const row = "grid grid-cols-[1.25rem_minmax(0,9rem)_minmax(0,1fr)_auto] items-center gap-x-3 px-2 py-2 text-sm sm:grid-cols-[1.25rem_10rem_minmax(0,1fr)_6rem_4rem]";
  const tick = "size-4 accent-[var(--accent)]";
  const gainOf = (p: RoutePart) => {
    const a = Math.floor(p.from / 100);
    const b = Math.ceil(p.to / 100);
    let g = 0;
    for (let k = a + 1; k <= Math.min(b, course.ele.length - 1); k++) g += Math.max(0, course.ele[k] - course.ele[k - 1]);
    return g;
  };
  const totalGain = pick.whole ? course.gain : parts.reduce((sum, p) => sum + gainOf(p), 0);

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <p className="text-sm text-muted">Route</p>
        <ul role="radiogroup" aria-label="Route" className="divide-y divide-rule border-y border-rule">
          {routes.map((r) => {
            const label = (
              <label className={`flex cursor-pointer items-center gap-3 px-2 py-2.5 ${r.id === route.id ? "bg-active" : "hover:bg-raised"}`}>
                <input type="radio" name="route" className={tick} checked={r.id === route.id} onChange={() => onRoute(r.id)} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px]">{r.name}</span>
                  <span className="block text-xs text-muted">{r.kind === "event" ? "Event course" : r.drawn ? "Drawn route" : r.kind === "saved" ? "Your route" : "Made up · no map"}</span>
                </span>
                <Sparkline course={r.course} className="hidden h-7 w-40 sm:block" />
                <span className="num text-right text-sm text-muted sm:w-32">
                  <span className="block sm:inline">{miles(r.course.meters, units, 1)}</span>
                  <span className="hidden sm:inline"> · </span>
                  <span className="block sm:inline">{climbing(r.course.gain, units)}</span>
                </span>
              </label>
            );
            const saved = r.kind === "saved" && onRemove ? () => onRemove(r.id.slice("saved:".length)) : null;
            return (
              <li key={r.id}>
                {saved ? (
                  <SwipeToRemove name={r.name} onRemove={saved} edit={r.drawn ? `/ride/draw?id=${r.id.slice("saved:".length)}&from=${encodeURIComponent(r.id)}` : undefined}>
                    {label}
                  </SwipeToRemove>
                ) : (
                  label
                )}
              </li>
            );
          })}
        </ul>
        <div className="flex flex-wrap items-center gap-x-6">
        <Link href={`/ride/draw?from=${encodeURIComponent(routeId)}`} className="inline-flex h-9 items-center text-sm text-accent underline-offset-4 hover:underline">
          Draw a route
        </Link>
        <label className={`inline-flex h-9 items-center text-sm text-accent underline-offset-4 ${adding ? "opacity-60" : "cursor-pointer hover:underline"}`}>
          {adding ? "Adding route…" : "Add a GPX, TCX or FIT file"}
          <input
            type="file"
            // Phones' pickers grey out .gpx (no system type for it), so they show every file and the file is checked once read.
            accept={isPhone() ? undefined : ".gpx,.tcx,.fit"}
            className="sr-only"
            disabled={adding}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onFile(file);
              e.target.value = "";
            }}
          />
        </label>
        </div>
        {routes.some((r) => r.kind === "saved") && <p className="text-xs text-muted">{isPhone() ? "Swipe a route left to edit or remove it." : "Routes you add are kept on this computer and your phone."}</p>}
      </div>

      <div className="space-y-2">
        <p className="text-sm text-muted">Ride</p>
        <PartsProfile course={course} parts={parts} climbs={course.climbs.map((c) => c.n)} units={units} onDrag={(own) => set({ own })} />
        <ul className="divide-y divide-rule">
          <li>
            <label className={`${row} cursor-pointer rounded-md ${pick.whole ? "bg-active" : ""}`}>
              <input type="checkbox" className={tick} checked={pick.whole} onChange={(e) => onPick(e.target.checked ? WHOLE_ROUTE : { ...WHOLE_ROUTE, whole: false, climbs: course.climbs[0] ? [course.climbs[0].n] : [], last: course.climbs[0] ? null : lastN })} />
              <span>Whole route</span>
              <span className="num text-muted">{span(0, course.meters, units)}</span>
              <span className="num text-right text-muted">{climbing(course.gain, units)}</span>
              <span className="max-sm:hidden" />
            </label>
          </li>
          {climbs.map((p, i) => {
            const c = course.climbs[i];
            const on = !pick.whole && pick.climbs.includes(c.n);
            return (
              <li key={c.n}>
                <label className={`${row} cursor-pointer rounded-md ${on ? "bg-active" : ""}`}>
                  <input type="checkbox" className={tick} checked={on} onChange={(e) => set({ climbs: e.target.checked ? [...(pick.whole ? [] : pick.climbs), c.n] : pick.climbs.filter((n) => n !== c.n) })} />
                  <span>{p.name}</span>
                  <span className="num text-muted">{span(p.from, p.to, units)}</span>
                  <span className="num text-right text-muted">{climbing(c.gain, units)}</span>
                  <span className="num text-right text-muted max-sm:hidden">{(c.grade * 100).toFixed(1)}%</span>
                </label>
              </li>
            );
          })}
          <li>
            <div className={`${row} rounded-md ${!pick.whole && pick.last !== null ? "bg-active" : ""}`}>
              <input type="checkbox" aria-label="Last stretch" className={tick} checked={!pick.whole && pick.last !== null} onChange={(e) => set({ climbs: pick.whole ? [] : pick.climbs, last: e.target.checked ? lastN : null })} />
              <span className="flex items-center gap-1.5">
                Last
                <span className="inline-flex items-center rounded-md bg-raised">
                  <button type="button" aria-label="Shorter" className="px-2 text-muted hover:text-ink" onClick={() => set({ climbs: pick.whole ? [] : pick.climbs, last: lastStep(lastN, -1) })}>
                    −
                  </button>
                  <span className="num w-7 text-center">{lastN}</span>
                  <button type="button" aria-label="Longer" className="px-2 text-muted hover:text-ink" onClick={() => set({ climbs: pick.whole ? [] : pick.climbs, last: lastStep(lastN, 1) })}>
                    +
                  </button>
                </span>
                {distanceUnit(units)}
              </span>
              <span className="num text-muted">{span(last.from, last.to, units)}</span>
              <span className="num text-right text-muted">{climbing(gainOf(last), units)}</span>
              <span className="max-sm:hidden" />
            </div>
          </li>
          <li>
            <label className={`${row} cursor-pointer rounded-md ${!pick.whole && pick.own ? "bg-active" : ""}`}>
              <input
                type="checkbox"
                className={tick}
                checked={!pick.whole && !!pick.own}
                onChange={(e) => set({ climbs: pick.whole ? [] : pick.climbs, own: e.target.checked ? [course.meters * 0.4, course.meters * 0.5] : null })}
              />
              <span>My own stretch</span>
              <span className="num col-span-2 text-muted sm:col-span-3">{pick.own && !pick.whole ? span(Math.min(...pick.own), Math.max(...pick.own), units) : "Drag across the profile to mark one"}</span>
            </label>
          </li>
        </ul>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <p className="num text-sm font-medium">
          {parts.length === 1 ? "1 part" : `${parts.length} parts`} · {miles(total, units)} · {climbing(totalGain, units)}
        </p>
        <div className="flex items-center gap-3">
          <span className="text-sm text-muted">At the finish</span>
          <Segmented<RouteFinish>
            label="At the finish"
            options={[
              { value: "ask", label: "Ask" },
              { value: "loop", label: "Loop" },
              { value: "reverse", label: "Turn around" },
            ]}
            value={finish}
            onChange={onFinish}
          />
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-sm text-muted">Trainer</span>
          <Segmented<"grade" | "workout">
            label="Trainer"
            options={[
              { value: "grade", label: "Match gradient" },
              { value: "workout", label: "Workout intervals" },
            ]}
            value={withWorkout ? "workout" : "grade"}
            onChange={(v) => onWithWorkout(v === "workout")}
          />
        </div>
        {withWorkout ? (
          <p className="text-sm text-muted">
            <span className="text-ink">{workoutName}</span> in ERG. The route sets your speed and place on the map.{" "}
            <button type="button" className="text-accent underline-offset-4 hover:underline" onClick={onChangeWorkout}>
              Change workout
            </button>
          </p>
        ) : (
          <p className="text-sm text-muted">
            The trainer feels {feel === 0.5 ? "half" : `${Math.round(feel * 100)}% of`} the grade.{" "}
            <FixLink fix="feel" className="text-accent underline-offset-4 hover:underline">
              Change
            </FixLink>
          </p>
        )}
        {!weightKg && (
          <p className="text-sm text-muted">
            Speed needs your weight.{" "}
            <FixLink fix="weight" className="text-accent underline-offset-4 hover:underline">
              Add it
            </FixLink>
          </p>
        )}
      </div>
    </div>
  );
}

/** The course's profile with the picked parts filled, climbs numbered, and a drag marks your own stretch. */
function PartsProfile({ course, parts, climbs, units, onDrag }: { course: RouteCourse; parts: RoutePart[]; climbs: number[]; units: UnitSystem; onDrag: (own: [number, number]) => void }) {
  const pts = profileLine(course, 240);
  const lo = Math.min(...pts);
  const hi = Math.max(...pts);
  const range = Math.max(hi - lo, 40);
  const W = 1000;
  const H = 120;
  const x = (m: number) => (m / course.meters) * W;
  const y = (e: number) => H - 4 - ((e - lo) / range) * (H - 16);
  const line = pts.map((e, i) => `${i === 0 ? "M" : "L"}${((i / (pts.length - 1)) * W).toFixed(1)},${y(e).toFixed(1)}`).join(" ");
  const area = `${line} L${W},${H} L0,${H} Z`;
  const box = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<[number, number] | null>(null);
  const at = (clientX: number) => {
    const r = box.current!.getBoundingClientRect();
    return Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * course.meters;
  };
  const total = distanceIn(course.meters, units);
  const tickStep = [1, 2, 5, 10, 20, 25, 50, 100, 200].find((t) => total / t <= 6) ?? 500;
  const ticks = Array.from({ length: Math.floor(total / tickStep) + 1 }, (_, i) => i * tickStep);
  return (
    <div>
      <div
        ref={box}
        className="relative h-32 cursor-crosshair touch-none select-none"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          const m = at(e.clientX);
          setDrag([m, m]);
        }}
        onPointerMove={(e) => drag && setDrag([drag[0], at(e.clientX)])}
        onPointerUp={() => {
          if (drag && Math.abs(drag[1] - drag[0]) > course.meters / 200) onDrag(drag);
          setDrag(null);
        }}
      >
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full" aria-label="Route profile">
          <defs>
            <clipPath id="parts-profile">
              <path d={area} />
            </clipPath>
          </defs>
          <path d={area} fill="var(--raised)" />
          {parts.map((p, i) => (
            <rect key={i} x={x(p.from)} width={Math.max(2, x(p.to) - x(p.from))} y={0} height={H} fill="var(--accent)" opacity="0.12" />
          ))}
          <g clipPath="url(#parts-profile)">
            {parts.map((p, i) => (
              <rect key={i} x={x(p.from)} width={Math.max(2, x(p.to) - x(p.from))} y={0} height={H} fill="var(--accent)" />
            ))}
          </g>
          {drag && <rect x={x(Math.min(...drag))} width={Math.abs(x(drag[1]) - x(drag[0]))} y={0} height={H} fill="var(--accent)" opacity="0.25" />}
        </svg>
        {course.climbs
          .filter((c) => climbs.includes(c.n))
          .map((c) => (
            <span key={c.n} className="num pointer-events-none absolute top-0 -translate-x-1/2 text-[11px] text-muted" style={{ left: `${(((c.from + c.to) / 2) / course.meters) * 100}%` }}>
              {c.n}
            </span>
          ))}
      </div>
      <div className="num relative h-5 pt-1 text-[11px] text-faint">
        {ticks.map((t) => (
          <span key={t} className={`absolute ${t === 0 ? "" : "-translate-x-1/2"}`} style={{ left: `${(t / total) * 100}%` }}>
            {t}
          </span>
        ))}
      </div>
    </div>
  );
}

/**
 * One of the rider's own routes: on a phone a swipe left shows Remove; elsewhere a remove button
 * shows on the row.
 */
function SwipeToRemove({ name, onRemove, edit, children }: { name: string; onRemove: () => void; /** Where Edit goes, for a drawn route. */ edit?: string; children: ReactNode }) {
  const OPEN = edit ? 176 : 88;
  const [x, setX] = useState(0);
  const start = useRef<{ x: number; y: number; from: number; sideways: boolean | null } | null>(null);
  if (!isPhone()) {
    return (
      <div className="group flex items-stretch">
        <div className="min-w-0 flex-1">{children}</div>
        {edit && (
          <Link href={edit} aria-label={`Edit ${name}`} className="flex shrink-0 items-center px-2 text-sm text-accent underline-offset-4 hover:underline">
            Edit
          </Link>
        )}
        <button
          type="button"
          aria-label={`Remove ${name}`}
          title="Remove"
          onClick={onRemove}
          className="invisible flex w-8 shrink-0 items-center justify-center text-muted hover:text-ink group-focus-within:visible group-hover:visible"
        >
          ×
        </button>
      </div>
    );
  }
  return (
    <div
      className="relative overflow-hidden"
      onTouchStart={(e) => {
        const t = e.touches[0];
        start.current = { x: t.clientX, y: t.clientY, from: x, sideways: null };
      }}
      onTouchMove={(e) => {
        const s = start.current;
        if (!s) return;
        const t = e.touches[0];
        const dx = t.clientX - s.x;
        if (s.sideways === null && (Math.abs(dx) > 8 || Math.abs(t.clientY - s.y) > 8)) s.sideways = Math.abs(dx) > Math.abs(t.clientY - s.y);
        if (s.sideways) setX(Math.min(0, Math.max(-OPEN * 1.3, s.from + dx)));
      }}
      onTouchEnd={() => {
        if (start.current?.sideways) setX((v) => (v < -OPEN / 2 ? -OPEN : 0));
        start.current = null;
      }}
    >
      <div className="absolute inset-y-0 right-0 flex" style={{ width: OPEN }}>
        {edit && (
          <Link href={edit} tabIndex={x === 0 ? -1 : 0} aria-label={`Edit ${name}`} className="flex flex-1 items-center justify-center bg-accent text-sm font-medium text-white">
            Edit
          </Link>
        )}
        <button
          type="button"
          aria-label={`Remove ${name}`}
          tabIndex={x === 0 ? -1 : 0}
          onClick={() => {
            setX(0);
            onRemove();
          }}
          className="flex flex-1 items-center justify-center bg-negative text-sm font-medium text-white"
        >
          Remove
        </button>
      </div>
      <div className="relative bg-surface transition-transform duration-150" style={{ transform: `translateX(${x}px)` }}>
        {children}
      </div>
    </div>
  );
}
