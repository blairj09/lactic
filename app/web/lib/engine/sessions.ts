// Lifts, core, yoga and other workouts (hikes, walks, swims, rows, skiing…) from the phone's workouts (Apple
// Watch, Fitness+, Hevy and other apps that save to Apple Health or Health Connect). Lifts, core and yoga count
// by effort × time (all-training.ts): Workout Effort when the rider rated it or the Watch estimated it, else the
// kind's usual effort. Other workouts count by heart rate, else effort (activities.ts). Pure: no browser or Node APIs.

import { localDate, type RideSummary } from "./activity";
import { effortStress, sportGroup } from "./all-training";
import { CHART_STEP } from "./ride-detail";
import { DEFAULT_EFFORT, type ExtraKind } from "./extras";

/** How a session's effort was found, kept on the activity. */
export interface SessionDetails {
  /** 1-10. */
  effort?: number;
  /** "rated": the rider's own Workout Effort; "watch": Apple Watch's estimate; "usual": the kind's default. */
  effortFrom?: "rated" | "watch" | "usual" | "logged";
  /** Done in Apple Fitness+. */
  fitnessPlus?: boolean;
  /** The app or watch that recorded it, as Health names it. */
  recordedBy?: string;
  /** A Hyrox session's splits (hyrox-session.ts). */
  hyrox?: unknown;
}

/**
 * The phone's workout type names (LacticPhonePlugin.swift workoutTypes, Health.kt) as Lactic sports. Rides and
 * runs aren't here: rides come in as rides, runs through runs.ts.
 */
const SPORTS: Record<string, string> = {
  strength: "strength",
  core: "core",
  yoga: "yoga",
  pilates: "pilates",
  flexibility: "flexibility",
  mindAndBody: "mindandbody",
  hiking: "hike",
  walking: "walk",
  swimming: "swim",
  rowing: "row",
  elliptical: "elliptical",
  stairs: "stairs",
  crossCountrySkiing: "nordicski",
  downhillSkiing: "ski",
  snowboarding: "snowboard",
  skating: "skate",
  paddling: "paddle",
  climbing: "climb",
  hiit: "hiit",
  cardio: "cardio",
  dance: "dance",
  racket: "racket",
  team: "teamsport",
  other: "workout",
};

/** A recorded sport's name, as a workout's title and in lists. */
export const SPORT_LABELS: Record<string, string> = {
  strength: "Strength",
  core: "Core",
  yoga: "Yoga",
  pilates: "Pilates",
  flexibility: "Flexibility",
  mindandbody: "Mind and body",
  hike: "Hike",
  walk: "Walk",
  swim: "Swim",
  row: "Row",
  elliptical: "Elliptical",
  stairs: "Stairs",
  nordicski: "Cross-country ski",
  ski: "Ski",
  snowboard: "Snowboard",
  skate: "Skate",
  paddle: "Paddle",
  climb: "Climb",
  hiit: "HIIT",
  cardio: "Cardio",
  dance: "Dance",
  racket: "Racket sport",
  teamsport: "Team sport",
  workout: "Workout",
};
const LABELS = SPORT_LABELS;

/** A recorded workout's short name by its sport, for calendars: "Run", "Hike", "Swim"… */
export const recordedLabel = (sport: string | null | undefined) => (sport === "run" || sport === "trailrun" ? "Run" : (SPORT_LABELS[sport ?? ""] ?? "Workout"));

/** The planned-session kind a sport does, for its usual effort. */
export function sessionKind(sport: string): Exclude<ExtraKind, "run"> {
  if (sport === "strength") return "strength";
  if (sport === "core") return "core";
  if (sport === "hyrox") return "hyrox";
  return "yoga";
}

export interface HealthSession {
  /** Health's id for the workout. */
  id: string;
  /** ISO instant. */
  startedAt: string;
  sport: string;
  name: string;
  /** Hikes, walks, swims… when the phone measured it. */
  distanceMeters?: number | null;
  summary: RideSummary;
  details: SessionDetails;
  /** Heart rate over the session, when the watch read it. */
  stream: { step: number; heartRate: number[] } | null;
}

const MIN_SECONDS = 120;

const number = (v: unknown, low: number, high: number): number | null => {
  const n = typeof v === "number" ? v : NaN;
  return Number.isFinite(n) && n >= low && n <= high ? n : null;
};

