// The ride field editor's changes to a layout's ride pages: set a slot, swap two, change a page's
// template, add, rename, move and delete pages, and split free ride or the overlay off the workout
// pages (or put them back to following). Each returns a new value and leaves its input alone, so
// the editor can keep every step for Undo.
//
// Pure, so it tests in Node.

import { PAGE_TEMPLATES, canBeWide, defaultLayout, fitFields, slotsUsed, type FieldRef, type Layout, type PageTemplate, type RidePage } from "../sdk/layout";
import type { FieldSetId } from "../sdk/layout-edit";

export type RideSets = Layout["ride"];

/** Pages per set, as the layout parser allows. */
export const MAX_PAGES = 8;

/** Whether a set uses the workout pages (review U4: one set by default). */
export const follows = (ride: RideSets, set: FieldSetId): boolean => set !== "workout" && ride[set] === "follow";

/** The pages a set shows. */
export function pagesOf(ride: RideSets, set: FieldSetId): RidePage[] {
  if (set === "workout") return ride.workout.pages;
  const s = ride[set];
  return s === "follow" ? ride.workout.pages : s.pages;
}

/** The ride sets with `set`'s pages replaced (a following set is split off by this). */
export function withPages(ride: RideSets, set: FieldSetId, pages: RidePage[]): RideSets {
  const next = structuredClone(ride);
  if (set === "workout") next.workout = { pages };
  else next[set] = { pages };
  return next;
}

/** Gives a set its own copy of the workout pages, to change separately. */
export const splitOff = (ride: RideSets, set: Exclude<FieldSetId, "workout">): RideSets => withPages(ride, set, structuredClone(ride.workout.pages));

/** Puts a set back to following the workout pages. */
export function follow(ride: RideSets, set: Exclude<FieldSetId, "workout">): RideSets {
  const next = structuredClone(ride);
  next[set] = "follow";
  return next;
}

function changePage(ride: RideSets, set: FieldSetId, page: number, change: (p: RidePage) => RidePage): RideSets {
  const pages = structuredClone(pagesOf(ride, set));
  if (!pages[page]) return ride;
  pages[page] = change(pages[page]);
  return withPages(ride, set, pages);
}

/**
 * Puts a field in a slot. A slot past the page's last field fills the first empty one instead, so
 * a page never has holes; null takes the field out and moves the later ones up.
 */
export function setSlot(ride: RideSets, set: FieldSetId, page: number, slot: number, field: FieldRef | null): RideSets {
  return changePage(ride, set, page, (p) => {
    const fields = [...p.fields];
    const { wide: _, ...plain } = field ?? {};
    if (field === null) fields.splice(slot, 1);
    // A wide slot stays wide with whatever it shows next.
    else if (slot < fields.length) fields[slot] = (fields[slot].wide ? { ...plain, wide: true } : plain) as FieldRef;
    else if (slotsUsed(fields) < PAGE_TEMPLATES[p.template]) fields.push(plain as FieldRef);
    return { ...p, fields };
  });
}

/** Swaps two filled slots (drag and drop, or Move earlier and later). */
export function swapSlots(ride: RideSets, set: FieldSetId, page: number, a: number, b: number): RideSets {
  return changePage(ride, set, page, (p) => {
    if (a === b || !p.fields[a] || !p.fields[b]) return p;
    const fields = [...p.fields];
    [fields[a], fields[b]] = [fields[b], fields[a]];
    return { ...p, fields };
  });
}

/** A new template keeps the fields that fit; Undo brings back any it drops. */
export const setTemplate = (ride: RideSets, set: FieldSetId, page: number, template: PageTemplate): RideSets =>
  changePage(ride, set, page, (p) => ({ ...p, template, fields: fitFields(template, p.fields) }));

/** Whether the field in `slot` can be made wide: a grid page with a slot to spare. */
export function canWiden(page: RidePage, slot: number): boolean {
  const f = page.fields[slot];
  return !!f && !f.wide && canBeWide(page.template) && slotsUsed(page.fields) < PAGE_TEMPLATES[page.template];
}

/** Makes a field wide (two slots side by side) or normal again. Does nothing when it doesn't fit. */
export function setWide(ride: RideSets, set: FieldSetId, page: number, slot: number, wide: boolean): RideSets {
  const p = pagesOf(ride, set)[page];
  const f = p?.fields[slot];
  if (!f || !!f.wide === wide || (wide && !canWiden(p, slot))) return ride;
  return changePage(ride, set, page, (q) => {
    const fields = [...q.fields];
    const { wide: _, ...plain } = fields[slot];
    fields[slot] = (wide ? { ...plain, wide: true } : plain) as FieldRef;
    return { ...q, fields };
  });
}

/** Sets the rider's picks for one option of a plugin field. */
export function setOption(ride: RideSets, fieldId: string, option: string, picks: string[]): RideSets {
  const next = structuredClone(ride);
  next.options = { ...next.options, [fieldId]: { ...next.options?.[fieldId], [option]: picks } };
  return next;
}

