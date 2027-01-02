import type { RouteLive } from "@/lib/ride/route-live";
import { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import { segmentRoles } from "@/lib/engine/segment-roles";
import { intervalAt, powerZone, segmentRange, type Interval, type Workout } from "@/lib/engine/workout";
import { describeTarget, formatTime } from "@/lib/format";
import { DIFFICULTIES, DIFFICULTY_LABELS, RPE_LABELS, type Difficulty } from "@/lib/engine/feedback";
import { ERG_MAX, ERG_MIN, ERG_STEP } from "@/lib/ride/erg";
import { EXTEND_KINDS, type ExtendKind } from "@/lib/ride/extend";
import type { RideTotals } from "@/lib/ride/totals";
import type { FieldShown } from "@/lib/ride/fields";
import { fieldKey } from "@/lib/ride/fields";
import { fieldRoom } from "@/lib/ride/field-room";
import { stepsTo } from "@/lib/ride/page-switch";
import { DEFAULT_RIDE_PAGE, pageSlots, type FieldRef, type RidePage } from "@/lib/sdk/layout";
import { ChangeArrow, FieldChart, FieldGrid, FieldValuesCompact, chartOwnsNumber, PageDots, PluginMark, Steady, TONE, hasChart, swipeHandlers, usePageKeys, useWheelSwipe, type Shown, type Tone } from "./field-grid";
import type { FieldLook, FieldValue, RideChart } from "@/lib/sdk/plugin-fields";
import { zoneStyle } from "./blocks";
import WorkoutChart, { liveWindow, type TracePoint } from "./workout-chart";
import { PartsLine } from "./route-card";
import { feelLabel } from "./route-bike";
import ClimbView from "./climb-view";
import { useSettledTap } from "./keep-or-discard";
import { feltLine } from "../ride-survey";

const OverlayRouteMap = lazy(() => import("./overlay-route-map"));

/** Everything the in-ride views show, worked out once per second in RideScreen. */
export interface PlayerData {
  workout: Workout;
  /** What the chart draws, when it differs from `workout`: the part ridden at the intensity it was ridden at. */
  profile?: Workout;
  ftp: number;
  position: number;
  duration: number;
  current: Interval | null;
  upcoming: Interval[];
  intervalCount: number;
  targetWatts: number | null;
  power?: number;
  /** Power over the last 3 seconds while riding, for judging it against the target. */
  powerAverage?: number;
  heartRate?: number;
  cadence?: number;
  trace: TracePoint[];
  running: boolean;
  elapsed: number;
  intensity: number;
  /** Free ERG: no workout, a target in watts you move while riding. */
  erg: { watts: number } | null;
  /** Free ride with another app on the trainer: no targets, ERG, grade or intensity here. */
  appTrainer: boolean;
  /** The trainer follows a virtual route's grade (no workout). */
  virtualRoute?: boolean;
  /** A virtual route ran out of road (finish set to ask): its name and distance, for End, Ride again, Turn around or Free ride. */
  routeEnd?: { name: string; distance: string } | null;
  /** Trainer feel on a virtual route (0.05 to 1), while the trainer follows the road. */
  feel?: number | null;
  /** Free ride after a virtual route's finish: the trainer rides like a road at `grade`. */
  afterRoute?: boolean;
  /** On a virtual route: the part, grade and profile to show. */
  route?: RouteLive;
  /** On a virtual route with a map: the picked parts as [lat, lng] points, for the overlay's map. */
  routePath?: [number, number][] | null;
  /** Free ride: the training app seen open on the computer (Zwift, Rouvy, MyWhoosh), if any. */
  trainerApp?: string | null;
  /** Paused because you stopped pedaling; pedaling again resumes it. */
  autoPaused: boolean;
  /** ERG holds the target; off, the trainer rides like a road at `grade` and targets are a guide. */
  ergOn: boolean;
  /** No trainer connected: the rider follows the targets by hand (a power meter's enough), so no ERG or grade. */
  noTrainer?: boolean;
  grade: number;
  /** The interval under way is a sprint: no watts to hold, go as hard as you like. */
  allOut: boolean;
  /** Set while ERG has let go for a sprint: the trainer rides like a road at this grade. */
  sprintGrade: number | null;
  /** The interval under way is a free ride: no target, the trainer rides like a road at `grade`. */
  freeRide: boolean;
  /** The workout ran to its end: offer to extend it. */
  finished: boolean;
  /** Pedaling starts the ride by itself. */
  autoStart: boolean;
  /** Seconds until pedaling starts the ride, while it counts down. */
  startIn: number | null;
  /**
   * What Extend adds: a free ride, an ERG hold at `watts` or the workout block named `block`, for
   * `minutes` (a block's at least as long as its main set).
   */
  extend: { kind: ExtendKind; minutes: number; watts: number; block: string };
  /** An ERG hold added at the end is under way: − and + move its watts. */
  holding: boolean;
  /** The ride so far: averages and TSS. */
  totals: RideTotals;
  /** End was pressed: the ride is over. */
  ended: boolean;
  /** After End: "ask" until the rider saves or discards it (onSave, onDiscard), then where that got to. Null when there's nothing to keep. */
  keep?: "ask" | "saving" | "saved" | "discarded" | null;
  /** How the ride felt, as answered so far at its end (onFelt). */
  felt?: { difficulty: Difficulty | null; rpe: number | null; note: string };
  /** Adaptive workouts (an experiment): null when it doesn't apply to this ride; `on` is this ride's switch. */
  adaptive: { on: boolean } | null;
  /** A change adaptive workouts just made (an ease, with Undo) or suggests (a bump). */
  adapt: AdaptNotice | null;
  /** The ride's data field pages and what each field shows now. */
  fields: RideFields;
}

/**
 * The rider's field pages for this ride (workout or free ride) and the overlay's, the page on
 * screen (the overlay shows the same page number, wrapped to its own count), and each field's
 * value keyed by fieldKey(). Values are worked out in RideScreen so the overlay and phone only draw.
 */
export interface RideFields {
  pages: RidePage[];
  overlay: RidePage[];
  page: number;
  values: Record<string, FieldShown>;
}

/** An adaptive change on screen: an ease already made (Undo for `undoIn` seconds) or a bump to say yes or no to. */
export interface AdaptNotice {
  kind: "ease" | "bump";
  percent: number;
  /** The next changed rep's watts, after and before. */
  watts: number;
  was: number;
  /** How many reps it changes. */
  reps: number;
  reasons: string[];
  undoIn: number | null;
}

export interface PlayerControls {
  onPlayPause: () => void;
  onSkip: () => void;
  /** Back to the start of the previous interval. */
  onBack: () => void;
  onIntensity: (delta: number) => void;
  /** Sets the free ERG target. */
  onErg: (watts: number) => void;
  onErgMode: (on: boolean) => void;
  onGrade: (delta: number) => void;
  /** At the end: add a block of the chosen minutes at the extend watts, and ride on. */
  onExtend: () => void;
  /** Stops the ride, closes the overlay and asks whether to save or discard it. */
  onEnd: () => void;
  /** After End: how it felt, saved with the ride. */
  onFelt: (difficulty: Difficulty | null, rpe: number | null) => void;
  /** After End: a note on the ride. Only where the ride runs, not over a link. */
  onNote?: (note: string) => void;
  /** After Save, in the overlay: opens the ride in Lactic, or just closes the overlay. */
  onSeeRide: () => void;
  onDone: () => void;
  /** After End: saves the ride. */
  onSave: () => void;
  /** After End: throws the ride away. */
  onDiscard: () => void;
  onExtendMinutes: (minutes: number) => void;
  onExtendWatts: (watts: number) => void;
  onExtendKind: (kind: ExtendKind) => void;
  /** Steps through the workout blocks on offer. */
  onExtendBlock: (step: 1 | -1) => void;
  /** Moves an ERG hold's watts by `delta` steps while riding it. */
  onHold: (delta: number) => void;
  /** Adaptive workouts: undo an ease, say yes or no to a bump, and switch it for this ride. */
  onAdaptUndo: () => void;
  onAdaptYes: () => void;
  onAdaptNo: () => void;
  onAdaptive: (on: boolean) => void;
  /** Next or previous ride page. */
  onPage: (step: 1 | -1) => void;
  /** At a virtual route's finish: ride the road again, turn around and ride it back, or carry on as a free ride. */
  onRouteAgain: () => void;
  onRouteTurn: () => void;
  onRouteFree: () => void;
  /** Trainer feel on a virtual route, by `delta` (0.05 steps). */
  onFeel: (delta: number) => void;
  canPlay: boolean;
  /** Why play is off, for its tooltip. */
  playNeeds?: string;
}

/** The notice's headline, e.g. "Next 2 reps eased to 240 W (−4%)". */
export function adaptTitle(a: AdaptNotice): string {
  const which = a.reps === 1 ? "Next rep" : `Next ${a.reps} reps`;
  return a.kind === "ease" ? `${which} eased to ${a.watts} W (−${a.percent}%)` : `${which} look easy for you: ${a.watts} W (+${a.percent}%)?`;
}

/**
 * Adaptive workouts' notice on the page and the phone: what changed and why, with Undo for an ease,
 * or yes and no for a harder suggestion (no answer keeps the plan).
 */
export function AdaptBanner({ data, controls }: { data: PlayerData; controls: PlayerControls }) {
  const a = data.adapt;
  if (!a) return null;
  const btn = "inline-flex h-11 items-center justify-center rounded-lg px-4 text-[15px] font-medium transition-opacity hover:opacity-85";
  return (
    <div role="status" className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-lg border border-line bg-raised px-4 py-3">
      <span aria-hidden className={`flex size-8 shrink-0 items-center justify-center rounded-md text-lg font-semibold ${a.kind === "ease" ? "bg-pill-warning text-warning" : "bg-primary text-on-primary"}`}>
        {a.kind === "ease" ? "↓" : "↑"}
      </span>
      <div className="min-w-0 flex-1 basis-60">
        <div className="num font-medium">{adaptTitle(a)}</div>
        <div className="text-sm text-muted">{a.reasons[0]}{a.kind === "bump" && " No answer keeps the plan."}</div>
      </div>
      {a.kind === "ease" ? (
        <button className={`${btn} bg-primary text-on-primary`} onClick={() => controls.onAdaptUndo()}>
          Undo{a.undoIn !== null && <span className="num ml-2 opacity-70">{a.undoIn}</span>}
        </button>
      ) : (
        <div className="flex gap-2">
          <button className={`${btn} bg-primary text-on-primary`} onClick={() => controls.onAdaptYes()}>
            Harder
          </button>
          <button className={`${btn} bg-active text-ink`} onClick={() => controls.onAdaptNo()}>
            Keep {a.was} W
          </button>
        </div>
      )}
    </div>
  );
}

/** Adaptive workouts on or off for this ride. */
export function AdaptiveSwitch({ on, onChange, className }: { on: boolean; onChange: (on: boolean) => void; className: string }) {
  return (
    <button
      role="switch"
      aria-checked={on}
      onClick={() => onChange(!on)}
      title={on ? "Adaptive on: eases later reps when you're struggling, asks before harder. Turn it off for this ride." : "Adaptive off for this ride"}
      className={className}
    >
      Adaptive
      <span className={`relative inline-block h-[1.2em] w-[2.1em] rounded-full transition-colors ${on ? "bg-primary" : "bg-active"}`}>
        <span className={`absolute top-[0.15em] size-[0.9em] rounded-full transition-all ${on ? "left-[1.05em] bg-on-primary" : "left-[0.15em] bg-muted"}`} />
      </span>
    </button>
  );
}

export { describeTarget, formatTime };

/** The Target figure: watts, "All out" in a sprint, "Free" in free ride. */
export const targetShown = (data: PlayerData) => data.targetWatts ?? (data.allOut ? "All out" : data.current ? "Free" : undefined);

export function zoneOf(interval: Interval | null) {
  const range = interval && segmentRange(interval.segment);
  return range ? powerZone((range.low + range.high) / 2) : null;
}


/**
 * Power against target, from the same reading the Power field shows, so the number and its
 * "W under" never disagree: within 5% is on target (green), under is amber, over is red, each with
 * a word.
 */
export function powerVsTarget(data: Pick<PlayerData, "power" | "targetWatts" | "running">): { tone: Tone; text: string } | null {
  const power = data.power;
  const target = data.targetWatts;
  if (power === undefined || target === null || target === 0 || !data.running) return null;
  const ratio = power / target;
  if (ratio < 0.95) return { tone: "warning", text: `${Math.round(target - power)} W under` };
  if (ratio > 1.05) return { tone: "negative", text: `${Math.round(power - target)} W over` };
  return { tone: "positive", text: "On target" };
}

/**
 * The workout chart on the page. Hovering it shows that interval: its target, when it starts, and
 * what you rode in it so far.
 */
function HoverChart({ data }: { data: PlayerData }) {
  const [hover, setHover] = useState<number | null>(null);
  const { ftp } = data;
  const roles = useMemo(() => segmentRoles(data.workout), [data.workout]);
  // A free ride has nothing ahead to show: its chart is the ride so far.
  const live = !!data.erg || data.appTrainer;
  const to = live ? liveWindow(data.position).to : data.duration;
  const at = hover === null ? null : hover * to;
  const interval = at === null ? null : intervalAt(data.workout, at);
  const range = interval && segmentRange(interval.segment);
  const ridden = interval ? data.trace.filter(([p]) => p > interval.start && p <= interval.end) : [];
  const mean = (values: number[]) => (values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : null);
  const avgPower = mean(ridden.map(([, w]) => w));
  const avgHr = mean(ridden.map(([, , h]) => h).filter((h) => h > 0));
  const percent = range && ftp > 0 ? (range.low === range.high ? `${Math.round(range.low * 100)}%` : `${Math.round(range.low * 100)}-${Math.round(range.high * 100)}%`) : null;
  const when = !interval
    ? ""
    : data.position >= interval.end
      ? `Done at ${formatTime(interval.end)}`
      : data.position >= interval.start
        ? `Now · ${formatTime(interval.end - data.position)} left`
        : `Starts at ${formatTime(interval.start)} · in ${formatTime(interval.start - data.position)}`;

  return (
    <div
      className="relative"
      onMouseMove={(e) => {
        const box = e.currentTarget.getBoundingClientRect();
        setHover(Math.min(Math.max((e.clientX - box.left) / box.width, 0), 0.9999));
      }}
      onMouseLeave={() => setHover(null)}
    >
      <WorkoutChart
        workout={data.workout}
        profile={data.profile}
        ftp={ftp}
        position={data.position}
        trace={data.trace}
        to={to}
        live={live}
        highlight={interval?.index}
        className="h-44 w-full text-ink sm:h-52"
      />
      {interval && hover !== null && !data.appTrainer && (
        <div
          role="tooltip"
          className="pointer-events-none absolute top-2 z-10 w-max max-w-72 -translate-x-1/2 space-y-1 rounded-md border border-line bg-raised px-3 py-2 text-sm shadow-lg"
          style={{ left: `${Math.min(Math.max(hover * 100, 14), 86)}%` }}
        >
          {!data.erg && (
            <div className="text-muted">
              {roles[interval.index]} · interval {interval.index + 1} of {data.intervalCount}
            </div>
          )}
          <div className="num flex items-center gap-2 font-medium">
            <ZoneDot zone={zoneOf(interval)} />
            {formatTime(interval.end - interval.start)} at {describeTarget(interval, ftp)}
          </div>
          {percent && range && (
            <div className="num text-muted">
              {percent} FTP · zone {powerZone((range.low + range.high) / 2)}
            </div>
          )}
          <div className="num text-muted">{when}</div>
          {avgPower !== null && (
            <div className="num text-muted">
              Ridden: {avgPower} W avg{avgHr !== null && ` · ${avgHr} bpm`}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const Key = ({ color, children }: { color: string; children: React.ReactNode }) => (
  <span className="inline-flex items-center gap-2">
    <span className="inline-block h-0.5 w-4 rounded-full" style={{ background: color }} />
    {children}
  </span>
);

export const ZoneDot = ({ zone }: { zone: number | null }) => (
  <span className="inline-block size-2.5 shrink-0 rounded-sm" style={{ background: zone ? `var(--zone-${zone})` : "var(--zone-free)" }} />
);

/** Time left in the interval, or ride time in free ERG. */
export const intervalTime = (data: PlayerData) =>
  data.erg || data.appTrainer || data.virtualRoute ? formatTime(data.elapsed) : data.current ? formatTime(data.current.end - data.position) : undefined;
export const intervalLabel = (data: PlayerData, short = false) =>
  data.erg || data.appTrainer || data.virtualRoute
    ? "Ride time"
    : data.current
      ? short
        ? `Interval ${data.current.index + 1}/${data.intervalCount}`
        : `Interval ${data.current.index + 1} of ${data.intervalCount}`
      : data.position > 0
        ? "Done"
        : "Interval";
/**
 * What a field shows now. The interval clock, power and target read the ride directly (they carry
 * the interval's name, the over/under word and colour, "All out" and "Free"); every other field's
 * value was worked out in RideScreen (lib/ride/fields.ts).
 */
export function shownField(ref: FieldRef, data: PlayerData, short = false): Shown {
  if ("metric" in ref) {
    if (ref.metric === "interval.left") return { label: intervalLabel(data, short), value: intervalTime(data), unit: !data.erg && data.current ? "left" : "" };
    if (ref.metric === "power") {
      const off = powerVsTarget(data);
      return { label: "Power", value: data.power, unit: "W", sub: off?.text ?? null, tone: off?.tone };
    }
    if (ref.metric === "power.target") return { label: "Target", value: targetShown(data), unit: data.targetWatts !== null ? "W" : "" };
  }
  const f = data.fields.values[fieldKey(ref)];
  if (!f) return { label: "metric" in ref ? ref.metric : ref.custom.label, value: undefined, unit: "" };
  return { label: f.label, value: f.value ?? undefined, unit: f.unit, reason: f.reason, ...(f.sub ? { sub: f.sub } : {}), ...(f.tone ? { tone: f.tone } : {}), ...(f.plugin ? { plugin: true } : {}), ...(f.chart ? { chart: f.chart } : {}), ...(f.values ? { values: f.values } : {}), ...(f.look ? { look: f.look } : {}), ...(f.showUnit ? { showUnit: true } : {}) };
}

/**
 * The ride's fields, or the standard page when the computer sending them is an older version
 * without layouts (its interval, power and target still show; the rest show "–").
 */
export const fieldsOf = (data: PlayerData): RideFields =>
  data.fields?.pages?.length ? data.fields : { pages: [DEFAULT_RIDE_PAGE], overlay: [DEFAULT_RIDE_PAGE], page: 0, values: {} };

/** A page's fields, one per slot (undefined for an empty slot). */
export const pageShown = (page: RidePage, data: PlayerData, short = false): (Shown | undefined)[] =>
  Array.from({ length: pageSlots(page) }, (_, i) => {
    const ref = page.fields[i];
    if (!ref) return undefined;
    const f = { ...shownField(ref, data, short), room: fieldRoom(ref, { workout: data.workout, duration: data.duration, open: !!data.erg || data.appTrainer || !!data.virtualRoute }) };
    return ref.wide ? { ...f, wide: true } : f;
  });

/** Free ride with another app: who has the trainer, by name when a known training app is open. */
export const trainerOwner = (data: PlayerData) => data.virtualRoute ? "The trainer follows the route" : `${data.trainerApp ?? "Another app"} controls the trainer`;

/** The page on screen, wrapped to the set's page count (the overlay's set may have fewer pages). */
export const pageOf = (pages: RidePage[], page: number): RidePage => pages[((page % pages.length) + pages.length) % pages.length];

/**
 * The large view on the Ride page, read from the saddle a metre or more away. Like the overlay:
 * this interval on the left, the workout in the middle, the ride so far on the right.
 */
export function PlayerView({
  data,
  controls,
  extra,
  dock,
  tools,
}: {
  data: PlayerData;
  controls: PlayerControls;
  extra?: React.ReactNode;
  dock?: React.ReactNode;
  /** Buttons for the screen itself (overlay, fields), beside the ride's time. */
  tools?: React.ReactNode;
}) {
  // On a phone, once a ride is under way its controls dock above the tab bar, so they're never a scroll away.
  const docked = isDocked(data);
  const fields = fieldsOf(data);
  const page = pageOf(fields.pages, fields.page);
  const { erg } = data;
  // A workout's next intervals run in a row under the controls, so neither leaves the other half empty.
  const upNext = !erg && !data.ended && !data.finished && !data.virtualRoute && !data.appTrainer;
  const wheel = useWheelSwipe(fields.pages.length > 1 ? controls.onPage : undefined);
  return (
    <section aria-label="Workout" className="space-y-6 rounded-lg border border-line bg-surface p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <h2 className="text-xl font-semibold tracking-tight">{data.workout.name}</h2>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <span className="num text-[15px] text-muted">
          {data.ended
            ? `Ride ended · ${formatTime(data.elapsed)}`
            : data.virtualRoute
              ? "Virtual route"
              : erg
              ? data.ergOn
                ? "Holds the target until you move it"
                : `Shift to set your effort · ${data.grade}% grade`
              : data.appTrainer
                ? trainerOwner(data)
                : `${formatTime(data.position)} of ${formatTime(data.duration)}`}
          {!erg && !data.ended && data.intensity !== 100 && ` · ${data.intensity}% intensity`}
          {!data.ended &&
            !data.appTrainer &&
            !data.virtualRoute &&
            !erg &&
            !data.noTrainer &&
            (data.sprintGrade !== null
              ? ` · Sprint: ERG off, ${data.sprintGrade}% grade`
              : !data.ergOn
                ? ` · ERG off, ${data.grade}% grade`
                : data.freeRide && ` · Free ride: ERG off, ${data.grade}% grade`)}
          {data.startIn !== null && <span className="text-warning"> · Starting in {data.startIn}</span>}
          {data.autoPaused && <span className="text-warning"> · Paused. Pedal to resume</span>}
        </span>
        {tools && <div className="flex items-center gap-1.5 border-line empty:hidden sm:border-l sm:pl-5">{tools}</div>}
        </div>
      </div>

      <AdaptBanner data={data} controls={controls} />

      <div className="space-y-5" {...swipeHandlers(fields.pages.length > 1 ? controls.onPage : undefined)} {...wheel}>
        <FieldGrid
          template={page.template}
          shown={pageShown(page, { ...data, fields })}
          slots={pageSlots(page)}
          chart={
            <div className="min-w-0 space-y-2">
              <HoverChart data={data} />
              <p className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted">
                <Key color="var(--trace)">Power</Key>
                <Key color="var(--trace-hr)">Heart rate</Key>
                <Key color="var(--trace-cadence)">Cadence</Key>
              </p>
            </div>
          }
        />
        <PageDots names={fields.pages.map((p) => p.name)} page={fields.pages.indexOf(page)} onPage={controls.onPage} />
      </div>

      <div className={upNext ? "flex flex-col gap-6 md:flex-col-reverse" : "grid gap-6 md:grid-cols-2"}>
        {erg && !data.ended && !data.ergOn ? (
          <GradeAdjuster grade={data.grade} onGrade={controls.onGrade} />
        ) : erg && !data.ended ? (
          <ErgAdjuster watts={erg.watts} ftp={data.ftp} onErg={controls.onErg} />
        ) : data.finished ? (
          <ExtendOrEnd data={data} controls={controls} />
        ) : data.ended ? (
          <div />
        ) : data.virtualRoute ? (
          <p className="text-[15px] text-muted">The trainer follows the route&apos;s grade.</p>
        ) : data.appTrainer ? (
          <p className="text-[15px] text-muted">Lactic reads your sensors and records the ride.</p>
        ) : (
          <UpNext data={data} />
        )}
        <div className="space-y-4">
          <div className={docked ? "max-md:hidden" : undefined}>
            <PageControls data={data} controls={controls} row={upNext} />
          </div>
          {extra}
        </div>
      </div>
      {docked && (
        <div
          aria-label="Ride controls"
          className="fixed inset-x-0 z-20 border-t border-line bg-surface px-4 py-3 md:hidden"
          style={{ bottom: "calc(3.5rem + env(safe-area-inset-bottom, 0px))" }}
        >
          <div className="mx-auto max-w-md space-y-3">
            <PageControls data={data} controls={controls} />
            {dock}
          </div>
        </div>
      )}
    </section>
  );
}

/** Whether a phone docks the ride controls over the foot of the page. */
export function isDocked(data: Pick<PlayerData, "elapsed" | "ended" | "finished">): boolean {
  return data.elapsed > 0 && !data.ended && !data.finished;
}

/** The current interval and the next few: a list on a phone, one row of columns on a computer. */
function UpNext({ data }: { data: PlayerData }) {
  const { current, ftp } = data;
  return (
    <div className="num grid gap-x-5 text-[15px] md:auto-cols-fr md:grid-flow-col">
      <div className="pb-3 md:border-t-2 md:border-ink md:pt-2 md:pb-0">
        <h3 className="mb-0.5 text-sm text-muted">Now</h3>
        {current ? (
          <p className="flex items-center gap-2 font-medium">
            <ZoneDot zone={zoneOf(current)} />
            {formatTime(current.end - current.start)} at {describeTarget(current, ftp)}
          </p>
        ) : (
          <p className="text-muted">{data.position > 0 ? "Workout complete." : "Not started."}</p>
        )}
      </div>
      {data.upcoming.length ? (
        data.upcoming.map((i) => (
          <div key={i.index} className="flex items-center gap-3 border-t border-line py-2 md:flex-col-reverse md:items-start md:justify-end md:gap-0.5 md:pb-0">
            <p className="flex items-center gap-2">
              <ZoneDot zone={zoneOf(i)} />
              {formatTime(i.end - i.start)} at {describeTarget(i, ftp)}
            </p>
            <span className="ml-auto text-sm text-muted md:ml-0">in {formatTime(i.start - data.position)}</span>
          </div>
        ))
      ) : (
        <p className="border-t border-line pt-2 text-muted">Nothing after this.</p>
      )}
    </div>
  );
}

/** At the workout's end: extend it with a free ride, an ERG hold or a workout block, or end the ride. */
export function ExtendOrEnd({ data, controls }: { data: PlayerData; controls: PlayerControls }) {
  const { ftp, extend } = data;
  const fraction = ftp > 0 ? extend.watts / ftp : null;
  const step = "inline-flex size-10 items-center justify-center rounded-md text-lg text-ink transition-colors hover:bg-active";
  return (
    <div className="space-y-4">
      <div>
        <h3 className="mb-1 text-sm text-muted">Workout complete</h3>
        <p className="text-lg">Keep riding a few more minutes, or end the ride.</p>
      </div>
      <KindPicker kind={extend.kind} onKind={controls.onExtendKind} className="h-11 px-4 text-[15px]" />
      <div className="flex flex-wrap items-center gap-2">
        <MinutesStepper minutes={extend.minutes} onMinutes={controls.onExtendMinutes} />
        {extend.kind === "erg" && (
          <>
            <Stepper
              label="At"
              value={`${extend.watts} W`}
              onDown={() => controls.onExtendWatts(extend.watts - ERG_STEP)}
              onUp={() => controls.onExtendWatts(extend.watts + ERG_STEP)}
              downLabel={`Down ${ERG_STEP} W`}
              upLabel={`Up ${ERG_STEP} W`}
            />
            {fraction !== null && (
              <span className="num inline-flex items-center gap-2 text-[15px] text-muted">
                <ZoneDot zone={powerZone(fraction)} />
                {Math.round(fraction * 100)}% FTP · − and + move it as you ride
              </span>
            )}
          </>
        )}
        {extend.kind === "block" && (
          <div className="flex min-w-0 items-center gap-1 rounded-lg bg-raised py-1 pl-1 pr-1">
            <button className={step} onClick={() => controls.onExtendBlock(-1)} aria-label="Previous block" title="Previous block">
              <Chevron left />
            </button>
            <span className="min-w-0 truncate px-1 text-center text-[15px]">{extend.block}</span>
            <button className={step} onClick={() => controls.onExtendBlock(1)} aria-label="Next block" title="Next block">
              <Chevron />
            </button>
          </div>
        )}
        {extend.kind === "freeRide" && <span className="text-[15px] text-muted">No ERG: the trainer rides like a road, and − and + set the grade.</span>}
      </div>
      <div className="flex gap-2">
        <button
          className="inline-flex h-14 flex-1 items-center justify-center rounded-lg bg-primary px-4 text-lg font-medium text-on-primary transition-opacity hover:opacity-85 disabled:opacity-50"
          disabled={!controls.canPlay}
          onClick={() => controls.onExtend()}
        >
          Extend {extend.minutes} min
        </button>
        <button
          className="inline-flex h-14 flex-1 items-center justify-center rounded-lg bg-raised px-4 text-lg font-medium text-ink transition-colors hover:bg-active"
          onClick={() => controls.onEnd()}
        >
          End ride
        </button>
      </div>
    </div>
  );
}

/** Free ride, ERG hold or workout block, as a row of choices. */
function KindPicker({ kind, onKind, className, wrapClassName = "" }: { kind: ExtendKind; onKind: (kind: ExtendKind) => void; className: string; wrapClassName?: string }) {
  return (
    <div role="radiogroup" aria-label="Extend with" className={`flex gap-1 rounded-lg bg-raised p-1 ${wrapClassName}`}>
      {EXTEND_KINDS.map((k) => (
        <button
          key={k.kind}
          role="radio"
          aria-checked={kind === k.kind}
          onClick={() => onKind(k.kind)}
          className={`inline-flex flex-1 items-center justify-center whitespace-nowrap rounded-md transition-colors ${className} ${kind === k.kind ? "bg-primary font-medium text-on-primary" : "text-muted hover:bg-active hover:text-ink"}`}
        >
          {k.label}
        </button>
      ))}
    </div>
  );
}

const Chevron = ({ left, className = "size-4" }: { left?: boolean; className?: string }) => (
  <svg viewBox="0 0 24 24" aria-hidden className={className} fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round">
    <path d={left ? "M15 5l-7 7 7 7" : "M9 5l7 7-7 7"} />
  </svg>
);

/** Minutes to extend by: − and + a minute at a time, or type any number. */
function MinutesStepper({ minutes, onMinutes }: { minutes: number; onMinutes: (minutes: number) => void }) {
  const step = "inline-flex size-10 items-center justify-center rounded-md text-lg text-ink transition-colors hover:bg-active";
  return (
    <div className="flex items-center gap-1 rounded-lg bg-raised py-1 pl-3 pr-1">
      <span className="mr-1 text-sm text-muted">Extend by</span>
      <button className={step} onClick={() => onMinutes(minutes - 1)} aria-label="A minute less" title="A minute less">
        <Icon d={ICON_MINUS} className="size-4" />
      </button>
      <label className="flex items-baseline gap-1">
        <input
          type="number"
          min={1}
          value={minutes}
          onChange={(e) => e.target.value !== "" && onMinutes(Number(e.target.value))}
          aria-label="Minutes to extend by"
          className="num w-12 rounded bg-transparent text-center text-[15px] [appearance:textfield] focus:bg-active focus:outline-none [&::-webkit-inner-spin-button]:appearance-none"
        />
        <span className="text-sm text-muted">min</span>
      </label>
      <button className={step} onClick={() => onMinutes(minutes + 1)} aria-label="A minute more" title="A minute more">
        <Icon d={ICON_PLUS} className="size-4" />
      </button>
    </div>
  );
}

const JUMPS = [-25, -10, 10, 25];

/** Free ERG's target: where it sits against FTP, a slider and bigger steps than the −/+ buttons. */
function ErgAdjuster({ watts, ftp, onErg }: { watts: number; ftp: number; onErg: (watts: number) => void }) {
  const fraction = ftp > 0 ? watts / ftp : null;
  return (
    <div className="space-y-4">
      <div>
        <h3 className="mb-2 text-sm text-muted">ERG target</h3>
        <p className="num flex items-center gap-2 text-lg">
          <ZoneDot zone={fraction === null ? null : powerZone(fraction)} />
          {watts} W
          {fraction !== null && (
            <span className="text-muted">
              · {Math.round(fraction * 100)}% FTP · zone {powerZone(fraction)}
            </span>
          )}
        </p>
      </div>
      <input
        type="range"
        min={ERG_MIN}
        max={ergSliderMax(ftp)}
        step={ERG_STEP}
        value={watts}
        onChange={(e) => onErg(Number(e.target.value))}
        aria-label="ERG target"
        className="w-full accent-[var(--accent)]"
      />
      <div className="flex flex-wrap gap-2">
        {JUMPS.map((j) => (
          <button
            key={j}
            onClick={() => onErg(watts + j)}
            className="num inline-flex h-11 min-w-16 items-center justify-center rounded-md bg-raised px-4 text-[15px] text-ink transition-colors hover:bg-active"
          >
            {j > 0 ? `+${j}` : `−${-j}`} W
          </button>
        ))}
      </div>
    </div>
  );
}

const GRADE_JUMPS = [-2, -1, 1, 2];

/** Free ride with ERG off: the road's grade, which you ride by shifting. */
function GradeAdjuster({ grade, onGrade }: { grade: number; onGrade: (delta: number) => void }) {
  return (
    <div className="space-y-4">
      <div>
        <h3 className="mb-2 text-sm text-muted">Grade</h3>
        <p className="num text-lg">
          {grade}% <span className="text-muted">· shift to set your effort</span>
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {GRADE_JUMPS.map((j) => (
          <button
            key={j}
            onClick={() => onGrade(j)}
            aria-label={j > 0 ? `Grade up ${j}%` : `Grade down ${-j}%`}
            className="num inline-flex h-11 min-w-16 items-center justify-center rounded-md bg-raised px-4 text-[15px] text-ink transition-colors hover:bg-active"
          >
            {j > 0 ? `+${j}` : `−${-j}`}%
          </button>
        ))}
      </div>
    </div>
  );
}

/** Top of the ERG slider: well past VO2 max, and never under 500 W. */
export const ergSliderMax = (ftp: number) => Math.min(ERG_MAX, Math.max(500, Math.round((ftp * 1.6) / 50) * 50));

export const Icon = ({ d, className = "size-5" }: { d: string; className?: string }) => (
  <svg viewBox="0 0 24 24" aria-hidden className={className} fill="currentColor">
    <path d={d} />
  </svg>
);
export const ICON_BACK = "M6 6h2v12H6zM9.5 12 18 6v12z";
export const ICON_SKIP = "M16 6h2v12h-2zM6 18l8.5-6L6 6z";
// Arrows out to the corners (bigger) and in from them (smaller), as for a window or full screen.
const ICON_GROW = "M14 4h6v6M20 4l-6 6M10 20H4v-6M4 20l6-6";
const ICON_SHRINK = "M20 10h-6V4M14 10l6-6M4 14h6v6M10 14l-6 6";
const StrokeIcon = ({ d, className = "size-[clamp(14px,6vh,24px)]" }: { d: string; className?: string }) => (
  <svg viewBox="0 0 24 24" aria-hidden className={className} fill="none" stroke="currentColor" strokeWidth={2.25} strokeLinecap="round" strokeLinejoin="round">
    <path d={d} />
  </svg>
);
export const ICON_PLAY = "M8 5v14l11-7z";
export const ICON_PAUSE = "M6 5h4v14H6zM14 5h4v14h-4z";
export const ICON_STOP = "M6 6h12v12H6z";

/**
 * Paused partway through a ride, by hand or because you stopped pedaling: the controls offer
 * Resume and End side by side, so ending is one tap away (no confirm, since the ride isn't moving).
 */
export const pausedMidRide = (data: PlayerData) => !data.running && data.elapsed > 0 && !data.finished && !data.ended && data.startIn === null;
export const ICON_MINUS = "M5 10.5h14v3H5z";
export const ICON_PLUS = "M10.5 5h3v5.5H19v3h-5.5V19h-3v-5.5H5v-3h5.5z";

/** What the play button does now, for its icon and its label for screen readers and hover. */
export const playLabel = (data: PlayerData) =>
  data.running ? "Pause" : data.elapsed > 0 ? "Resume" : data.startIn !== null ? `Starting in ${data.startIn}` : data.erg || data.appTrainer || data.virtualRoute ? "Start ride" : "Start workout";

/** A − value + group with its name, for intensity, grade and the ERG target. */
export function Stepper({ label, value, onDown, onUp, downLabel, upLabel }: { label: string; value: string; onDown: () => void; onUp: () => void; downLabel: string; upLabel: string }) {
  const step = "inline-flex size-10 items-center justify-center rounded-md text-lg text-ink transition-colors hover:bg-active max-sm:w-9";
  return (
    <div className="flex items-center gap-1 rounded-lg max-sm:gap-0 bg-raised py-1 pl-3 pr-1 hc:outline hc:outline-1 hc:outline-line">
      <span className="mr-1 text-sm text-muted">{label}</span>
      <button className={step} onClick={onDown} aria-label={downLabel} title={downLabel}>
        <Icon d={ICON_MINUS} className="size-4" />
      </button>
      <span className="num w-14 max-sm:w-12 text-center text-[15px]">{value}</span>
      <button className={step} onClick={onUp} aria-label={upLabel} title={upLabel}>
        <Icon d={ICON_PLUS} className="size-4" />
      </button>
    </div>
  );
}

/**
 * The page's controls, in two rows: Back, Start/Pause and Skip together, big enough for a sweaty
 * hand; then what you adjust while riding (intensity, ERG, grade).
 */
function PageControls({ data, controls, intensityStep = 1, row = false }: { data: PlayerData; controls: PlayerControls; intensityStep?: number; /** Everything on one line, when it has the full width. */ row?: boolean }) {
  if (data.finished || data.ended) return null;
  const side =
    "inline-flex size-14 shrink-0 items-center justify-center rounded-lg bg-raised text-ink transition-colors hover:bg-active disabled:opacity-40";
  // A free ride's grade sits beside the ride, where its ERG target would be.
  const showGrade = !data.erg && !data.noTrainer && (!data.ergOn || data.sprintGrade !== null || data.freeRide);
  /** No workout: no intervals to step through. */
  const noWorkout = !!data.erg || data.appTrainer || !!data.virtualRoute;
  const paused = pausedMidRide(data);
  return (
    <div className={row ? "space-y-3 md:flex md:items-center md:gap-3 md:space-y-0" : "space-y-3"}>
      <div className={`flex items-center gap-2 ${row ? "md:min-w-0 md:flex-1" : ""}`}>
        {!noWorkout && (
          <button className={side} disabled={data.position <= 0} onClick={() => controls.onBack()} aria-label="Back" title="Back to the previous interval">
            <Icon d={ICON_BACK} />
          </button>
        )}
        <button
          className="inline-flex h-14 min-w-0 flex-1 items-center justify-center rounded-lg bg-primary text-lg font-medium text-on-primary transition-opacity hover:opacity-85 disabled:opacity-50"
          data-start
          disabled={!controls.canPlay}
          onClick={() => controls.onPlayPause()}
          aria-label={playLabel(data)}
          title={!controls.canPlay ? (controls.playNeeds ?? "Connect the trainer first") : data.autoStart && data.elapsed === 0 ? `${playLabel(data)}, or just start pedaling` : playLabel(data)}
        >
          <span className="inline-flex items-center gap-2">
            <Icon d={data.running ? ICON_PAUSE : ICON_PLAY} className="size-7" />
            {data.startIn !== null && <span className="num">{data.startIn}</span>}
            {paused && "Resume"}
          </span>
        </button>
        {paused && (
          <button
            className="inline-flex h-14 min-w-0 flex-1 items-center justify-center gap-2 rounded-lg bg-raised text-lg font-medium text-ink transition-colors hover:bg-active hc:outline hc:outline-1 hc:outline-line"
            onClick={() => controls.onEnd()}
            title="End the ride"
          >
            <Icon d={ICON_STOP} className="size-6" />
            End ride
          </button>
        )}
        {!noWorkout && (
          <button className={side} disabled={!data.current} onClick={() => controls.onSkip()} aria-label="Skip" title="Skip to the next interval">
            <Icon d={ICON_SKIP} />
          </button>
        )}
      </div>
      {(!noWorkout || data.erg) && (
        <div className="flex flex-wrap items-center gap-2">
          {data.erg ? null : data.holding ? (
            <Stepper
              label="Hold"
              value={`${data.targetWatts ?? "–"} W`}
              onDown={() => controls.onHold(-1)}
              onUp={() => controls.onHold(1)}
              downLabel={`Down ${ERG_STEP} W`}
              upLabel={`Up ${ERG_STEP} W`}
            />
          ) : (
            <Stepper
              label="Intensity"
              value={`${data.intensity}%`}
              onDown={() => controls.onIntensity(-intensityStep)}
              onUp={() => controls.onIntensity(intensityStep)}
              downLabel={`Easier by ${intensityStep}%`}
              upLabel={`Harder by ${intensityStep}%`}
            />
          )}
          {!data.noTrainer && (
          <button
            role="switch"
            aria-checked={data.ergOn}
            onClick={() => controls.onErgMode(!data.ergOn)}
            title={
              data.erg
                ? data.ergOn
                  ? "Turn ERG off and shift to set your effort"
                  : "Turn ERG on: the trainer holds the watts you set"
                : data.ergOn
                  ? "Turn ERG off and ride the targets yourself"
                  : "Turn ERG on: the trainer holds the target"
            }
            className="flex h-12 items-center gap-3 rounded-lg bg-raised px-3 text-sm text-muted transition-colors hover:bg-active"
          >
            ERG
            <span className={`relative inline-block h-6 w-10 rounded-full transition-colors ${data.ergOn ? "bg-primary" : "bg-active"}`}>
              <span className={`absolute top-1 size-4 rounded-full transition-all ${data.ergOn ? "left-5 bg-on-primary" : "left-1 bg-muted"}`} />
            </span>
          </button>
          )}
          {data.adaptive && (
            <AdaptiveSwitch
              on={data.adaptive.on}
              onChange={controls.onAdaptive}
              className="flex h-12 items-center gap-3 rounded-lg bg-raised px-3 text-sm text-muted transition-colors hover:bg-active [&>span]:text-[24px]"
            />
          )}
          {showGrade && (
            <Stepper
              label={data.sprintGrade !== null ? "Sprint grade" : "Grade"}
              value={`${data.sprintGrade ?? data.grade}%`}
              onDown={() => controls.onGrade(-1)}
              onUp={() => controls.onGrade(1)}
              downLabel="Less resistance"
              upLabel="More resistance"
            />
          )}
        </div>
      )}
    </div>
  );
}

/** Upcoming minutes shown in the overlay's chart. */
const MINI_AHEAD = 10 * 60;
const MINI_BEHIND = 90;
/** Recent minutes a free ride shows there instead: it has nothing coming up. */
const MINI_LIVE = 10 * 60;

/** Overlay window sizes, smallest first. Everything inside scales with the window's height. */
export const OVERLAY_SIZES = [
  { width: 900, height: 150 },
  { width: 1200, height: 220 },
  { width: 1500, height: 300 },
  { width: 1900, height: 400 },
];

/** The drawer closes itself after this long without a touch, to give the numbers their room back. */
const DRAWER_IDLE_MS = 10_000;

// Read from the saddle a few feet from a big screen, so the overlay's type follows the window's
// height (vh is the overlay window's own viewport): drag it bigger, or use the shrink and enlarge buttons.
const MINI_VALUE = "text-[clamp(22px,30vh,150px)] leading-[1.05]";
const MINI_VALUE_SMALL = "text-[clamp(18px,22vh,110px)] leading-[1.05]";
const MINI_LABEL = "text-[clamp(11px,7vh,30px)]";
const MINI_H = "h-[clamp(26px,12vh,52px)]";
const MINI_ICON = "size-[clamp(14px,7vh,28px)]";
const MINI_TEXT = "text-[clamp(12px,6vh,22px)]";

/** What the overlay's middle shows on a virtual route. A workout on a route can show its chart too. */
type OverlayRouteView = "workout" | "map" | "climb" | "profile";
const routeViewKey = (workout: boolean) => (workout ? "overlay.routeWorkoutView" : "overlay.routeView");

function readOverlayRouteView(workout: boolean): OverlayRouteView {
  try {
    const v = localStorage.getItem(routeViewKey(workout));
    if (v === "map" || v === "climb" || v === "profile" || (v === "workout" && workout)) return v;
  } catch {}
  return workout ? "workout" : "map";
}

const ROUTE_VIEW_LABEL: Record<OverlayRouteView, string> = { workout: "Workout", map: "Map", climb: "Climb", profile: "Profile" };
const gradeTone = (g: number) => (g >= 1 ? "text-warning" : g <= -1 ? "text-accent" : "text-muted");

/**
 * The compact strip that stays on top of other windows in a Picture-in-Picture window. Always dark. This
 * interval on the left, the workout (or a virtual route's map or profile) in the middle, the ride so far on the right; the controls
 * live in a panel that a button at the right edge opens over the strip.
 */
export function MiniPlayer({ data, controls, onResize, onClose }: { data: PlayerData; controls: PlayerControls; onResize: (step: 1 | -1) => void; onClose?: () => void }) {
  const { ftp } = data;
  const next = data.upcoming[0];
  const live = !!data.erg || data.appTrainer;
  const start = Math.max(0, data.position - MINI_BEHIND);
  const { from, to } = live ? liveWindow(data.position, MINI_LIVE) : { from: start, to: start + MINI_BEHIND + MINI_AHEAD };
  const fields = fieldsOf(data);
  const page = pageOf(fields.overlay, fields.page);
  const shown = pageShown(page, { ...data, fields }, true);
  const slots = shown.map((_, i) => i);
  // The standard page: this interval on the left, the chart, the ride so far on the right. A page
  // with a chart splits its fields either side of it; one without lines them up across the strip.
  // On a virtual route the middle always shows the road (map or profile), whatever the page's template.
  const route = data.route ?? null;
  const chart = hasChart(page.template) || !!route;
  const paused = pausedMidRide(data);
  // The ride's over: its end takes the whole strip, the live numbers go.
  const keep = data.ended && (data.keep === "ask" || data.keep === "saving" || data.keep === "saved");
  const middle = chart || data.finished || !!data.adapt || paused || !!data.routeEnd || keep;
  const split = page.template === "standard" ? 5 : chart ? Math.ceil(shown.length / 2) : shown.length;
  const left = keep ? [] : slots.slice(0, split).filter((i) => shown[i]);
  const right = keep ? [] : slots.slice(split).filter((i) => shown[i]);
  // More than six big numbers don't fit in one row of the strip.
  const twoRows = page.template !== "standard" && Math.max(left.length, right.length) > 6;
  const mini = (i: number) => {
    const f = shown[i]!;
    const ref = page.fields[i];
    const isInterval = "metric" in ref && ref.metric === "interval.left";
    const label = "metric" in ref && ref.metric === "heart_rate" ? "HR" : isInterval ? (data.erg || data.appTrainer || data.virtualRoute ? "Ride time" : data.current ? f.label : data.position > 0 ? "Done" : "Ready") : f.label;
    const sub = isInterval
      ? data.autoPaused
        ? "Paused · pedal on"
        : data.startIn !== null
          ? `Starting in ${data.startIn}`
          : data.autoStart
            ? "Pedal to start"
            : data.erg
              ? "Free ride"
              : data.appTrainer || data.virtualRoute
                ? "Free ride"
                : data.current
                ? `of ${formatTime(data.current.end - data.current.start)}`
                : null
      : f.sub;
    const tone = isInterval ? (data.autoPaused || data.startIn !== null ? "warning" : undefined) : f.tone;
    // On the standard page heart rate and cadence are smaller, as they were before layouts.
    const small = twoRows || (page.template === "standard" ? i >= 3 : shown.length > 4 && i >= 3);
    return <Mini key={`${i} ${fieldKey(ref)}`} label={label} value={f.value} tone={tone} sub={sub} small={small} plugin={f.plugin} chart={f.chart} values={f.values} unit={f.unit} look={f.look} showUnit={f.showUnit} room={f.room} />;
  };
  const [opened, setDrawer] = useState(false);
  // The controls go with the ride: its end is on the strip itself.
  const drawer = opened && !keep;
  const root = useRef<HTMLDivElement>(null);
  /** Bumped on each touch inside the drawer, restarting its idle timer. */
  const [touched, setTouched] = useState(0);
  // The overlay is its own window, so it hears ← and → itself once clicked (it never takes them from Zwift).
  const [win, setWin] = useState<Window | null>(null);
  useEffect(() => setWin(root.current?.ownerDocument.defaultView ?? null), []);
  // A virtual route: its map or profile in the chart's place, picked with a switch (the pick is kept).
  // The map needs its own window (the desktop app's overlay); Chrome's floating window shows the profile.
  const routeWorkout = !!route && !data.virtualRoute;
  const [routeViews, setRouteViews] = useState(() => ({ route: readOverlayRouteView(false), workout: readOverlayRouteView(true) }));
  const [mapFailed, setMapFailed] = useState(false);
  const canMap = !!route && !!data.routePath && data.routePath.length > 1 && !mapFailed && win === (typeof window === "undefined" ? null : window);
  const views: OverlayRouteView[] = route ? [...(routeWorkout ? (["workout"] as const) : []), ...(canMap ? (["map"] as const) : []), ...(route.climb ? (["climb"] as const) : []), "profile"] : [];
  // With Grade on the page itself, the line under the road says what's further on instead.
  const gradeShown = page.fields.some((f) => "metric" in f && f.metric === "route.grade");
  const picked = routeWorkout ? routeViews.workout : routeViews.route;
  const routeView: OverlayRouteView | null = !route ? null : views.includes(picked) ? picked : views[0];
  const pickRouteView = (v: OverlayRouteView) => {
    setRouteViews((now) => (routeWorkout ? { ...now, workout: v } : { ...now, route: v }));
    try {
      localStorage.setItem(routeViewKey(routeWorkout), v);
    } catch {}
  };
  const paging = fields.overlay.length > 1 && !drawer && !keep ? controls.onPage : undefined;
  usePageKeys(win, paging);
  const wheel = useWheelSwipe(paging);

  // The overlay's own timers: its window stays visible on top, so Chrome doesn't throttle them.
  useEffect(() => {
    const win = root.current?.ownerDocument.defaultView;
    if (!drawer || !win) return;
    const id = win.setTimeout(() => setDrawer(false), DRAWER_IDLE_MS);
    return () => win.clearTimeout(id);
  }, [drawer, touched]);

  return (
    <div ref={root} {...wheel} className="relative flex h-screen select-none items-stretch gap-[6vh] overflow-hidden py-[3vh] pl-[5vh] pr-[calc(clamp(26px,10vh,48px)+3vh)]">
      <section aria-label="Ride fields" className={`flex gap-[6vh] ${middle ? "shrink-0" : "min-w-0 flex-1 justify-around"} ${twoRows ? "flex-wrap content-center" : ""}`}>
        {left.map((i) => mini(i))}
      </section>

      {middle ? (
      <div className={`flex ${data.routeEnd || keep || route ? "min-w-[30vw]" : data.finished || paused || data.adapt ? "min-w-[20vw]" : "min-w-[12vw]"} flex-1 flex-col [container:end/size]`}>
        {keep ? (
          <MiniFinish data={data} controls={controls} />
        ) : data.finished ? (
          <MiniExtendOrEnd data={data} controls={controls} />
        ) : data.routeEnd ? (
          <MiniRouteEnd data={data} controls={controls} />
        ) : paused ? (
          <MiniPaused data={data} controls={controls} />
        ) : (
          <>
            {route && routeView === "map" && data.routePath ? (
              <Suspense fallback={<div className="min-h-0 w-full flex-1 rounded-[1vh] bg-raised" />}>
                <OverlayRouteMap path={data.routePath} at={route.at} onFail={() => setMapFailed(true)} className="min-h-0 w-full flex-1" />
              </Suspense>
            ) : route && routeView === "climb" && route.climb ? (
              <ClimbView climb={route.climb} className="min-h-0 w-full flex-1" />
            ) : route && routeView === "profile" ? (
              <PartsLine live={route} labels={false} colored className="min-h-0 w-full flex-1" />
            ) : (
              <WorkoutChart workout={data.workout} profile={data.profile} ftp={ftp} position={data.position} trace={data.trace} from={from} to={to} live={live} className="min-h-0 w-full flex-1 text-ink" />
            )}
            {data.adapt ? (
              <MiniAdapt data={data} controls={controls} />
            ) : (
            <div className={`flex items-center justify-between gap-[2vh] pt-[1.5vh] text-muted ${MINI_LABEL}`}>
            <div className="num min-w-0 truncate">
              {data.afterRoute ? (
                <>
                  Free ride · <span className={gradeTone(data.grade)}>{data.grade}%</span> grade · shift to set your effort
                </>
              ) : route && routeView === "climb" && route.climb ? (
                route.climb.title
              ) : route && routeView === "profile" && gradeShown ? (
                route.left
              ) : route && routeView === "map" && gradeShown ? (
                [route.then, route.left].filter(Boolean).join(" · ")
              ) : route && routeView !== "workout" ? (
                <>
                  <span className={gradeTone(route.grade)}>{route.grade.toFixed(1)}%</span> · {route.ahead}
                </>
              ) : data.erg && !data.ergOn ? (
                `${data.grade}% grade · shift to set your effort`
              ) : data.erg ? (
                ftp > 0 && `${Math.round((data.erg.watts / ftp) * 100)}% FTP · zone ${powerZone(data.erg.watts / ftp)}`
              ) : data.appTrainer || data.virtualRoute ? (
                trainerOwner(data)
              ) : next ? (
                <span className="inline-flex items-center gap-[0.4em]">
                  <ZoneDot zone={zoneOf(next)} />
                  Next: {formatTime(next.end - next.start)} at {describeTarget(next, ftp)}
                </span>
              ) : (
                "Last interval"
              )}
            </div>
            {views.length > 1 && (
              <div role="group" aria-label="Route view" className="flex shrink-0 rounded-[0.5em] bg-raised p-[0.15em]">
                {views.map((v) => (
                  <button
                    key={v}
                    type="button"
                    aria-pressed={v === routeView}
                    onClick={() => pickRouteView(v)}
                    className={`rounded-[0.4em] px-[0.6em] leading-[1.6] ${v === routeView ? "bg-surface text-ink" : "text-muted hover:text-ink"}`}
                  >
                    {ROUTE_VIEW_LABEL[v]}
                  </button>
                ))}
              </div>
            )}
            </div>
            )}
          </>
        )}
      </div>

      ) : null}

      {keep ? null : page.template === "standard" ? (
        <dl aria-label="Ride so far" className="flex shrink-0 flex-col justify-center">
          {right.map((i) => {
            const f = shown[i];
            return f ? (
              <div key={`${i} ${fieldKey(page.fields[i])}`} className="flex items-baseline justify-between gap-[3vh]">
                <dt className={`flex items-center gap-[0.35em] whitespace-nowrap text-muted ${MINI_LABEL}`}>
                  {f.plugin && <PluginMark />}
                  {f.label}
                </dt>
                <dd className="num text-[clamp(13px,13vh,56px)] font-medium leading-[1.12] tracking-tight">
                  {f.values ? (
                    <FieldValuesCompact values={f.values} valueSize="text-[clamp(12px,9vh,36px)]" labelSize={MINI_GROUP} />
                  ) : chartOwnsNumber(f.chart) ? (
                    <FieldChart chart={f.chart!} small valueSize="text-[clamp(13px,13vh,56px)]" />
                  ) : (
                    <Steady text={f.value} room={f.room} className="text-right">
                      {f.value ?? <span className="text-faint">–</span>}
                    </Steady>
                  )}
                </dd>
              </div>
            ) : null;
          })}
        </dl>
      ) : (
        right.length > 0 && <section className={`flex shrink-0 gap-[6vh] ${twoRows ? "flex-wrap content-center" : ""}`}>{right.map((i) => mini(i))}</section>
      )}

      {/* Back to Lactic: a small tab in the top-left corner shuts the overlay and brings Lactic back to the front; the ride keeps going. */}
      {onClose && (
        <button
          className="absolute left-0 top-0 flex size-[clamp(22px,11vh,44px)] items-center justify-center rounded-br-[1.5vh] border-b border-r border-line bg-raised text-muted transition-colors hover:bg-active hover:text-ink"
          onClick={() => onClose()}
          aria-label="Back to Lactic"
          title="Back to Lactic (the ride keeps going)"
        >
          <BackToAppIcon />
        </button>
      )}

      {fields.overlay.length > 1 && !keep && (
        <div className="absolute bottom-0 left-1/2 flex -translate-x-1/2" aria-label={`Page ${fields.overlay.indexOf(page) + 1} of ${fields.overlay.length}: ${page.name}`}>
          {fields.overlay.map((p, i) => (
            <button
              key={i}
              type="button"
              className="group grid place-items-center px-[0.8vh] pb-[1.5vh] pt-[1vh]"
              onClick={() => stepsTo(fields.overlay.indexOf(page), i, fields.overlay.length).forEach((s) => controls.onPage(s))}
              aria-label={`Page ${i + 1}: ${p.name}`}
              aria-current={p === page || undefined}
              title={`${p.name} (← →)`}
            >
              <span className={`size-[clamp(5px,2.5vh,9px)] rounded-full transition-colors ${p === page ? "bg-ink" : "bg-control group-hover:bg-muted"}`} />
            </button>
          ))}
        </div>
      )}

      {/* Controls: a full-height grey rail at the right edge (same width and grey as the panel's close column) opens a panel over the strip; the rest dims behind it. */}
      {!drawer && !keep && (
        <button
          className="absolute inset-y-0 right-0 z-20 flex w-[clamp(26px,10vh,48px)] items-center justify-center border-l border-line bg-raised text-muted transition-colors hover:bg-active hover:text-ink"
          onClick={() => setDrawer(true)}
          aria-expanded={false}
          aria-label="Show controls"
          title="Controls: pause, skip, intensity, ERG, end"
        >
          <SlidersIcon />
        </button>
      )}
      {drawer && (
        <>
          <div className="absolute inset-0 z-10 bg-black/60" onClick={() => setDrawer(false)} aria-hidden />
          <div
            className="absolute inset-y-0 right-0 z-20 flex max-w-full items-stretch border-l border-line bg-surface shadow-2xl animate-[drawer-in_160ms_ease-out]"
            onPointerDown={() => setTouched((n) => n + 1)}
            role="dialog"
            aria-label="Ride controls"
          >
            <div className="flex items-center overflow-x-auto px-[5vh] py-[2.5vh]">
              <DrawerControls data={data} controls={controls} onResize={onResize} />
            </div>
            <button
              className="flex w-[clamp(26px,10vh,48px)] shrink-0 items-center justify-center border-l border-line bg-raised text-muted transition-colors hover:bg-active hover:text-ink"
              onClick={() => setDrawer(false)}
              aria-label="Hide controls"
              title="Hide controls"
            >
              <svg viewBox="0 0 24 24" aria-hidden className={MINI_ICON} fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </div>
          <style>{"@keyframes drawer-in{from{transform:translateX(100%)}to{transform:translateX(0)}}"}</style>
        </>
      )}
    </div>
  );
}

/** Back to Lactic: an arrow heading out of the box, the usual sign for going to another window (not ✕, which reads as ending the ride). */
const BackToAppIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden className="size-[60%]" fill="none" stroke="currentColor" strokeWidth={2.25} strokeLinecap="round" strokeLinejoin="round">
    <path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4M20 4l-8 8M14 4h6v6" />
  </svg>
);

/** Sliders: the usual sign for controls you adjust. */
const SlidersIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden className={MINI_ICON} fill="none" stroke="currentColor" strokeWidth={2.25} strokeLinecap="round">
    <path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1" />
    <circle cx="15" cy="6" r="2" />
    <circle cx="9" cy="12" r="2" />
    <circle cx="17" cy="18" r="2" />
  </svg>
);

/** A small name over a group of the drawer's controls. */
const Group = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="flex flex-col justify-center gap-[1.2vh]">
    <div className={`whitespace-nowrap text-muted ${MINI_GROUP}`}>{label}</div>
    {children}
  </div>
);
const MINI_GROUP = "text-[clamp(10px,5.5vh,22px)] leading-none";
// The drawer's controls fill the panel's height in two rows, so they're big enough to hit from the saddle.
const D_H = "h-[clamp(28px,30vh,110px)]";
const D_ICON = "size-[clamp(16px,13vh,44px)]";
const D_TEXT = "text-[clamp(13px,11vh,36px)]";

/**
 * The overlay's controls, in the drawer, as icons read from the saddle, each group named: the
 * workout (back, play/pause, skip), intensity (or the free ERG target, or an ERG hold's watts),
 * the trainer (ERG switch, and the grade when it's on the road), the overlay's size, and End.
 */
function DrawerControls({ data, controls, onResize }: { data: PlayerData; controls: PlayerControls; onResize: (step: 1 | -1) => void }) {
  const base = `inline-flex ${D_H} items-center justify-center rounded-md transition-colors disabled:opacity-40`;
  const button = `${base} min-w-[clamp(34px,26vh,96px)] flex-1 bg-raised text-ink hover:bg-active`;
  const primary = `${base} min-w-[clamp(48px,38vh,140px)] flex-[1.6] bg-primary text-on-primary hover:opacity-85`;
  const value = `num min-w-[3.2em] text-center ${D_TEXT}`;
  /** A free ride with ERG off: − and + move the grade. */
  const freeGrade = !!data.erg && !data.ergOn;
  const step = (delta: number) =>
    freeGrade ? controls.onGrade(delta) : data.erg ? controls.onErg(data.erg.watts + delta * ERG_STEP) : data.holding ? controls.onHold(delta) : controls.onIntensity(delta);
  const showGrade = !data.erg && !data.noTrainer && (!data.ergOn || data.sprintGrade !== null || data.freeRide);
  const noWorkout = !!data.erg || data.appTrainer || !!data.virtualRoute;
  // End mid-ride takes a second tap, so a sweaty miss doesn't end the ride.
  const [confirmEnd, setConfirmEnd] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const win = ref.current?.ownerDocument.defaultView;
    if (!confirmEnd || !win) return;
    const id = win.setTimeout(() => setConfirmEnd(false), 4000);
    return () => win.clearTimeout(id);
  }, [confirmEnd]);

  return (
    <div ref={ref} className="flex flex-col gap-[4vh]">
      <div className="flex gap-[5vh]">
      <Group label={data.erg || data.appTrainer || data.virtualRoute ? "Ride" : "Workout"}>
        <div className="flex gap-1.5">
          {!noWorkout && (
            <button className={button} disabled={data.position <= 0} onClick={() => controls.onBack()} aria-label="Back" title="Back to the previous interval">
              <Icon d={ICON_BACK} className={D_ICON} />
            </button>
          )}
          <button className={primary} disabled={!controls.canPlay} onClick={() => controls.onPlayPause()} aria-label={playLabel(data)} title={controls.canPlay ? playLabel(data) : (controls.playNeeds ?? "Connect the trainer first")}>
            <Icon d={data.running ? ICON_PAUSE : ICON_PLAY} className={D_ICON} />
            {data.startIn !== null && <span className={`num ml-[0.3em] ${D_TEXT}`}>{data.startIn}</span>}
          </button>
          {!noWorkout && (
            <button className={button} disabled={!data.current} onClick={() => controls.onSkip()} aria-label="Skip" title="Skip to the next interval">
              <Icon d={ICON_SKIP} className={D_ICON} />
            </button>
          )}
        </div>
      </Group>

      {data.virtualRoute && (data.afterRoute || data.feel != null) ? (
        // On a route the trainer follows the road at Trainer feel; on a free ride past its finish, at the grade you set.
        <Group label={data.afterRoute ? "Grade" : "Trainer feel"}>
          <div className="flex items-center gap-1.5">
            <button className={button} onClick={() => (data.afterRoute ? controls.onGrade(-1) : controls.onFeel(-FEEL_STEP))} aria-label={data.afterRoute ? "Grade down 1%" : "Easier"} title={data.afterRoute ? "Less resistance" : "Trainer feel easier"}>
              <Icon d={ICON_MINUS} className={D_ICON} />
            </button>
            <span className={value}>{data.afterRoute ? `${data.grade}%` : feelLabel(data.feel!)}</span>
            <button className={button} onClick={() => (data.afterRoute ? controls.onGrade(1) : controls.onFeel(FEEL_STEP))} aria-label={data.afterRoute ? "Grade up 1%" : "Harder"} title={data.afterRoute ? "More resistance" : "Trainer feel harder"}>
              <Icon d={ICON_PLUS} className={D_ICON} />
            </button>
          </div>
        </Group>
      ) : data.appTrainer || data.virtualRoute ? (
        <Group label="Trainer">
          <span className={`inline-flex ${D_H} ${D_TEXT} items-center rounded-md bg-raised px-[0.7em] text-muted`}>{data.virtualRoute ? "Route" : data.trainerApp ?? "Other app"}</span>
        </Group>
      ) : (
      <Group label={freeGrade ? "Grade" : data.erg ? "ERG target" : data.holding ? "Hold" : "Intensity"}>
        <div className="flex items-center gap-1.5">
          <button className={button} onClick={() => step(-1)} aria-label={freeGrade ? "Grade down 1%" : data.erg || data.holding ? `Down ${ERG_STEP} W` : "Easier by 1%"} title="Easier">
            <Icon d={ICON_MINUS} className={D_ICON} />
          </button>
          <span className={value}>{freeGrade ? `${data.grade}%` : data.erg ? `${data.erg.watts} W` : data.holding ? `${data.targetWatts ?? "–"} W` : `${data.intensity}%`}</span>
          <button className={button} onClick={() => step(1)} aria-label={freeGrade ? "Grade up 1%" : data.erg || data.holding ? `Up ${ERG_STEP} W` : "Harder by 1%"} title="Harder">
            <Icon d={ICON_PLUS} className={D_ICON} />
          </button>
        </div>
      </Group>
      )}
      </div>

      <div className="flex gap-[5vh]">
      {(!noWorkout || data.erg) && !data.noTrainer && (
        <Group label="Trainer">
          <div className="flex items-center gap-1.5">
            <ErgSwitch on={data.ergOn} onChange={controls.onErgMode} size={`${D_H} ${D_TEXT}`} />
            {showGrade && (
              <div className="flex items-center gap-1.5" title={data.sprintGrade !== null ? "Sprint resistance, kept for the next sprint" : "Grade"}>
                <button className={button} onClick={() => controls.onGrade(-1)} aria-label="Grade down 1%" title="Less resistance">
                  <Icon d={ICON_MINUS} className={D_ICON} />
                </button>
                <span className={value}>{data.sprintGrade ?? data.grade}%</span>
                <button className={button} onClick={() => controls.onGrade(1)} aria-label="Grade up 1%" title="More resistance">
                  <Icon d={ICON_PLUS} className={D_ICON} />
                </button>
              </div>
            )}
          </div>
        </Group>
      )}

      {data.adaptive && (
        <Group label="Adaptive">
          <AdaptiveSwitch
            on={data.adaptive.on}
            onChange={controls.onAdaptive}
            className={`inline-flex ${D_H} ${D_TEXT} items-center gap-[0.6em] rounded-md bg-raised px-[0.7em] font-medium text-ink transition-colors hover:bg-active`}
          />
        </Group>
      )}

      {fieldsOf(data).overlay.length > 1 && (
        <Group label="Page">
          <div className="flex gap-1.5">
            <button className={`${button} ${D_TEXT}`} onClick={() => controls.onPage(-1)} title="Previous page of fields" aria-label="Previous page">
              ‹
            </button>
            <button className={`${button} ${D_TEXT}`} onClick={() => controls.onPage(1)} title="Next page of fields" aria-label="Next page">
              ›
            </button>
          </div>
        </Group>
      )}

      <Group label="Overlay">
        <div className="flex gap-1.5">
          <button className={button} onClick={() => onResize(-1)} title="Make the overlay smaller" aria-label="Smaller overlay">
            <StrokeIcon d={ICON_SHRINK} className={D_ICON} />
          </button>
          <button className={button} onClick={() => onResize(1)} title="Make the overlay bigger" aria-label="Bigger overlay">
            <StrokeIcon d={ICON_GROW} className={D_ICON} />
          </button>
        </div>
      </Group>

      {data.elapsed > 0 && (
        <Group label="Ride">
          <button
            className={`${base} whitespace-nowrap px-[0.8em] ${D_TEXT} font-medium ${confirmEnd ? "bg-negative text-on-primary hover:opacity-85" : "bg-raised text-ink hover:bg-active"}`}
            onClick={() => (confirmEnd ? controls.onEnd() : setConfirmEnd(true))}
            title="End the ride"
          >
            {confirmEnd ? "Tap to end" : "End ride"}
          </button>
        </Group>
      )}
      </div>
    </div>
  );
}

/** ERG as a switch: the knob sits right and lit when ERG holds the target. */
function ErgSwitch({ on, onChange, size = `${MINI_H} ${MINI_TEXT}` }: { on: boolean; onChange: (on: boolean) => void; size?: string }) {
  return (
    <button
      role="switch"
      aria-checked={on}
      onClick={() => onChange(!on)}
      title={on ? "ERG on: turn it off and ride the targets yourself" : "ERG off: turn it on so the trainer holds the target"}
      className={`inline-flex ${size} items-center gap-[0.6em] rounded-md bg-raised px-[0.7em] font-medium text-ink transition-colors hover:bg-active`}
    >
      ERG
      <span className={`relative inline-block h-[1.2em] w-[2.1em] rounded-full transition-colors ${on ? "bg-primary" : "bg-active"}`}>
        <span className={`absolute top-[0.15em] size-[0.9em] rounded-full transition-all ${on ? "left-[1.05em] bg-on-primary" : "left-[0.15em] bg-muted"}`} />
      </span>
      <span className="w-[1.6em] text-left text-muted">{on ? "On" : "Off"}</span>
    </button>
  );
}

/**
 * The overlay at the workout's end, in place of the chart: what to extend with (free ride, ERG
 * hold or a workout block) and for how long, then Extend or End. Three rows; when the overlay is
 * stretched short and wide, one row with bigger buttons (the `end-wide` container variant).
 */
function MiniExtendOrEnd({ data, controls }: { data: PlayerData; controls: PlayerControls }) {
  const { extend } = data;
  // Wide: as tall as the strip comfortably allows, so they're easy to hit from the saddle.
  const h = `${MINI_H} end-wide:h-[clamp(28px,34vh,72px)]`;
  const text = `${MINI_TEXT} end-wide:text-[clamp(13px,11vh,26px)]`;
  const icon = `${MINI_ICON} end-wide:size-[clamp(14px,12vh,30px)]`;
  const base = `inline-flex ${h} items-center justify-center rounded-md transition-colors disabled:opacity-40`;
  const step = `${base} w-[clamp(26px,11vh,48px)] end-wide:w-[clamp(28px,34vh,72px)] shrink-0 bg-raised text-ink hover:bg-active`;
  const value = `num min-w-[3.6em] shrink-0 text-center ${text}`;
  return (
    <div className="flex h-full min-w-0 flex-col justify-center gap-[2vh] end-wide:flex-row end-wide:flex-wrap end-wide:content-center end-wide:items-center end-wide:gap-x-[4vh]">
      <KindPicker kind={extend.kind} onKind={controls.onExtendKind} className={`${h} px-[0.6em] end-wide:px-[0.9em] ${text}`} wrapClassName="end-wide:shrink-0" />
      <div className="flex min-w-0 items-center gap-1.5 end-wide:gap-x-[4vh]">
        <div className="flex shrink-0 items-center gap-1.5">
          <button className={step} onClick={() => controls.onExtendMinutes(extend.minutes - 1)} aria-label="A minute less" title="A minute less">
            <Icon d={ICON_MINUS} className={icon} />
          </button>
          <span className={value}>{extend.minutes} min</span>
          <button className={step} onClick={() => controls.onExtendMinutes(extend.minutes + 1)} aria-label="A minute more" title="A minute more">
            <Icon d={ICON_PLUS} className={icon} />
          </button>
        </div>
        {extend.kind === "erg" && (
          <div className="ml-[2vh] flex shrink-0 items-center gap-1.5 end-wide:ml-0">
            <button className={step} onClick={() => controls.onExtendWatts(extend.watts - ERG_STEP)} aria-label={`Down ${ERG_STEP} W`}>
              <Icon d={ICON_MINUS} className={icon} />
            </button>
            <span className={value}>{extend.watts} W</span>
            <button className={step} onClick={() => controls.onExtendWatts(extend.watts + ERG_STEP)} aria-label={`Up ${ERG_STEP} W`}>
              <Icon d={ICON_PLUS} className={icon} />
            </button>
          </div>
        )}
        {extend.kind === "block" && (
          <div className="ml-[2vh] flex min-w-0 flex-1 items-center gap-1.5 end-wide:ml-0 end-wide:max-w-[20em]">
            <button className={step} onClick={() => controls.onExtendBlock(-1)} aria-label="Previous block" title="Previous block">
              <Chevron left className={icon} />
            </button>
            <span className={`min-w-0 flex-1 truncate text-center ${text}`}>{extend.block}</span>
            <button className={step} onClick={() => controls.onExtendBlock(1)} aria-label="Next block" title="Next block">
              <Chevron className={icon} />
            </button>
          </div>
        )}
      </div>
      <div className="flex gap-1.5 end-wide:ml-auto end-wide:shrink-0">
        <button
          className={`${base} flex-1 bg-primary px-[0.8em] end-wide:flex-none end-wide:px-[1.4em] ${text} font-medium text-on-primary hover:opacity-85`}
          disabled={!controls.canPlay}
          onClick={() => controls.onExtend()}
        >
          Extend {extend.minutes} min
        </button>
        <button
          className={`${base} flex-1 bg-raised px-[0.8em] end-wide:flex-none end-wide:px-[1.4em] ${text} font-medium text-ink hover:bg-active`}
          onClick={() => controls.onEnd()}
          title="End the ride"
        >
          End
        </button>
      </div>
    </div>
  );
}

/** Trainer feel moves in 5% steps, as on the Ride page. */
const FEEL_STEP = 0.05;

/** The overlay's middle when a virtual route runs out of road: what the Ride page's finish card offers, plus Free ride. */
function MiniRouteEnd({ data, controls }: { data: PlayerData; controls: PlayerControls }) {
  const end = data.routeEnd!;
  const h = `${MINI_H} end-wide:h-[clamp(28px,34vh,72px)]`;
  const text = `${MINI_TEXT} end-wide:text-[clamp(13px,11vh,26px)]`;
  const base = `inline-flex ${h} flex-1 items-center justify-center whitespace-nowrap rounded-md px-[0.8em] ${text} font-medium transition-colors`;
  const other = `${base} bg-raised text-ink hover:bg-active`;
  return (
    <div className="flex h-full min-w-0 flex-col justify-center gap-[2vh] end-wide:flex-row end-wide:items-center end-wide:gap-x-[4vh]">
      <div className="min-w-0 end-wide:flex-1">
        <div className={`truncate font-semibold ${MINI_LABEL} text-ink`}>Virtual route complete</div>
        <div className={`num truncate text-muted ${MINI_LABEL}`}>
          {end.name} · {end.distance} · {formatTime(data.elapsed)}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-1.5 end-wide:shrink-0 end-wide:basis-[66%] end-wide:grid-cols-4">
        <button className={`${base} bg-primary text-on-primary hover:opacity-85`} onClick={() => controls.onEnd()} title="End the ride">
          End ride
        </button>
        <button className={other} onClick={() => controls.onRouteAgain()} title="Ride the road again from its start">
          Ride again
        </button>
        <button className={other} onClick={() => controls.onRouteTurn()} title="Turn around and ride it back">
          Turn around
        </button>
        <button className={other} onClick={() => controls.onRouteFree()} title="Keep riding on a flat road, grade − and + in the controls">
          Free ride
        </button>
      </div>
    </div>
  );
}

/** How the ride felt, from the page, with a press shown at once: over the link to the computer the answer takes a moment to come back. */
export function useFelt(data: PlayerData, controls: PlayerControls) {
  const difficulty = data.felt?.difficulty ?? null;
  const rpe = data.felt?.rpe ?? null;
  const [felt, setFelt] = useState({ difficulty, rpe });
  useEffect(() => setFelt({ difficulty, rpe }), [difficulty, rpe]);
  const set = (next: { difficulty: Difficulty | null; rpe: number | null }) => {
    setFelt(next);
    controls.onFelt(next.difficulty, next.rpe);
  };
  return { ...felt, setDifficulty: (d: Difficulty) => set({ difficulty: d, rpe: felt.rpe }), setRpe: (n: number) => set({ difficulty: felt.difficulty, rpe: n === felt.rpe ? null : n }) };
}

/** The saved strip closes by itself after this. */
const SAVED_MS = 10_000;

/** What the ride came to, in a line: time, average power, stress. */
export const endLine = (data: PlayerData) =>
  [formatTime(data.elapsed), data.totals.power !== null && `${data.totals.power} W avg`, data.totals.tss !== null && `Stress ${data.totals.tss}`].filter(Boolean).join(" · ");

/**
 * The overlay after End: how it felt beside Save and Discard (a second tap), then that it's saved, so a
 * ride is finished without going back to Lactic. Save sits at the right, where End was, and Discard ignores
 * taps for a moment, so a stray second tap on End can't throw the ride away.
 */
function MiniFinish({ data, controls }: { data: PlayerData; controls: PlayerControls }) {
  const h = `${MINI_H} end-wide:h-[clamp(26px,22vh,64px)]`;
  const text = `${MINI_TEXT} end-wide:text-[clamp(12px,8.5vh,24px)]`;
  const base = `inline-flex ${h} items-center justify-center whitespace-nowrap rounded-md px-[0.8em] ${text} font-medium transition-colors disabled:opacity-40`;
  const plain = "bg-raised text-ink hover:bg-active";
  const saving = data.keep === "saving";
  const saved = data.keep === "saved";
  const [confirm, setConfirm] = useState(false);
  const counts = useSettledTap(confirm);
  const felt = useFelt(data, controls);
  const ref = useRef<HTMLDivElement>(null);
  const done = useRef(controls.onDone);
  done.current = controls.onDone;
  // The overlay's own timers: its window stays visible, so they aren't throttled.
  useEffect(() => {
    const win = ref.current?.ownerDocument.defaultView;
    if (!confirm || !win) return;
    const id = win.setTimeout(() => setConfirm(false), 4000);
    return () => win.clearTimeout(id);
  }, [confirm]);
  useEffect(() => {
    const win = ref.current?.ownerDocument.defaultView;
    if (!saved || !win) return;
    const id = win.setTimeout(() => done.current(), SAVED_MS);
    return () => win.clearTimeout(id);
  }, [saved]);
  return (
    <div ref={ref} className="flex h-full min-w-0 flex-col justify-center gap-[2vh] end-wide:flex-row end-wide:items-center end-wide:gap-x-[8vh]">
      <div className="min-w-0 end-wide:flex-1">
        <div className={`truncate font-semibold ${MINI_LABEL} end-wide:text-[clamp(13px,10vh,32px)] text-ink`}>{saved ? "Saved" : "Ride ended"}</div>
        <div className={`num text-muted ${MINI_LABEL} ${saved ? "truncate" : "max-h-[2.6em] overflow-hidden leading-[1.3]"}`}>
          {endLine(data)}
          {saved && felt.difficulty && ` · ${feltLine({ difficulty: felt.difficulty, rpe: felt.rpe })}`}
        </div>
      </div>
      {!saved && (
        <div role="group" aria-label="How did it feel?" className="flex min-w-0 flex-col gap-[2vh] end-wide:w-[46%] end-wide:shrink-0">
          <div className={`truncate text-muted ${MINI_LABEL}`}>{felt.difficulty ? "Effort is optional" : "How did it feel?"}</div>
          <div className="grid grid-cols-4 gap-1.5">
            {DIFFICULTIES.map((d) => (
              <button
                key={d}
                type="button"
                aria-pressed={felt.difficulty === d}
                disabled={saving}
                className={`${base} !px-[0.3em] ${felt.difficulty === d ? "bg-accent text-white" : plain}`}
                onClick={() => felt.setDifficulty(d)}
              >
                {DIFFICULTY_LABELS[d]}
              </button>
            ))}
          </div>
          {felt.difficulty && (
            <div role="group" aria-label="Effort, 1 to 10" className="grid grid-cols-10 gap-1">
              {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                <button
                  key={n}
                  type="button"
                  aria-pressed={felt.rpe === n}
                  title={RPE_LABELS[n]}
                  disabled={saving}
                  className={`num ${base} !px-0 ${felt.rpe === n ? "bg-accent text-white" : plain}`}
                  onClick={() => felt.setRpe(n)}
                >
                  {n}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      <div className="flex gap-1.5 end-wide:shrink-0">
        {saved ? (
          <>
            <button className={`${base} flex-1 ${plain}`} onClick={() => controls.onSeeRide()} title="Open the ride in Lactic">
              See the ride
            </button>
            <button className={`${base} flex-1 bg-primary text-on-primary hover:opacity-85`} onClick={() => controls.onDone()} title="Close the overlay">
              Done
            </button>
          </>
        ) : (
          <>
            <button
              className={`${base} flex-1 ${confirm ? "bg-negative text-on-primary hover:opacity-85" : plain}`}
              disabled={saving}
              onClick={() => counts() && (confirm ? controls.onDiscard() : setConfirm(true))}
              title="Throw this ride away"
            >
              {confirm ? "Tap to discard" : "Discard"}
            </button>
            <button className={`${base} flex-1 bg-primary text-on-primary hover:opacity-85`} disabled={saving} onClick={() => controls.onSave()}>
              {saving ? "Saving…" : "Save"}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

/** The overlay's middle while the ride is paused: Resume and End, right on the strip, no drawer to open. */
function MiniPaused({ data, controls }: { data: PlayerData; controls: PlayerControls }) {
  const h = `${MINI_H} end-wide:h-[clamp(28px,34vh,72px)]`;
  const text = `${MINI_TEXT} end-wide:text-[clamp(13px,11vh,26px)]`;
  const icon = `${MINI_ICON} end-wide:size-[clamp(14px,12vh,30px)]`;
  const base = `inline-flex ${h} flex-1 items-center justify-center gap-[0.5em] rounded-md px-[0.8em] ${text} font-medium transition-colors disabled:opacity-40`;
  return (
    <div className="flex h-full min-w-0 flex-col justify-center gap-[2vh] end-wide:flex-row end-wide:items-center end-wide:gap-x-[4vh]">
      <div className={`truncate text-warning ${MINI_LABEL} end-wide:flex-1`}>{data.autoPaused ? "Paused · pedal or tap Resume" : "Paused"}</div>
      <div className="flex gap-1.5 end-wide:shrink-0 end-wide:basis-[60%]">
        <button className={`${base} bg-primary text-on-primary hover:opacity-85`} disabled={!controls.canPlay} onClick={() => controls.onPlayPause()} title="Resume the ride">
          <Icon d={ICON_PLAY} className={icon} />
          Resume
        </button>
        <button className={`${base} bg-raised text-ink hover:bg-active`} onClick={() => controls.onEnd()} title="End the ride">
          <Icon d={ICON_STOP} className={icon} />
          End
        </button>
      </div>
    </div>
  );
}

/** The overlay's line under the chart while adaptive workouts has something to say: what changed, with Undo or yes and no. */
function MiniAdapt({ data, controls }: { data: PlayerData; controls: PlayerControls }) {
  const a = data.adapt!;
  const btn = `inline-flex ${MINI_H} shrink-0 items-center justify-center rounded-md px-[0.8em] font-medium ${MINI_TEXT} transition-opacity hover:opacity-85`;
  return (
    <div role="status" className="flex min-w-0 items-center gap-[2vh] pt-[1.5vh]">
      <span aria-hidden className={`size-[0.7em] shrink-0 rounded-full ${MINI_LABEL} ${a.kind === "ease" ? "bg-warning" : "bg-primary"}`} />
      <span className={`num min-w-0 flex-1 truncate ${MINI_LABEL}`} title={a.reasons[0]}>
        {adaptTitle(a)}
      </span>
      {a.kind === "ease" ? (
        <button className={`${btn} bg-primary text-on-primary`} onClick={() => controls.onAdaptUndo()}>
          Undo{a.undoIn !== null && <span className="num ml-[0.4em] opacity-70">{a.undoIn}</span>}
        </button>
      ) : (
        <>
          <button className={`${btn} bg-primary text-on-primary`} onClick={() => controls.onAdaptYes()}>
            Harder
          </button>
          <button className={`${btn} bg-raised text-ink`} onClick={() => controls.onAdaptNo()}>
            Keep
          </button>
        </>
      )}
    </div>
  );
}

function Mini({ label, value, tone, sub, small, plugin, chart, values, unit, look, showUnit, room }: { label: string; value: number | string | undefined; tone?: Tone; sub?: string | null; small?: boolean; plugin?: boolean; chart?: RideChart; values?: FieldValue[]; unit?: string; look?: FieldLook; showUnit?: boolean; room?: string[] }) {
  if (values)
    // A few numbers in a compact block, so the strip stays the height it is.
    return (
      <div className="flex shrink-0 flex-col justify-center">
        <div className={`flex items-center gap-[0.35em] whitespace-nowrap text-muted ${MINI_LABEL}`}>
          {plugin && <PluginMark />}
          {label}
          {unit ? ` · ${unit}` : ""}
        </div>
        <FieldValuesCompact values={values} valueSize="text-[clamp(14px,14vh,64px)] leading-[1.1]" labelSize={MINI_LABEL} />
      </div>
    );
  const owns = chartOwnsNumber(chart);
  const subTone = look?.subTone ?? tone;
  const unitMark = showUnit && unit && <span className="ml-[0.12em] text-[0.4em] font-normal tracking-normal text-muted">{unit}</span>;
  return (
    <div className={`flex shrink-0 flex-col justify-center ${look?.emphasis === "quiet" ? "opacity-45" : ""}`}>
      <div className={`flex items-center gap-[0.35em] whitespace-nowrap text-muted ${MINI_LABEL}`}>
        {plugin && <PluginMark />}
        {label}
      </div>
      {(value !== undefined || !chart) && !owns && (
        <div className={`num font-medium tracking-tight ${small ? MINI_VALUE_SMALL : MINI_VALUE} ${tone && !look?.zone ? TONE[tone] : ""}`} style={zoneStyle(look?.zone)}>
          <Steady text={value} room={room} arrow={!!look?.change} unit={unitMark}>
            {value ?? <span className="text-faint">–</span>}
            {look?.change && value !== undefined && <ChangeArrow change={look.change} />}
            {value !== undefined && unitMark}
          </Steady>
        </div>
      )}
      {chart && <FieldChart chart={chart} small valueSize={owns ? (small ? MINI_VALUE_SMALL : MINI_VALUE) : undefined} />}
      <div className={`num whitespace-nowrap ${MINI_LABEL} ${subTone ? TONE[subTone] : "text-muted"}`}>{sub ?? " "}</div>
    </div>
  );
}
