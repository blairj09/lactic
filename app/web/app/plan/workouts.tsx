"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { plannedStress, workoutDuration } from "@/lib/engine/workout";
import type { Levels } from "@/lib/engine/library";
import { customKey, customLibraryWorkout, libraryKey, LIBRARY_CATEGORIES, LIBRARY_CATEGORY_LABELS, WORKOUT_LIBRARY, type LibraryWorkout } from "@/lib/engine/workout-library";
import {
  LENGTHS,
  LENGTH_LABELS,
  LEVEL_BANDS,
  LEVEL_BAND_LABELS,
  NO_FILTERS,
  RUN_TYPES,
  RUN_TYPE_LABELS,
  SORTS,
  SORT_LABELS,
  SOURCES,
  SOURCE_LABELS,
  browse,
  filterCount,
  lengthOf,
  runType,
  type BrowseItem,
  type Filters,
  type Length,
  type PlanSlot,
  type RunType,
  type Sort,
} from "@/lib/engine/workout-browse";
import { RUN_LIBRARY, runSeconds, runStress, runTargetLabel, type RunWorkout } from "@/lib/engine/run-workouts";
import { HYROX_LIBRARY, hyroxMinutes, stationsOf, type HyroxWorkout } from "@/lib/engine/hyrox-workouts";
import { FLEX_ROUTINES, LIFT_ROUTINES, ROUTINE_GROUPS, ROUTINE_GROUP_LABELS, routineFromLift, routineLine, routineMuscles, type LiftRoutine, type RoutineGroup } from "@/lib/engine/lift-routines";
import { EXERCISES, MUSCLES, type LiftSet, type Muscle } from "@/lib/engine/lifts";
import type { ExtraKind } from "@/lib/engine/extras";
import type { CustomWorkout } from "@/lib/custom-workouts";
import FavoriteButton from "@/components/favorite-button";
import RunProfile from "@/components/run-profile";
import { RUNNING_OFFERED } from "@/lib/sports";
import HyroxSteps from "@/components/hyrox-steps";
import { WorkoutRow, WorkoutSheet } from "@/components/workout-list";
import { Segmented, button, input } from "@/components/ui";
import Select from "@/components/select";
import { formatTime } from "../ride/player";
import { setFavorite } from "../ride/actions";
import { saveDayFixed } from "./actions";
import { addExtra } from "./extra-actions";
import type { ActionResult } from "../actions";

const kept = new Map<string, unknown>();

/** useState that outlives the screen, until Lactic closes: a search or filter is still there after a look at Ride. */
function useKept<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => (kept.has(key) ? (kept.get(key) as T) : initial));
  const set = (next: T) => {
    kept.set(key, next);
    setValue(next);
  };
  return [value, set] as const;
}

type SportTab = "rides" | "runs" | "lifts" | "core" | "flexibility" | "hyrox";
const SPORT_TAB_LABELS: Record<SportTab, string> = { rides: "Rides", runs: "Runs", lifts: "Strength", core: "Core", flexibility: "Flexibility", hyrox: "Hyrox" };

/** Days a workout can go on: today (unless ridden) through the change window. */
type Day = { date: string; label: string };

/**
 * Plan → Workouts: every workout you can do, with filters to find one, each opening to ride or do now or
 * put on a day. A switch shows Strength, Core and Flexibility beside Rides for those the rider has on.
 */
