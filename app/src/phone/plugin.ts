// The phone apps' native side (src-tauri/plugins/lactic-phone: Swift on the iPhone, Kotlin on
// Android): Apple Health or Health Connect, the pairing key in the phone's keystore, and the sealed
// link to the computer. Android's plugin also does Bluetooth (src/bluetooth/backend.ts).

import type { HealthWorkout } from "@/lib/engine/health-export";
import type { EndAlert } from "@/lib/ride/end-alert";
import type { DailyNotice } from "@/lib/daily-notices";
import type { AlertMode, IntervalAlert } from "@/lib/ride/interval-alerts";
import type { WatchRun } from "@/lib/engine/run-workouts";
import type { LiveActivityState } from "@/lib/ride/live-activity";
import type { WidgetSnapshot } from "@/lib/widget-snapshot";
import { invoke } from "~/platform/native";

/** A rejection from Swift arrives as a plain value or an object with a message; make it an Error that reads. */
export function readable(e: unknown): Error {
  if (e instanceof Error) return e;
  if (typeof e === "string") return new Error(e);
  if (e && typeof e === "object" && "message" in e && typeof e.message === "string") return new Error(e.message);
  try {
    return new Error(JSON.stringify(e));
  } catch {
    return new Error(String(e));
  }
}

const call = <T>(command: string, args?: Record<string, unknown>) =>
  invoke<T>(`plugin:lactic-phone|${command}`, args).catch((e: unknown) => {
    throw readable(e);
  });

export interface PhoneStatus {
  healthAvailable: boolean;
  /** The rider has seen the Health permission sheet (iOS never says what they allowed). */
  healthAsked: boolean;
  /** iOS hasn't asked about some of the Health types Lactic uses yet: reading them fails until it does. */
  healthToAsk?: boolean;
  /** Health reads from background wakes waiting to be imported here. */
  pending: number;
  /** Android 13 and older: Health Connect needs installing or updating from the Play Store. */
  healthInstall?: boolean;
  paired: { computer: string; deviceId: string; lastSentAt: number | null } | null;
}

export const phoneStatus = () => call<PhoneStatus>("status");
export const authorizeHealth = () => call<{ granted: boolean }>("authorize_health");
/** The last `days` days of Health, in the Lactic Shortcut's column format. */
export const readHealth = (days: number) => call<Record<string, unknown>>("read_health", { days });
export const takePending = () => call<{ id: string; body: Record<string, unknown> }[]>("take_pending");
export const ackPending = (ids: string[]) => call<void>("ack_pending", { ids });
export const saveWorkout = (workout: HealthWorkout) => call<{ saved: boolean; reason: string | null }>("save_workout", { ...workout });
/** Saves one weigh-in (kg, body fat 0 to 100) to Apple Health, unless it's there already. */
export const saveWeighIn = (w: { id: string; at: number; kg: number; fatPercent: number | null }) => call<{ saved: boolean; reason: string | null }>("save_weigh_in", { ...w });
/** Deletes extra copies of rides Lactic saved to Health more than once (last 60 days). */
export const removeDuplicateWorkouts = () => call<{ removed: number }>("remove_duplicate_workouts");
/** Pairs with the computer whose QR code (a https://lactic.fit/pair#... link) was scanned. */
export const pair = (url: string) => call<{ computer: string }>("pair", { url });
/** Adds a PNG (base64) to the phone's photos. */
export const saveImage = (name: string, data: string) => call<void>("save_image", { name, data });
/** Opens the phone's share sheet with a PNG (base64). */
export const shareImage = (name: string, data: string) => call<void>("share_image", { name, data });
export const unpair = () => call<void>("unpair");
/** One sealed request to the computer; resolves with its answer. */
export const send = <T>(kind: string, body: unknown, timeout?: number) => call<T>("send", { kind, body, timeout });

/**
 * Has the ride-end notification (with Extend and End buttons) waiting for `inSeconds` from now,
 * replacing any earlier one. Asks for notification permission the first time.
 */
export const scheduleRideEnd = (alert: EndAlert & { computer: string; workoutName: string; duration: number }) => call<void>("schedule_ride_end", { ...alert });
/** No ride end to tell about any more (paused, ended, closed): drops the waiting notification. */
export const cancelRideEnd = () => call<void>("cancel_ride_end");