export const renamePage = (ride: RideSets, set: FieldSetId, page: number, name: string): RideSets =>
  changePage(ride, set, page, (p) => ({ ...p, name: name.slice(0, 24) }));

/** A new, empty four-field page at the end, named "Page N". */
export function addPage(ride: RideSets, set: FieldSetId): RideSets {
  const pages = pagesOf(ride, set);
  if (pages.length >= MAX_PAGES) return ride;
  return withPages(ride, set, [...structuredClone(pages), { name: `Page ${pages.length + 1}`, template: "four", fields: [] }]);
}

/** Deletes a page; the last page can't go. */
export function deletePage(ride: RideSets, set: FieldSetId, page: number): RideSets {
  const pages = pagesOf(ride, set);
  if (pages.length < 2 || !pages[page]) return ride;
  return withPages(ride, set, structuredClone(pages.filter((_, i) => i !== page)));
}

/** Moves a page one place earlier (-1) or later (1). */
export function movePage(ride: RideSets, set: FieldSetId, page: number, step: 1 | -1): RideSets {
  const pages = structuredClone(pagesOf(ride, set));
  const to = page + step;
  if (!pages[page] || !pages[to]) return ride;
  [pages[page], pages[to]] = [pages[to], pages[page]];
  return withPages(ride, set, pages);
}

/** Lactic standard: one standard page, followed by free ride and the overlay. */
export const standardSets = (): RideSets => defaultLayout().ride;

/** Every field in every set, for working out values once a second. */
export function allFields(ride: RideSets): FieldRef[] {
  return (["workout", "free", "overlay"] as const).flatMap((s) => pagesOf(ride, s).flatMap((p) => p.fields));
}

/** Fields a virtual route ride shows; the ride's totals that make room for them, in order. */
const ROUTE_FIELDS = ["virtual.speed", "virtual.distance"];
const ROUTE_ROOM = ["so_far.np", "so_far.kj", "so_far.cadence", "so_far.heart_rate"];
/** What a head unit leads with on a route: the grade and how far to the top (or the finish). */
export const HEAD_UNIT_FIELDS = ["route.grade", "route.to_go"];
const HEAD_UNIT_DROPS = ["power.3s", "so_far.power", "so_far.np", "so_far.kj"];

const hasMetric = (pages: RidePage[], id: string) => pages.some((p) => p.fields.some((f) => "metric" in f && f.metric === id));

/**
 * A route ride's pages: unless the rider already has Speed and Distance on a page, the first page
 * swaps ride totals for them (and adds them where the page has room).
 */
export function withRouteFields(pages: RidePage[], ids: readonly string[] = ROUTE_FIELDS): RidePage[] {
  const missing = ids.filter((id) => !hasMetric(pages, id));
  if (!missing.length || !pages.length) return pages;
  const first = structuredClone(pages[0]);
  for (const id of missing) {
    const at = first.fields.findIndex((f) => "metric" in f && ROUTE_ROOM.includes(f.metric));
    if (at >= 0) first.fields[at] = { metric: id };
    else if (slotsUsed(first.fields) < PAGE_TEMPLATES[first.template]) first.fields.push({ metric: id });
  }
  return [first, ...pages.slice(1)];
}

/**
 * The overlay on a route the trainer follows, like a head unit: Grade, To the top and Power lead the
 * first page (3s power and the ride's averages make room), unless the rider has put Grade and To the top on
 * a page themselves (then Speed and Distance join as on the Ride page). Six numbers leave the road
 * in the middle room to read.
 */
export function withHeadUnitFields(pages: RidePage[]): RidePage[] {
  const missing = HEAD_UNIT_FIELDS.filter((id) => !hasMetric(pages, id));
  if (!missing.length || !pages.length) return withRouteFields(pages);
  const first = structuredClone(pages[0]);
  const room = PAGE_TEMPLATES[first.template];
  // Power right after them. 3s power and the ride's averages go: Power already says the first, and
  // the strip needs the room for the road more than the others.
  const rest = first.fields.filter((f) => !("metric" in f && HEAD_UNIT_DROPS.includes(f.metric)));
  const power = rest.findIndex((f) => "metric" in f && f.metric === "power");
  const lead = power >= 0 ? rest.splice(power, 1) : [];
  const fields = [...missing.map((metric) => ({ metric }) as FieldRef), ...lead, ...rest];
  // Make room by dropping ride totals first, then whatever falls off the end.
  while (slotsUsed(fields) > room) {
    const at = fields.findIndex((f) => "metric" in f && ROUTE_ROOM.includes(f.metric));
    fields.splice(at >= 0 ? at : fields.length - 1, 1);
  }
  first.fields = fields;
  return [first, ...pages.slice(1)];
}