export default function Workouts({
  saved,
  favorites: initialFavorites,
  ftp,
  days,
  levels,
  slots,
  show,
  runThreshold,
  plannedRuns,
  lastLift,
}: {
  saved: CustomWorkout[];
  /** Favorite keys, newest first. */
  favorites: string[];
  ftp: number | null;
  days: Day[];
  levels: Levels;
  /** Coming days with a ride on the plan, to tag workouts that fit one. */
  slots: PlanSlot[];
  show: Record<SportTab, boolean>;
  runThreshold: number | null;
  /** Coming planned runs, by run id, to tag them. */
  plannedRuns: { id: string; label: string }[];
  lastLift: { at: string; sets: LiftSet[] } | null;
}) {
  const tabs = (Object.keys(SPORT_TAB_LABELS) as SportTab[]).filter((t) => show[t]);
  const [picked, setSport] = useKept<SportTab>("Workouts.sport", tabs[0] ?? "rides");
  const sport = tabs.includes(picked) ? picked : (tabs[0] ?? "rides");
  const [favorites, setFavorites] = useState<string[]>(initialFavorites);
  const [error, setError] = useState<string | null>(null);

  /** Adds a workout to favorites or takes it off, on screen first and then in the database. */
  const toggle = async (key: string) => {
    const on = !favorites.includes(key);
    const before = favorites;
    setFavorites(on ? [key, ...favorites] : favorites.filter((k) => k !== key));
    const r = await setFavorite(key, on);
    if (!r.ok) {
      setFavorites(before);
      setError(r.message);
    }
  };
  const heart = (key: string, name: string) => <FavoriteButton on={favorites.includes(key)} name={name} onToggle={() => void toggle(key)} />;
  const fav = { favorites, heart };

  return (
    <div className="space-y-4">
      {tabs.length > 1 && <Segmented label="Sport" options={tabs.map((t) => ({ value: t, label: SPORT_TAB_LABELS[t] }))} value={sport} onChange={setSport} />}
      {error && <p className="text-sm text-negative">{error}</p>}
      {sport === "rides" ? (
        <RideWorkouts saved={saved} ftp={ftp} days={days} levels={levels} slots={slots} {...fav} />
      ) : RUNNING_OFFERED && sport === "runs" ? (
        <RunWorkouts days={days} runThreshold={runThreshold} planned={plannedRuns} {...fav} />
      ) : sport === "lifts" ? (
        <LiftWorkouts days={days} lastLift={lastLift} focus="strength" {...fav} />
      ) : sport === "core" ? (
        <LiftWorkouts days={days} lastLift={null} focus="core" {...fav} />
      ) : sport === "flexibility" ? (
        <FlexWorkouts days={days} {...fav} />
      ) : RUNNING_OFFERED ? (
        <HyroxWorkouts days={days} {...fav} />
      ) : null}
    </div>
  );
}

type Fav = { favorites: string[]; heart: (key: string, name: string) => React.ReactNode };

// ---------------------------------------------------------------------------------------------------
// The filter sidebar: a column on a computer, folded behind a Filters button on a phone.

interface Group<T extends string> {
  title: string;
  options: readonly T[];
  labels: Record<T, string>;
  counts?: Record<T, number>;
  picked: T[];
  onPick: (picked: T[]) => void;
}

function FilterGroup<T extends string>({ group }: { group: Group<T> }) {
  return (
    <fieldset className="space-y-0.5">
      <legend className="mb-1.5 text-xs font-medium tracking-wide text-faint uppercase">{group.title}</legend>
      {group.options.map((o) => {
        const on = group.picked.includes(o);
        const n = group.counts?.[o];
        return (
          <label key={o} className={`flex cursor-pointer items-center gap-2 py-1 text-sm ${on ? "text-ink" : n === 0 ? "text-faint" : "text-muted"} hover:text-ink`}>
            <input
              type="checkbox"
              checked={on}
              onChange={() => group.onPick(on ? group.picked.filter((p) => p !== o) : [...group.picked, o])}
              className="h-4 w-4 shrink-0 accent-[var(--accent)]"
            />
            <span className="min-w-0 flex-1 truncate">{group.labels[o]}</span>
            {n !== undefined && <span className="num text-xs text-faint">{n}</span>}
          </label>
        );
      })}
    </fieldset>
  );
}