/** Opens a sign-in page (Strava's) in the system sign-in sheet; resolves with the lactic:// address it came back to. */
export const webAuth = (url: string, scheme: string) => call<{ url: string }>("web_auth", { url, scheme });

/** Hands the home and lock screen widgets today's snapshot (widget-snapshot.ts) and has them redraw. */
export const saveWidget = (snapshot: WidgetSnapshot) => call<void>("save_widget", { json: JSON.stringify(snapshot) });

/** Replaces the waiting morning and evening notifications with these (an empty list drops them). */
export const scheduleDaily = (notices: DailyNotice[]) => call<void>("daily_notices", { notices });
/** Asks for notification permission if the phone hasn't been asked yet. */
export const noticesPermission = () => call<{ allowed: boolean }>("notices_permission");
/** Whether the app was opened from a morning or evening notification since last asked. */
export const dailyTapped = () => call<{ tapped: boolean }>("daily_tapped");

export interface WatchRunsStatus {
  /** "on": the runs are on the Watch. "ask": Apple's permission prompt hasn't been answered. "unsupported": older than iOS 17, or no Watch. */
  state: "on" | "ask" | "denied" | "unsupported";
  /** The planned runs the Watch has. */
  scheduled: string[];
}
/** Makes these the only planned runs in Apple Watch's Workout app (iPhone only). */
export const scheduleRuns = (runs: WatchRun[], ask: boolean) => call<WatchRunsStatus>("schedule_runs", { runs, ask });

/** Starts or updates the ride's Live Activity (lock screen and Dynamic Island). */
export const rideActivity = (state: LiveActivityState) => call<void>("ride_activity", { json: JSON.stringify(state) });
/**
 * Replaces the waiting interval alerts with these (an empty list drops them all). Asks for
 * notification permission the first time.
 */
export const rideAlerts = (alerts: IntervalAlert[], mode: AlertMode) => call<void>("ride_alerts", { alerts, mode });
/** Ends it: at once, or after a couple of minutes when the workout was done. */
export const endRideActivity = (linger: boolean) => call<void>("end_ride_activity", { linger });

/** A button on Android's ride notification, for the phone's own ride: a ride control and its arguments. */
export async function onRideControl(cb: (press: { name: string; args: unknown[] }) => void): Promise<() => void> {
  const core = await import("@tauri-apps/api/core");
  const listener = await core.addPluginListener("lactic-phone", "rideControl", cb);
  return () => void listener.unregister();
}

/** Called when a background wake read new Health data. */
export async function onHealthWake(cb: () => void): Promise<() => void> {
  const core = await import("@tauri-apps/api/core");
  const listener = await core.addPluginListener("lactic-phone", "health", cb);
  return () => void listener.unregister();
}

/** A lift finished on Apple Watch, waiting to be saved here. */
export interface WatchLiftDone {
  /** The draft's id. */
  id: string;
  /** The Strength workout the Watch saved to Health. */
  healthId: string | null;
  name: string;
  extraId: string | null;
  startedAt: string;
  seconds: number;
  effort: number;
  sets: { exercise: string; kg: number; reps: number; seconds?: number; metres?: number }[];
}

/** Gives the Watch what it needs to log a lift on its own (engine/lifts.ts watchLiftKit). iPhone only. */
export const watchLiftKit = (json: string) => call<void>("watch_lift_kit", { json });
/** The lift being logged here, for the Watch to show (when it's in reach). */
export const watchLiftDraft = (json: string) => call<void>("watch_lift_draft", { json });
/** Opens Lactic on the Watch with a Strength workout, for heart rate and rings. */
export const watchLiftStart = () => call<void>("watch_lift_start");
/** The lift was saved (or thrown away) here: the Watch ends its workout. */
export const watchLiftEnd = (id: string, saved: boolean, effort: number | null) => call<void>("watch_lift_end", { id, saved, effort });
/** What the Watch sent while the app wasn't looking: its newest draft, finished lifts and ones thrown away. */
export const takeWatchLifts = () => call<{ draft: string | null; done: string[]; gone: string[] }>("take_watch_lifts");
export const ackWatchLifts = (ids: string[]) => call<void>("ack_watch_lifts", { ids });

/** Called when the Watch sent a lift draft or a finished lift. */
export async function onWatchLift(cb: () => void): Promise<() => void> {
  const core = await import("@tauri-apps/api/core");
  const listener = await core.addPluginListener("lactic-phone", "watchLift", cb);
  return () => void listener.unregister();
}
