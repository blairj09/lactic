// Browsing workouts on Plan → Workouts: the filters in the sidebar (where it comes from, type,
// length, level), how many each choice would show, and which workouts fit a day already on the plan.
// Pure: no browser or Node APIs.

import type { Levels, Zone } from "./library";
import { fitsSlot, type LibraryCategory, type LibraryWorkout } from "./workout-library";

export const SOURCES = ["library", "favorites", "mine"] as const;
export type Source = (typeof SOURCES)[number];
export const SOURCE_LABELS: Record<Source, string> = { library: "Library", favorites: "Favorites", mine: "Mine" };

export const LENGTHS = ["short", "medium", "long", "veryLong"] as const;
export type Length = (typeof LENGTHS)[number];
export const LENGTH_LABELS: Record<Length, string> = { short: "Under 45 min", medium: "45–75 min", long: "75 min–2 h", veryLong: "Over 2 h" };

/** Which length a workout of this many seconds falls in. */
export function lengthOf(seconds: number): Length {
  const m = seconds / 60;
  if (m < 45) return "short";
  if (m <= 75) return "medium";
  if (m <= 120) return "long";
  return "veryLong";
}

export const LEVEL_BANDS = ["easier", "around", "harder"] as const;
export type LevelBand = (typeof LEVEL_BANDS)[number];
export const LEVEL_BAND_LABELS: Record<LevelBand, string> = { easier: "Easier than yours", around: "Around yours", harder: "Harder than yours" };

/** How far from your level still counts as around it. */
const AROUND = 1;

/** Where a workout sits against your level in its zone; null for recovery spins and tests, which have no level to match. */
export function levelBand(w: Pick<LibraryWorkout, "category" | "zone" | "level">, levels: Levels): LevelBand | null {
  if (w.category === "recovery" || w.category === "tests") return null;
  const diff = w.level - levels[w.zone];
  return diff < -AROUND ? "easier" : diff > AROUND ? "harder" : "around";
}

export const SORTS = ["plan", "shortest", "longest", "easiest", "hardest"] as const;
export type Sort = (typeof SORTS)[number];
export const SORT_LABELS: Record<Sort, string> = { plan: "Fits your plan", shortest: "Shortest", longest: "Longest", easiest: "Easiest", hardest: "Hardest" };

/** A workout in the list: what it is, and where it comes from. */
export interface BrowseItem {
  key: string;
  workout: LibraryWorkout;
  /** Starter library or one of yours; favorites are kept apart, since either can be one. */
  source: "library" | "mine";
  favorite: boolean;
}

/** A coming day the plan has a ride on: what a workout must be to stand in for it. */
export interface PlanSlot {
  date: string;
  /** Short, for the tag: "Thu". */
  label: string;
  zone: Zone;
  level: number;
  /** Seconds. */
  duration: number;
}

export interface Filters {
  /** Empty means every one; picking several shows any of them. The same for the others. */
  sources: Source[];
  types: LibraryCategory[];
  lengths: Length[];
  levels: LevelBand[];
  query: string;
}

export const NO_FILTERS: Filters = { sources: [], types: [], lengths: [], levels: [], query: "" };

export const filterCount = (f: Filters) => f.sources.length + f.types.length + f.lengths.length + f.levels.length;

type Facet = "sources" | "types" | "lengths" | "levels" | "query";

function passes(item: BrowseItem, f: Filters, levels: Levels, skip?: Facet): boolean {
  const w = item.workout;
  if (skip !== "sources" && f.sources.length && !f.sources.some((s) => (s === "favorites" ? item.favorite : s === item.source))) return false;
  if (skip !== "types" && f.types.length && !f.types.includes(w.category)) return false;
  if (skip !== "lengths" && f.lengths.length && !f.lengths.includes(lengthOf(w.duration))) return false;
  if (skip !== "levels" && f.levels.length) {
    const band = levelBand(w, levels);
    if (!band || !f.levels.includes(band)) return false;
  }
  const words = f.query.trim().toLowerCase();
  if (skip !== "query" && words && !w.workout.name.toLowerCase().includes(words)) return false;
  return true;
}