/** Sidebar and list side by side; `groups` are the checkbox lists, `top` sits over the list (count, sort). */
function Browser({
  query,
  onQuery,
  placeholder,
  groups,
  picked,
  onClear,
  top,
  children,
}: {
  query: string;
  onQuery: (q: string) => void;
  placeholder: string;
  groups: Group<string>[];
  /** How many filters are on, for the phone's button and Clear. */
  picked: number;
  onClear: () => void;
  top: React.ReactNode;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="md:grid md:grid-cols-[13rem_minmax(0,1fr)] md:gap-8">
      <aside className="space-y-4 md:sticky md:top-4 md:self-start">
        <div className="flex gap-2">
          <input type="search" aria-label={placeholder} placeholder={placeholder} value={query} onChange={(e) => onQuery(e.target.value)} className={`${input} w-full`} />
          <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className={`${button.secondary} shrink-0 md:hidden`}>
            Filters{picked ? ` (${picked})` : ""}
          </button>
        </div>
        <div className={`${open ? "grid" : "hidden"} grid-cols-2 gap-x-6 gap-y-4 rounded-lg border border-line bg-surface p-3 md:block md:space-y-5 md:border-0 md:bg-transparent md:p-0`}>
          {groups.map((g) => (
            <FilterGroup key={g.title} group={g} />
          ))}
          {picked > 0 && (
            <button type="button" onClick={onClear} className={`${button.ghost} col-span-2 h-auto`}>
              Clear filters
            </button>
          )}
        </div>
      </aside>
      <div className="mt-4 min-w-0 md:mt-0">
        <div className="mb-2 flex flex-wrap items-center gap-3">{top}</div>
        {children}
      </div>
    </div>
  );
}

const List = ({ children }: { children: React.ReactNode }) => (
  <ul className="grid divide-y divide-rule border-y border-rule lg:grid-cols-2 lg:gap-x-8 lg:divide-y-0 lg:border-y-0 lg:[&>li]:border-b lg:[&>li]:border-rule">{children}</ul>
);

const Count = ({ n, of, noun }: { n: number; of: number; noun: string }) => (
  <span className="num text-sm text-muted">{n === of ? `${n} ${noun}` : `${n} of ${of} ${noun}`}</span>
);

/** "Add to a day": puts the open workout on a day, saying how it went. */
function AddToDay({ days, add }: { days: Day[]; add: (date: string) => Promise<ActionResult> }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [result, setResult] = useState<ActionResult | null>(null);
  if (!days.length) return null;
  return (
    <>
      <Select
        aria-label="Add to a day"
        value=""
        disabled={pending}
        onChange={(date) =>
          date &&
          start(async () => {
            const r = await add(date);
            setResult(r);
            if (r.ok) router.refresh();
          })
        }
        className={`${input} w-44`}
      >
        <option value="">{pending ? "Adding…" : "Add to a day"}</option>
        {days.map((d) => (
          <option key={d.date} value={d.date}>
            {d.label}
          </option>
        ))}
      </Select>
      {result && <p className={`w-full text-sm ${result.ok ? "text-muted" : "text-negative"}`}>{result.message}</p>}
    </>
  );
}


// ---------------------------------------------------------------------------------------------------
// Rides: the starter library and your own, filtered by where from, type, length and level.

const levelText = (w: LibraryWorkout) => (w.category === "recovery" || w.category === "tests" ? "" : ` · L${w.level}`);
const rideLine = (w: LibraryWorkout) => `${formatTime(w.duration)} · TSS ${Math.round(w.stress)}${levelText(w)}`;

/** One of My workouts, as the list sees it; those without a zone the engine can name list as endurance. */
function mineItem(c: CustomWorkout, favorites: string[]): BrowseItem {
  const w: LibraryWorkout = customLibraryWorkout(c.id, c.workout) ?? {
    id: c.id,
    custom: true,
    category: "endurance",
    zone: "endurance",
    level: 1,
    description: "One of your workouts.",
    workout: c.workout,
    duration: workoutDuration(c.workout),
    stress: plannedStress(c.workout),
  };
  return { key: customKey(c.id), workout: w, source: "mine", favorite: favorites.includes(customKey(c.id)) };
}