/** Lifts, core, yoga and other workouts from the phone's `workouts` list; runs and anything unreadable are left out. */
export function healthSessions(body: Record<string, unknown>): HealthSession[] {
  if (!Array.isArray(body.workouts)) return [];
  return body.workouts.flatMap((raw): HealthSession[] => {
    if (!raw || typeof raw !== "object") return [];
    const w = raw as Record<string, unknown>;
    const sport = typeof w.type === "string" ? SPORTS[w.type] : undefined;
    const start = typeof w.start === "string" ? Date.parse(w.start) : NaN;
    const duration = number(w.duration, MIN_SECONDS, 12 * 3600);
    if (!sport || typeof w.id !== "string" || !w.id || !Number.isFinite(start) || duration === null) return [];

    const details: SessionDetails = {};
    const effort = number(w.effort, 1, 10);
    if (effort !== null) {
      details.effort = Math.round(effort * 10) / 10;
      details.effortFrom = w.effortEstimated === true ? "watch" : "rated";
    }
    if (typeof w.fitnessPlus === "string" && w.fitnessPlus) details.fitnessPlus = true;
    if (typeof w.recordedBy === "string" && w.recordedBy) details.recordedBy = w.recordedBy.slice(0, 80);

    const step = number(w.step, 1, 60) ?? CHART_STEP;
    const beats = Array.isArray(w.heartRate) ? w.heartRate.map((v) => number(v, 30, 240)) : [];
    const read = beats.filter((v): v is number => v !== null);
    const average = read.length ? read.reduce((a, b) => a + b, 0) / read.length : number(w.averageHeartRate, 30, 240);
    const label = LABELS[sport];

    const distance = number(w.distance, 1, 500_000);
    return [
      {
        id: w.id,
        startedAt: new Date(start).toISOString(),
        sport,
        distanceMeters: distance === null ? null : Math.round(distance),
        name: details.fitnessPlus ? `Fitness+ ${label}` : label,
        summary: { durationSeconds: Math.round(duration), averagePower: null, normalizedPower: null, averageHeartRate: average, powerCurve: null, powerHistogram: null },
        details,
        stream: read.length ? { step, heartRate: beats.map((v) => Math.round(v ?? 0)) } : null,
      },
    ];
  });
}

/** A session's effort and where it came from: its own, else the kind's usual one. */
export function sessionEffort(sport: string, details: SessionDetails | null | undefined): { effort: number; from: NonNullable<SessionDetails["effortFrom"]> } {
  if (details?.effort && details.effort >= 1 && details.effort <= 10) return { effort: details.effort, from: details.effortFrom ?? "rated" };
  // Hikes, swims and other cardio: a run's usual effort.
  return { effort: sportGroup(sport) === "other" ? DEFAULT_EFFORT.run : DEFAULT_EFFORT[sessionKind(sport)], from: "usual" };
}

/** Training stress for a lift, core or yoga session: effort × time. */
export function sessionStress(sport: string, durationSeconds: number, details: SessionDetails | null | undefined): number {
  return effortStress(durationSeconds, sessionEffort(sport, details).effort);
}

/** A session logged by hand in Lactic ("Log it" on a planned session), not yet tied to a recorded one. */
export interface LoggedSession {
  id: string;
  sport: string;
  startedAt: Date;
  /** The effort given when logging it. */
  effort: number | null;
}

/**
 * Which recorded sessions are the same as one logged by hand: same day, same kind (a lift for a lift,
 * yoga for any stretch-and-breathe session). Each logged one goes to the first recorded that day, so
 * logging it in Lactic and on the Watch counts it once.
 */
export function matchLogged(sessions: Pick<HealthSession, "id" | "startedAt" | "sport">[], logged: LoggedSession[], timeZone: string): Map<string, LoggedSession> {
  const used = new Set<string>();
  const out = new Map<string, LoggedSession>();
  for (const s of [...sessions].sort((a, b) => a.startedAt.localeCompare(b.startedAt))) {
    const day = localDate(new Date(s.startedAt), timeZone);
    const match = logged.find((l) => !used.has(l.id) && sessionKind(l.sport) === sessionKind(s.sport) && localDate(l.startedAt, timeZone) === day);
    if (!match) continue;
    used.add(match.id);
    out.set(s.id, match);
  }
  return out;
}

/** The effort to keep when a recorded session meets the same one logged by hand: your own rating on the Watch, else what you logged. */
export function mergedDetails(recorded: SessionDetails, logged: LoggedSession): SessionDetails {
  if (recorded.effortFrom === "rated" || logged.effort === null) return recorded;
  return { ...recorded, effort: logged.effort, effortFrom: "logged" };
}