/** The first coming day each workout could stand in for, by key. */
export function planFits(items: BrowseItem[], slots: PlanSlot[]): Map<string, PlanSlot> {
  const out = new Map<string, PlanSlot>();
  const sorted = [...slots].sort((a, b) => a.date.localeCompare(b.date));
  for (const item of items) {
    const slot = sorted.find((s) => fitsSlot(item.workout, s.zone, s.level, s.duration));
    if (slot) out.set(item.key, slot);
  }
  return out;
}

export interface Browse {
  items: (BrowseItem & { fits: PlanSlot | null })[];
  /** How many each choice would show with the other filters as they are. */
  counts: {
    sources: Record<Source, number>;
    types: Record<LibraryCategory, number>;
    lengths: Record<Length, number>;
    levels: Record<LevelBand, number>;
  };
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

const tally = <K extends string>(keys: readonly K[], items: BrowseItem[], hit: (item: BrowseItem, key: K) => boolean) =>
  Object.fromEntries(keys.map((k) => [k, items.filter((i) => hit(i, k)).length])) as Record<K, number>;

/** The workouts that pass the filters, sorted, with counts for every choice in the sidebar. */
export function browse(all: BrowseItem[], f: Filters, levels: Levels, slots: PlanSlot[], sort: Sort, categories: readonly LibraryCategory[]): Browse {
  const fits = planFits(all, slots);
  const shown = all.filter((i) => passes(i, f, levels)).map((i) => ({ ...i, fits: fits.get(i.key) ?? null }));
  const away = (w: LibraryWorkout) => Math.abs(w.level - levels[w.zone]);
  const by: Record<Sort, (a: (typeof shown)[number], b: (typeof shown)[number]) => number> = {
    plan: (a, b) => cmp(a.fits?.date ?? "9999", b.fits?.date ?? "9999") || Number(b.favorite) - Number(a.favorite) || away(a.workout) - away(b.workout),
    shortest: (a, b) => a.workout.duration - b.workout.duration,
    longest: (a, b) => b.workout.duration - a.workout.duration,
    easiest: (a, b) => a.workout.stress - b.workout.stress,
    hardest: (a, b) => b.workout.stress - a.workout.stress,
  };
  // Stable: ties keep the library's own order.
  const items = shown.map((x, i) => [x, i] as const).sort(([a, i], [b, j]) => by[sort](a, b) || i - j).map(([x]) => x);
  const without = (facet: Facet) => all.filter((i) => passes(i, f, levels, facet));
  return {
    items,
    counts: {
      sources: tally(SOURCES, without("sources"), (i, s) => (s === "favorites" ? i.favorite : i.source === s)),
      types: tally(categories, without("types"), (i, c) => i.workout.category === c),
      lengths: tally(LENGTHS, without("lengths"), (i, l) => lengthOf(i.workout.duration) === l),
      levels: tally(LEVEL_BANDS, without("levels"), (i, b) => levelBand(i.workout, levels) === b),
    },
  };
}

export const RUN_TYPES = ["easy", "long", "speed", "tempo", "threshold"] as const;
export type RunType = (typeof RUN_TYPES)[number];
export const RUN_TYPE_LABELS: Record<RunType, string> = { easy: "Easy", long: "Long", speed: "Hills and strides", tempo: "Tempo", threshold: "Threshold" };

/** What kind of run a run workout is, from its id. */
export function runType(id: string): RunType {
  if (id.startsWith("long")) return "long";
  if (id.startsWith("hills") || id.startsWith("strides")) return "speed";
  if (id.startsWith("tempo") || id.startsWith("progression")) return "tempo";
  if (id.startsWith("threshold")) return "threshold";
  return "easy";
}