function RideWorkouts({ saved, ftp, days, levels, slots, favorites, heart }: Fav & { saved: CustomWorkout[]; ftp: number | null; days: Day[]; levels: Levels; slots: PlanSlot[] }) {
  const [f, setF] = useKept<Filters>("RideWorkouts.f", NO_FILTERS);
  const [sort, setSort] = useKept<Sort>("RideWorkouts.sort", "plan");
  const [open, setOpen] = useState<BrowseItem | null>(null);

  const all = useMemo<BrowseItem[]>(
    () => [
      ...WORKOUT_LIBRARY.map((w): BrowseItem => ({ key: libraryKey(w.id), workout: w, source: "library", favorite: favorites.includes(libraryKey(w.id)) })),
      ...saved.map((c) => mineItem(c, favorites)),
    ],
    [saved, favorites],
  );
  const b = useMemo(() => browse(all, f, levels, slots, sort, LIBRARY_CATEGORIES), [all, f, levels, slots, sort]);

  const groups: Group<string>[] = [
    { title: "Show", options: SOURCES, labels: SOURCE_LABELS, counts: b.counts.sources, picked: f.sources, onPick: (sources) => setF({ ...f, sources: sources as Filters["sources"] }) },
    { title: "Type", options: LIBRARY_CATEGORIES, labels: LIBRARY_CATEGORY_LABELS, counts: b.counts.types, picked: f.types, onPick: (types) => setF({ ...f, types: types as Filters["types"] }) },
    { title: "Length", options: LENGTHS, labels: LENGTH_LABELS, counts: b.counts.lengths, picked: f.lengths, onPick: (lengths) => setF({ ...f, lengths: lengths as Filters["lengths"] }) },
    { title: "Level", options: LEVEL_BANDS, labels: LEVEL_BAND_LABELS, counts: b.counts.levels, picked: f.levels, onPick: (lv) => setF({ ...f, levels: lv as Filters["levels"] }) },
  ];
  const typed = f.types.length !== 1;

  const coachMade = useMemo(() => new Set(saved.filter((c) => c.fromCoach).map((c) => customKey(c.id))), [saved]);

  return (
    <Browser
      query={f.query}
      onQuery={(query) => setF({ ...f, query })}
      placeholder="Search workouts"
      groups={groups}
      picked={filterCount(f)}
      onClear={() => setF({ ...NO_FILTERS, query: f.query })}
      top={
        <>
          <Count n={b.items.length} of={all.length} noun="workouts" />
          <Select aria-label="Sort" value={sort} onChange={(v) => setSort(v as Sort)} className={`${input} ml-auto w-40`}>
            {SORTS.map((s) => (
              <option key={s} value={s}>
                {SORT_LABELS[s]}
              </option>
            ))}
          </Select>
        </>
      }
    >
      {b.items.length ? (
        <List>
          {b.items.map((i) => (
            <WorkoutRow
              key={i.key}
              name={i.workout.workout.name}
              line={`${typed && i.source === "library" ? `${LIBRARY_CATEGORY_LABELS[i.workout.category]} · ` : ""}${rideLine(i.workout)}`}
              workout={i.workout.workout}
              tag={i.fits ? `${i.fits.label} on your plan` : coachMade.has(i.key) ? "From your coach" : null}
              onOpen={() => setOpen(i)}
              actions={heart(i.key, i.workout.workout.name)}
            />
          ))}
        </List>
      ) : (
        <p className="py-4 text-sm text-muted">{f.sources.includes("mine") && !saved.length ? "Nothing saved yet. Ask your coach for one, or build or import one on the Ride page." : "No workouts match."}</p>
      )}

      {open && (
        <WorkoutSheet
          name={open.workout.workout.name}
          line={`${open.source === "library" ? `${LIBRARY_CATEGORY_LABELS[open.workout.category]} · ` : ""}${rideLine(open.workout)}`}
          workout={open.workout.workout}
          description={open.source === "library" ? open.workout.description : coachMade.has(open.key) ? "From your coach." : undefined}
          ftp={ftp}
          onClose={() => setOpen(null)}
        >
          <Link href={`/ride?workout=${encodeURIComponent(open.key)}`} className={button.primary}>
            Ride now
          </Link>
          <AddToDay days={days} add={(date) => saveDayFixed(date, open.key)} />
          {heart(open.key, open.workout.workout.name)}
        </WorkoutSheet>
      )}
    </Browser>
  );
}

