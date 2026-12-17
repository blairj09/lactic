// Whether the tour is showing, and where it is. It's offered once on first open and again from
// Settings → Getting started and Today's "Finish setting up"; a setting remembers it was seen.

import { useSyncExternalStore } from "react";
import { isPhone } from "~/platform/native";
import { setSetting } from "~/settings/store";

export const TOUR_DONE = "tour.done";
/** A phone's own copy: "phone." settings stay on the device, so a phone paired with a computer that
 *  already saw the tour still offers it once, laid out for the phone. */
export const PHONE_TOUR_DONE = "phone.tour.done";

/** The setting that says this device has seen the tour. */
export const tourDoneKey = () => (isPhone() ? PHONE_TOUR_DONE : TOUR_DONE);

let step: number | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** Starts at the intro card; pass FIRST_STOP when the rider just asked for the tour, so it doesn't ask again. */
export function startTour(at = 0) {
  if (step !== null) return;
  step = at;
  emit();
}

export function goToStep(at: number) {
  step = at;
  emit();
}

export async function endTour() {
  step = null;
  emit();
  await setSetting(tourDoneKey(), true);
}

export function useTourStep(): number | null {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => void listeners.delete(l)),
    () => step,
  );
}
