// Update and keep riding: the ride screen, while a ride is under way, hands this a way to write down
// where the ride is. Just before an update restarts Lactic, the updater asks for it
// (keepRideForRestart), and a setting marks the ride to pick up. The next start finds the marker
// (takeResume) and reopens the Ride screen on it instead of offering it as an Unfinished ride.

import { getSetting, setSetting } from "~/settings/store";
import { RESUME_SETTING, freshMarker, type ResumeMarker } from "@/lib/ride/resume";

/** Writes the ride's checkpoint with its place and returns its start, or null when there's nothing to keep. */
type Keeper = () => Promise<string | null>;

let keeper: Keeper | null = null;
const listeners = new Set<() => void>();

/** The ride screen, while a ride can be kept: returns a function that takes it back. */
export function setRideKeeper(next: Keeper): () => void {
  keeper = next;
  listeners.forEach((l) => l());
  return () => {
    if (keeper !== next) return;
    keeper = null;
    listeners.forEach((l) => l());
  };
}

/** A ride is under way that an update would carry on. */
export function rideUnderway(): boolean {
  return keeper !== null;
}

export function subscribeRide(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Keeps the ride under way, if there is one, for the restart. True when one was kept. */
export async function keepRideForRestart(): Promise<boolean> {
  if (!keeper) return false;
  const startedAt = await keeper();
  if (!startedAt) return false;
  await setSetting(RESUME_SETTING, { startedAt, at: Date.now() } satisfies ResumeMarker);
  return true;
}

/** The ride to pick up after a restart, read once: the marker goes either way. */
export async function takeResume(now = Date.now()): Promise<ResumeMarker | null> {
  const raw = await getSetting<unknown>(RESUME_SETTING, null);
  if (raw === null) return null;
  await setSetting(RESUME_SETTING, null);
  return freshMarker(raw, now);
}

/** The update didn't install after all: the ride carries on here, so there's nothing to pick up. */
export async function forgetResume(): Promise<void> {
  await setSetting(RESUME_SETTING, null);
}