// ---------------------------------------------------------------------------------------------------
// Runs: Lactic's heart rate runs, by type and length.

const runKey = (r: RunWorkout) => `run:${r.id}`;
const runMinutes = (r: RunWorkout) => Math.round(runSeconds(r) / 60);

function RunWorkouts({ days, runThreshold, planned, favorites, heart }: Fav & { days: Day[]; runThreshold: number | null; planned: { id: string; label: string }[] }) {
  const [types, setTypes] = useKept<RunType[]>("RunWorkouts.types", []);
  const [lengths, setLengths] = useKept<Length[]>("RunWorkouts.lengths", []);
  const [favOnly, setFavOnly] = useKept<"favorites"[]>("RunWorkouts.favOnly", []);
  const [query, setQuery] = useKept("RunWorkouts.query", "");
  const [open, setOpen] = useState<RunWorkout | null>(null);

  const pass = (r: RunWorkout, skip?: "types" | "lengths" | "fav") =>
    (skip === "types" || !types.length || types.includes(runType(r.id))) &&
    (skip === "lengths" || !lengths.length || lengths.includes(lengthOf(runSeconds(r)))) &&
    (skip === "fav" || !favOnly.length || favorites.includes(runKey(r))) &&
    (!query.trim() || r.name.toLowerCase().includes(query.trim().toLowerCase()));
  const shown = RUN_LIBRARY.filter((r) => pass(r));
  const count = <K extends string>(keys: readonly K[], skip: "types" | "lengths" | "fav", hit: (r: RunWorkout, k: K) => boolean) =>
    Object.fromEntries(keys.map((k) => [k, RUN_LIBRARY.filter((r) => pass(r, skip) && hit(r, k)).length])) as Record<K, number>;
  const tag = (r: RunWorkout) => planned.find((p) => p.id === r.id)?.label ?? null;
  const line = (r: RunWorkout) => `${runMinutes(r)} min · load ${Math.round(runStress(r))} · ${runTargetLabel(r, runThreshold)}`;

  const groups: Group<string>[] = [
    { title: "Show", options: ["favorites"], labels: { favorites: "Favorites" }, counts: count(["favorites"] as const, "fav", (r) => favorites.includes(runKey(r))), picked: favOnly, onPick: (v) => setFavOnly(v as "favorites"[]) },
    { title: "Type", options: RUN_TYPES, labels: RUN_TYPE_LABELS, counts: count(RUN_TYPES, "types", (r, t) => runType(r.id) === t), picked: types, onPick: (v) => setTypes(v as RunType[]) },
    { title: "Length", options: LENGTHS, labels: LENGTH_LABELS, counts: count(LENGTHS, "lengths", (r, l) => lengthOf(runSeconds(r)) === l), picked: lengths, onPick: (v) => setLengths(v as Length[]) },
  ];

  return (
    <Browser
      query={query}
      onQuery={setQuery}
      placeholder="Search runs"
      groups={groups}
      picked={types.length + lengths.length + favOnly.length}
      onClear={() => {
        setTypes([]);
        setLengths([]);
        setFavOnly([]);
      }}
      top={<Count n={shown.length} of={RUN_LIBRARY.length} noun="runs" />}
    >
      {shown.length ? (
        <List>
          {shown.map((r) => (
            <WorkoutRow
              key={r.id}
              name={r.name}
              line={line(r)}
              tag={tag(r) ? `${tag(r)} on your plan` : null}
              shape={<RunProfile run={r} thresholdHr={runThreshold} height={28} bare />}
              onOpen={() => setOpen(r)}
              actions={heart(runKey(r), r.name)}
            />
          ))}
        </List>
      ) : (
        <p className="py-4 text-sm text-muted">No runs match.</p>
      )}
      {open && (
        <WorkoutSheet name={open.name} line={line(open)} description={open.about} onClose={() => setOpen(null)} body={<div className="!mt-6"><RunProfile run={open} thresholdHr={runThreshold} height={96} /></div>}>
          <AddToDay days={days} add={(date) => addExtra({ date, kind: "run", minutes: runMinutes(open), via: "lactic", position: "before", run: open.id })} />
          {heart(runKey(open), open.name)}
        </WorkoutSheet>
      )}
    </Browser>
  );
}

