// The phone's interval alerts: a chime and buzz a few seconds before each change of target, so a
// rider watching something else on the phone (Lactic in the background, a show full screen) knows
// what's coming. Worked out here from the ride; the phone schedules them ahead (Swift as local
// notifications, Kotlin on a timer in the ride's service), so they go off on time even when the
// web view isn't running. Pure, so it tests in Node.

import { segmentRoles } from "../engine/segment-roles";
import { intervals, type Workout } from "../engine/workout";
import { describeTarget, formatTime } from "../format";

export type AlertMode = "sound" | "vibrate" | "off";
export const ALERT_MODE_PREF = "ride.alerts";
export const ALERT_LEAD_PREF = "ride.alertLead";
export const ALERT_LEADS = [5, 10, 20] as const;
export const DEFAULT_LEAD = 10;
/** iOS keeps 64 waiting notifications per app; leave room for the ride-end one and others. */
export const MAX_ALERTS = 40;

export function readMode(value: string | null): AlertMode {
  return value === "vibrate" || value === "off" ? value : "sound";
}

export function readLead(value: string | null): number {
  const n = Number(value);
  return (ALERT_LEADS as readonly number[]).includes(n) ? n : DEFAULT_LEAD;
}

export interface IntervalAlert {
  /** Stable for this change of this workout, so a reschedule replaces rather than repeats it. */
  id: string;
  /** When it goes off, seconds since 1970. */
  at: number;
  /** "Threshold in 10 s" */
  title: string;
  /** "280 W for 8:00" */
  body: string;
}

export interface AlertRide {
  workout: Workout;
  ftp: number;
  /** Seconds into the workout. */
  position: number;
  running: boolean;
  /** Free ERG has no intervals to warn about. */
  free: boolean;
  finished: boolean;
  ended: boolean;
}

function hash(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

/**
 * The alerts still ahead, soonest first: one `lead` seconds before each interval whose target
 * differs from the one before it. None while paused, done, in free ERG or with alerts off.
 * `now` is in milliseconds.
 */
export function intervalAlerts(ride: AlertRide | null, now: number, mode: AlertMode, lead: number = DEFAULT_LEAD): IntervalAlert[] {
  if (!ride || mode === "off" || !ride.running || ride.free || ride.finished || ride.ended) return [];
  const all = intervals(ride.workout);
  const roles = segmentRoles(ride.workout);
  const key = hash(`${ride.workout.name}|${ride.ftp}|${ride.workout.segments.map((s) => JSON.stringify(s)).join(",")}`);
  const nowS = now / 1000;
  const alerts: IntervalAlert[] = [];
  for (let i = 1; i < all.length && alerts.length < MAX_ALERTS; i++) {
    const before = all[i - 1];
    const next = all[i];
    const target = describeTarget(next, ride.ftp);
    if (target === describeTarget(before, ride.ftp)) continue;
    // Never before the interval ahead of it starts. Kept a couple of seconds after it goes off,
    // so a list sent just then doesn't take it back from the phone as it fires.
    const fireAt = Math.max(before.start, next.start - lead);
    const ahead = next.start - fireAt;
    if (fireAt < ride.position - 2 || ahead < 1) continue;
    const name = roles[next.index] ?? "Next interval";
    alerts.push({
      id: `${key}.${i}`,
      at: Math.round(nowS + (fireAt - ride.position)),
      title: `${name} in ${Math.round(ahead)} s`,
      body: `${target === "all out" ? "All out" : target} for ${formatTime(next.end - next.start)}`,
    });
  }
  return alerts;
}

/**
 * Whether the phone needs the new list: different alerts, a different mode, or a moment moved by
 * more than 2 seconds (a skip, a pause, an Extend). Not for the second-by-second drift.
 */
export function alertsChanged(last: { mode: AlertMode; alerts: IntervalAlert[] } | null, mode: AlertMode, alerts: IntervalAlert[]): boolean {
  if (!last) return alerts.length > 0;
  if (last.mode !== mode || last.alerts.length !== alerts.length) return true;
  return alerts.some((a, i) => a.id !== last.alerts[i].id || a.title !== last.alerts[i].title || Math.abs(a.at - last.alerts[i].at) > 2);
}
