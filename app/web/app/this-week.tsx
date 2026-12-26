import Link from "next/link";
import { Panel } from "@/components/ui";
import { localDate } from "@/lib/engine/activity";
import { DAY_MARK_LABELS } from "@/lib/engine/compliance";
import { addDays } from "@/lib/engine/pmc";
import { PHASE_LABELS, weekStart } from "@/lib/engine/plan";
import { planWeek, weekGlance, type GlanceDay, type Tracking } from "@/lib/engine/week-glance";
import { formatDuration } from "@/lib/format";
import WorkoutProfile from "@/components/workout-profile";
import type { Workout } from "@/lib/engine/workout";
import { complianceDays, plannedOn, type TrainingState } from "@/lib/training";
import type { DayExtra } from "@/lib/extras-data";
import { EXTRA_LABELS } from "@/lib/engine/extras";
import { recordedLabel } from "@/lib/engine/sessions";
import { weekSessions } from "@/lib/engine/sport-plan";
import { sports } from "@/lib/sports";

const TRACKING: Record<Tracking, string> = {
  ahead: "Ahead of plan",
  onTrack: "On track",
  behind: "Behind plan",
  early: "Week just started",
};
const TRACKING_TONE: Record<Tracking, string> = {
  ahead: "bg-pill-positive text-positive",
  onTrack: "bg-pill-positive text-positive",
  behind: "bg-pill-warning text-warning",
  early: "bg-raised text-muted",
};

/**
 * How the week and the plan are coming, at a glance: each day's plan and how it went, stress so far against the
 * plan to date, and the week of the saved plan. Numbers come from the engine (week-glance.ts).
 */
export default function ThisWeek({ state, rideShapes = {}, className, extras }: { state: TrainingState; rideShapes?: Record<string, number[]>; className?: string; extras?: DayExtra[] }) {
  const { today } = state;
  const monday = weekStart(today);
  // Athletes who don't ride: the week is its runs and lifts.
  if (!sports().cycling && extras) return <SessionWeek state={state} extras={extras} className={className} />;
  const glance = weekGlance(complianceDays(state, addDays(monday, -1), addDays(monday, 7)), monday, today);
  const week = state.plan.weeks.find((w) => w.start === monday);
  const plan = state.activePlan;
  const n = plan ? planWeek(plan.start, plan.end, monday) : null;
  const where = [
    n && plan ? `Week ${n.n} of ${n.of}, ${plan.name}` : null,
    week ? (week.recoveryWeek ? "recovery week" : PHASE_LABELS[week.phase].toLowerCase()) : null,
  ].filter(Boolean);

  return (
    <Panel
      title="This week"
      meta={
        <Link href="/plan" className="hover:text-ink">
          {where.length ? where.join(" · ") : "Plan"}
        </Link>
      }
      className={className}
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <p className="num text-2xl font-medium tracking-tight">
            {glance.planned ? glance.tracked : glance.done} <span className="text-sm font-normal text-muted">{glance.planned ? `of ${glance.planned} TSS` : "TSS"}</span>
          </p>
          {glance.planned > 0 && <span className={`rounded px-2 py-0.5 text-xs font-medium ${TRACKING_TONE[glance.tracking]}`}>{TRACKING[glance.tracking]}</span>}
          <span className="text-sm text-muted">
            {glance.sessions > 0
              ? `${glance.sessionsDone} of ${glance.sessions} sessions${glance.plannedToDate ? ` · ${glance.plannedToDate} TSS planned so far` : ""}`
              : "Nothing planned this week"}
          </span>
        </div>
        <ol className="grid grid-cols-7 gap-1.5" aria-label="Days this week">
          {glance.days.map((d) => (
            <DayCell key={d.date} day={d} today={today} extras={(extras ?? []).filter((e) => e.date === d.date)} recorded={(state.otherWorkouts ?? []).filter((r) => localDate(r.startedAt, state.athlete.timezone) === d.date)} shape={rideShapes[d.date] ?? null} ftp={state.athlete.ftp} workout={plannedOn(state, d.date)?.session?.workout ?? null} event={state.plan.weeks.flatMap((w) => w.days).find((p) => p.date === d.date)?.goal?.name ?? null} />
          ))}
        </ol>
        <WeekRuns state={state} monday={monday} />
      </div>
    </Panel>
  );
}