// ---------------------------------------------------------------------------------------------------
// Lifts: starter routines (and your last lift again), then every exercise by muscle.

const liftKey = (r: LiftRoutine) => `lift:${r.id}`;
const MusclePills = ({ muscles }: { muscles: Muscle[] }) => (
  <div className="mt-2 flex flex-wrap gap-1">
    {muscles.map((m) => (
      <span key={m} className="rounded bg-raised px-2 py-0.5 text-xs text-muted">
        {m}
      </span>
    ))}
  </div>
);

function LiftWorkouts({ days, lastLift, focus, favorites, heart }: Fav & { days: Day[]; lastLift: { at: string; sets: LiftSet[] } | null; focus: "strength" | "core" }) {
  const ROUTINES = LIFT_ROUTINES.filter((r) => (focus === "core") === (r.group === "core"));
  const GROUPS = ROUTINE_GROUPS.filter((g) => g !== "flexibility" && (focus === "core") === (g === "core"));
  const [groupsPicked, setGroupsPicked] = useKept<RoutineGroup[]>(`LiftWorkouts.${focus}.groupsPicked`, []);
  const [muscles, setMuscles] = useKept<Muscle[]>(`LiftWorkouts.${focus}.muscles`, []);
  const [favOnly, setFavOnly] = useKept<"favorites"[]>(`LiftWorkouts.${focus}.favOnly`, []);
  const [query, setQuery] = useKept(`LiftWorkouts.${focus}.query`, "");
  const [open, setOpen] = useState<LiftRoutine | null>(null);

  const repeat = useMemo(() => {
    if (!lastLift) return null;
    const when = new Date(lastLift.at).toLocaleDateString(undefined, { month: "short", day: "numeric" });
    return routineFromLift(lastLift.sets, `Last lift again (${when})`);
  }, [lastLift]);
  const words = query.trim().toLowerCase();
  const routineHit = (r: LiftRoutine) =>
    (!groupsPicked.length || groupsPicked.includes(r.group)) &&
    (!muscles.length || routineMuscles(r).some((m) => muscles.includes(m))) &&
    (!favOnly.length || favorites.includes(liftKey(r))) &&
    (!words || r.name.toLowerCase().includes(words) || r.lifts.some((l) => l.name.toLowerCase().includes(words)));
  const routines = [...(repeat && !groupsPicked.length && !favOnly.length ? [repeat] : []), ...ROUTINES].filter(routineHit);
  const exercises = EXERCISES.filter((e) => (focus === "strength" || e.muscles.includes("Core")) && (!muscles.length || e.muscles.some((m) => muscles.includes(m))) && (!words || e.name.toLowerCase().includes(words)));

  const groups: Group<string>[] = [
    { title: "Show", options: ["favorites"], labels: { favorites: "Favorites" }, picked: favOnly, onPick: (v) => setFavOnly(v as "favorites"[]) },
    ...(GROUPS.length > 1 ? [{ title: "Routine", options: GROUPS, labels: ROUTINE_GROUP_LABELS, counts: Object.fromEntries(GROUPS.map((g) => [g, ROUTINES.filter((r) => r.group === g).length])) as Record<RoutineGroup, number>, picked: groupsPicked, onPick: (v: string[]) => setGroupsPicked(v as RoutineGroup[]) }] : []),
    ...(focus === "core" ? [] : [{ title: "Muscle", options: MUSCLES, labels: Object.fromEntries(MUSCLES.map((m) => [m, m])) as Record<Muscle, string>, counts: Object.fromEntries(MUSCLES.map((m) => [m, EXERCISES.filter((e) => e.muscles.includes(m)).length])) as Record<Muscle, number>, picked: muscles, onPick: (v: string[]) => setMuscles(v as Muscle[]) }]),
  ];
  const kind = (r: LiftRoutine): ExtraKind => (r.group === "core" ? "core" : "strength");

  return (
    <Browser
      query={query}
      onQuery={setQuery}
      placeholder="Search lifts"
      groups={groups}
      picked={groupsPicked.length + muscles.length + favOnly.length}
      onClear={() => {
        setGroupsPicked([]);
        setMuscles([]);
        setFavOnly([]);
      }}
      top={<Count n={routines.length} of={ROUTINES.length + (repeat ? 1 : 0)} noun="routines" />}
    >
      {routines.length ? (
        <List>
          {routines.map((r) => (
            <WorkoutRow
              key={r.id}
              name={r.name}
              line={`${r.minutes} min · ${r.lifts.length} lifts`}
              shape={
                <>
                  <p className="truncate text-left text-sm text-faint">{routineLine(r)}</p>
                  <MusclePills muscles={routineMuscles(r).slice(0, 5)} />
                </>
              }
              onOpen={() => setOpen(r)}
              actions={r.id === "repeat" ? undefined : heart(liftKey(r), r.name)}
            />
          ))}
        </List>
      ) : (
        <p className="py-4 text-sm text-muted">No routines match.</p>
      )}

      <h3 className="mt-8 mb-2 text-sm font-medium">
        Exercises <span className="num font-normal text-muted">{exercises.length}</span>
      </h3>
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
        {exercises.map((e) => (
          <li key={e.name} className="rounded-md border border-line bg-surface px-3 py-2">
            <div className="truncate text-sm">{e.name}</div>
            <div className="truncate text-xs text-faint">{e.muscles.join(", ")}</div>
          </li>
        ))}
      </ul>

      {open && (
        <WorkoutSheet
          name={open.name}
          line={`${open.minutes} min · ${open.lifts.length} lifts`}
          description={open.about || undefined}
          onClose={() => setOpen(null)}
          body={
            <div className="!mt-6 space-y-3">
              <ul className="divide-y divide-rule border-y border-rule text-sm">
                {open.lifts.map((l) => (
                  <li key={l.name} className="flex justify-between py-2">
                    <span>{l.name}</span>
                    <span className="num text-muted">
                      {l.sets} × {l.seconds ? `${l.seconds} s` : l.reps}
                    </span>
                  </li>
                ))}
              </ul>
              <MusclePills muscles={routineMuscles(open)} />
            </div>
          }
        >
          <Link href={`/lift?routine=${open.id === "repeat" ? "last" : open.id}`} className={button.primary}>
            Start now
          </Link>
          <AddToDay days={days} add={(date) => addExtra({ date, kind: kind(open), minutes: open.minutes, via: "lactic", position: "after", routine: open.id === "repeat" ? open : open.id })} />
          {open.id !== "repeat" && heart(liftKey(open), open.name)}
        </WorkoutSheet>
      )}
    </Browser>
  );
}

