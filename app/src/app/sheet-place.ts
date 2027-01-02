// A ride or a Health number opens as a sheet over the page it was tapped on, which stays as it was
// underneath. Its address is the sheet's own; the page underneath travels in the router's state, so
// Back, × and a reload all know it.

import type { Location } from "react-router";

interface SheetState {
  /** The page underneath. */
  over: Location;
  /** How many steps back it is: a sheet can lead to another. */
  depth: number;
}

/** Pages that open as a sheet when they're reached from a link in the app. */
export const isSheetPath = (to: string) => /^\/(rides\/[^/?#]+|health\/[^/?#]+|progress\/vo2max)\/?(\?|#|$)/.test(to);

const stateOf = (location: Location): SheetState | null => {
  const s = location.state as Partial<SheetState> | null;
  return s?.over && typeof s.depth === "number" && isSheetPath(location.pathname) ? (s as SheetState) : null;
};

/** The page under the sheet that's open, or null when a page is open by itself. */
export const pageUnder = (location: Location): Location | null => stateOf(location)?.over ?? null;

/** Steps back to close the sheet, however many it led to. */
export const sheetDepth = (location: Location): number => stateOf(location)?.depth ?? 1;

/** What a link from `from` to `to` carries: the page to keep underneath, or nothing for a page of its own. */
export function sheetState(from: Location, to: string, replace = false): SheetState | undefined {
  if (!isSheetPath(to)) return undefined;
  const open = stateOf(from);
  if (open) return { over: open.over, depth: replace ? open.depth : open.depth + 1 };
  // Replacing a page that's open by itself leaves nothing to put a sheet over.
  return replace ? undefined : { over: from, depth: 1 };
}

/** The page to show at `location`: the one already there while a sheet opens, changes or closes over it. */
export function pageShown(last: { location: Location; page: Location }, location: Location): Location {
  const under = pageUnder(location);
  const next = under ?? location;
  // An address typed or set directly has no key of its own, so a key alone doesn't tell two pages apart.
  const same = next.key === last.page.key && next.pathname === last.page.pathname;
  return same && (under || pageUnder(last.location)) ? last.page : next;
}