/** The week's runs, lifts, core and yoga, a tile a day, ticked once done. */
function SessionWeek({ state, extras, className }: { state: TrainingState; extras: DayExtra[]; className?: string }) {
  const { today } = state;
  const monday = weekStart(today);
  const count = weekSessions(extras);
  const week = state.plan.weeks.find((w) => w.start === monday);
  return (
    <Panel
      title="This week"
      meta={
        <Link href="/plan" className="hover:text-ink">
          {week ? (week.recoveryWeek ? "Recovery week" : PHASE_LABELS[week.phase]) : "Plan"}
        </Link>
      }
      className={className}
    >
      <div className="space-y-4">
        <p className="text-sm text-muted">{count.planned ? `${count.done} of ${count.planned} sessions` : "Nothing planned this week"}</p>
        <ol className="grid grid-cols-7 gap-1.5" aria-label="Days this week">
          {Array.from({ length: 7 }, (_, i) => addDays(monday, i)).map((date) => {
            const day = extras.filter((e) => e.date === date);
            const letter = new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
            const done = day.length > 0 && day.every((e) => e.done);
            return (
              <li key={date} className="min-w-0 text-center">
                <div className={`text-xs ${date === today ? "font-medium text-ink" : "text-muted"}`}>{date === today ? "Today" : letter}</div>
                <div
                  className={`mt-1 flex ${TILE.box} flex-col justify-center gap-0.5 overflow-hidden rounded-md border px-1 text-[11px] ${done ? "border-accent bg-accent-soft" : day.length ? "border-line bg-ground" : "border-transparent bg-raised"} ${date === today ? "ring-2 ring-accent ring-offset-2 ring-offset-surface" : ""}`}
                >
                  {day.length ? (
                    day.map((e) => (
                      <span key={e.id} className="truncate">
                        {e.done ? "✓ " : ""}
                        {EXTRA_LABELS[e.kind]} {e.minutes}
                      </span>
                    ))
                  ) : (
                    <span className="text-faint">Rest</span>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
        <WeekRuns state={state} monday={monday} />
      </div>
    </Panel>
  );
}

/** The week's runs: they count toward fitness, not toward the plan's stress. */
/** Runs, hikes, swims and other workouts recorded in other apps this week: "1 run, 1 hike · 2:10 · 96 TSS besides your rides". */
function WeekRuns({ state, monday }: { state: TrainingState; monday: string }) {
  const runs = (state.otherWorkouts ?? state.runs).filter((r) => localDate(r.startedAt, state.athlete.timezone) >= monday);
  if (!runs.length) return null;
  const stress = Math.round(runs.reduce((t, r) => t + (r.trainingStress ?? 0), 0));
  const counts = new Map<string, number>();
  for (const r of runs) {
    const label = recordedLabel(r.sport).toLowerCase();
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  const what = [...counts].map(([label, n]) => (n === 1 ? `1 ${label}` : `${n} ${label}s`)).join(", ");
  return (
    <p className="num text-sm text-muted">
      <Link href={runs.length === 1 ? `/rides/${runs[0].id}` : "/progress?tab=rides"} className="text-ink hover:underline hover:underline-offset-2">
        {what}
      </Link>{" "}
      · {formatDuration(runs.reduce((t, r) => t + r.durationSeconds, 0))}
      {stress > 0 && (sports().cycling ? ` · ${stress} TSS besides your rides` : ` · ${stress} TSS`)}
    </p>
  );
}

/** Tile height and the shape inside it, phone then desktop. */
const TILE = { box: "h-11 sm:h-16", graph: 26 };

/** One day: its workout's shape and stress inside the tile, ticked once ridden. */
function DayCell({ day, today, workout, event, shape, ftp, extras, recorded = [] }: { day: GlanceDay; today: string; workout: Workout | null; event: string | null; shape: number[] | null; ftp: number | null; extras: DayExtra[]; recorded?: TrainingState["runs"] }) {
  const isToday = day.date === today;
  const letter = new Date(`${day.date}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
  const rest = day.planned === 0 && day.done === 0 && !event;
  // A ride that made up a moved session counts as ridden too: it's the day the work happened.
  const rode = day.done > 0;
  const ridden = rode && day.mark !== "partial";
  const tone = ridden
    ? "border-accent bg-accent-soft"
    : day.mark === "partial"
      ? "border-accent border-dashed bg-accent-soft"
      : day.mark === "missed"
        ? "border-dashed border-warning"
        : day.mark === "moved"
          ? "border-dashed border-line"
          : rest
            ? "border-transparent bg-raised"
            : "border-line bg-ground";
  const badge = ridden ? "✓" : day.mark === "partial" ? "½" : day.mark === "missed" ? "✕" : day.mark === "moved" ? "→" : null;
  const label = ridden && day.mark === "moved" ? "Ridden (moved here)" : day.mark ? DAY_MARK_LABELS[day.mark] : ridden ? "Ridden" : rest ? "Rest" : `${day.planned} TSS planned`;
  // Show what was ridden once there is something, else what's planned.
  const stress = day.done || day.planned;
  return (
    <li className="min-w-0 text-center" title={`${letter}: ${label}`}>
      <div className={`text-xs ${isToday ? "font-medium text-ink" : "text-muted"}`}>{isToday ? "Today" : letter}</div>
      <div
        className={`relative mt-1 flex ${TILE.box} flex-col overflow-hidden rounded-md border ${tone} ${isToday ? "ring-2 ring-accent ring-offset-2 ring-offset-surface" : ""}`}
      >
        {rest ? (
          <span className="m-auto text-xs text-faint">Rest</span>
        ) : (
          <>
            <div className="relative z-10 flex items-start justify-between px-1.5 pt-1">
              <span className={`num text-xs font-medium sm:text-sm ${day.mark === "missed" ? "text-warning" : "text-ink"}`}>{stress || ""}</span>
              {badge && (
                <span
                  className={`hidden size-4 items-center justify-center rounded-full text-[10px] sm:flex ${ridden ? "bg-accent text-white" : day.mark === "missed" ? "text-warning" : "text-muted"}`}
                  aria-label={label}
                >
                  {badge}
                </span>
              )}
            </div>
            {rode && shape?.length ? (
              <div className="absolute inset-x-0 bottom-0 px-1 pb-1">
                <RideShape watts={shape} ftp={ftp} />
              </div>
            ) : event ? (
              <span className="mt-auto truncate px-1 pb-1.5 text-[11px] text-ink">{event}</span>
            ) : workout ? (
              <div className={`absolute inset-x-0 bottom-0 px-1 pb-1 ${day.mark === "missed" || day.mark === "moved" ? "opacity-40" : ""}`}>
                <WorkoutProfile workout={workout} height={TILE.graph} fit />
              </div>
            ) : (
              <span className="mt-auto pb-1.5 text-[11px] text-muted">{ridden ? "Ride" : ""}</span>
            )}
          </>
        )}
      </div>
      {extras.map((e) => (
        <div key={e.id} className={`mt-0.5 truncate text-[10px] sm:text-[11px] ${e.done ? "text-ink" : "text-faint"}`}>
          {e.done ? "✓" : "+"} {EXTRA_LABELS[e.kind]}
        </div>
      ))}
      {/* Runs, hikes, swims… recorded in other apps, faded. */}
      {recorded.map((r) => (
        <Link key={r.id} href={`/rides/${r.id}`} title="Recorded" className="num mt-0.5 block truncate text-[10px] text-faint hover:text-ink sm:text-[11px]">
          {recordedLabel(r.sport)} {Math.round(r.durationSeconds / 60)}′
        </Link>
      ))}
    </li>
  );
}

/** What was ridden, as a filled power trace on the same scale as a workout's blocks (1.3 × FTP at the top). */
function RideShape({ watts, ftp }: { watts: number[]; ftp: number | null }) {
  const top = (ftp ?? Math.max(...watts)) * 1.3 || 1;
  const h = TILE.graph;
  const w = watts.length;
  const y = (v: number) => h - Math.min(1, v / top) * h;
  const path = `M0 ${h} ` + watts.map((v, i) => `L${i} ${y(v).toFixed(1)} L${i + 1} ${y(v).toFixed(1)}`).join(" ") + ` L${w} ${h} Z`;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="block w-full text-accent" style={{ height: h }} aria-hidden="true">
      <path d={path} fill="currentColor" fillOpacity={0.55} />
    </svg>
  );
}