// ---------------------------------------------------------------------------------------------------
// Flexibility: yoga and stretching sessions, to do now or put on a day. Any app or class works too: the
// session you record comes back in.

function FlexWorkouts({ days, favorites, heart }: Fav & { days: Day[] }) {
  const [open, setOpen] = useState<LiftRoutine | null>(null);
  const [favOnly, setFavOnly] = useKept<"favorites"[]>("FlexWorkouts.favOnly", []);
  const [query, setQuery] = useKept("FlexWorkouts.query", "");
  const words = query.trim().toLowerCase();
  const routines = FLEX_ROUTINES.filter((r) => (!favOnly.length || favorites.includes(liftKey(r))) && (!words || r.name.toLowerCase().includes(words) || r.lifts.some((l) => l.name.toLowerCase().includes(words))));
  const line = (r: LiftRoutine) => `${r.minutes} min · ${r.about}`;
  return (
    <Browser
      query={query}
      onQuery={setQuery}
      placeholder="Search flexibility"
      groups={[{ title: "Show", options: ["favorites"], labels: { favorites: "Favorites" }, picked: favOnly, onPick: (v) => setFavOnly(v as "favorites"[]) }]}
      picked={favOnly.length}
      onClear={() => setFavOnly([])}
      top={<Count n={routines.length} of={FLEX_ROUTINES.length} noun="sessions" />}
    >
      <List>
        {routines.map((r) => (
          <WorkoutRow key={r.id} name={r.name} line={line(r)} onOpen={() => setOpen(r)} actions={heart(liftKey(r), r.name)} />
        ))}
      </List>
      <p className="mt-4 text-sm text-muted">Or use any app or class. The session you record comes back in.</p>
      {open && (
        <WorkoutSheet
          name={open.name}
          line={`${open.minutes} min`}
          description={open.about}
          onClose={() => setOpen(null)}
          body={
            <ul className="!mt-6 divide-y divide-rule border-y border-rule text-sm">
              {open.lifts.map((l) => (
                <li key={l.name} className="flex justify-between py-2">
                  <span>{l.name}</span>
                  <span className="num text-muted">
                    {l.sets} × {l.seconds} s
                  </span>
                </li>
              ))}
            </ul>
          }
        >
          <AddToDay days={days} add={(date) => addExtra({ date, kind: "yoga", minutes: open.minutes, via: "lactic", position: "after", routine: open.id })} />
          {heart(liftKey(open), open.name)}
        </WorkoutSheet>
      )}
    </Browser>
  );
}

// ---------------------------------------------------------------------------------------------------
// Hyrox: the race-specific sessions, for athletes with a Hyrox on the calendar.

function HyroxWorkouts({ days, heart }: Fav & { days: Day[] }) {
  const [open, setOpen] = useState<HyroxWorkout | null>(null);
  const line = (w: HyroxWorkout) => `${hyroxMinutes(w)} min · ${stationsOf(w)}`;
  return (
    <>
      <Count n={HYROX_LIBRARY.length} of={HYROX_LIBRARY.length} noun="sessions" />
      <List>
        {HYROX_LIBRARY.map((w) => (
          <WorkoutRow key={w.id} name={w.name} line={line(w)} onOpen={() => setOpen(w)} actions={heart(`hyrox:${w.id}`, w.name)} />
        ))}
      </List>
      {open && (
        <WorkoutSheet name={open.name} line={line(open)} description={open.about} onClose={() => setOpen(null)} body={<div className="!mt-6"><HyroxSteps workout={open} /></div>}>
          <AddToDay days={days} add={(date) => addExtra({ date, kind: "hyrox", minutes: hyroxMinutes(open), via: "lactic", position: "before", run: open.id })} />
          {heart(`hyrox:${open.id}`, open.name)}
        </WorkoutSheet>
      )}
    </>
  );
}
