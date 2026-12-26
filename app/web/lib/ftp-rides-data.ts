// The FTP check's rides and sessions, read from the database for the engine (engine/ftp-rides.ts).

import { localDate } from "@/lib/engine/activity";
import { scoreExecution } from "@/lib/engine/execution";
import { estimateFtp } from "@/lib/engine/ftp";
import { ftpIsGuess } from "@/lib/engine/ftp-check";
import { CHECK_DAYS, checkDue, FLOOR_ABOVE, isHardWorkout, nextCheck, readFtp, readingSince, type FtpAnswer, type FtpReading, type HardSession } from "@/lib/engine/ftp-rides";
import { addDays } from "@/lib/engine/pmc";
import { mergeCurves } from "@/lib/engine/power";
import type { RideInterval } from "@/lib/engine/ride-detail";
import type { Workout } from "@/lib/engine/workout";
import type { createClient } from "@/lib/supabase/server";
import { getSetting } from "~/settings/store";
import { loadHrStreams } from "./activities";
import { FTP_ANSWERED, ftpSource } from "./ftp-source";
import type { TrainingState } from "./training";

type Supabase = Awaited<ReturnType<typeof createClient>>;

export interface FtpCheckData {
  reading: FtpReading;
  /** The day of the next check. */
  next: string;
}

/** FTP from best efforts in the last four weeks. */
function recentFloor(state: TrainingState): number | null {
  const since = addDays(state.today, -CHECK_DAYS);
  const curves = state.rides.flatMap((r) => (r.powerCurve && !r.duplicateOf && localDate(r.startedAt, state.athlete.timezone) > since ? [r.powerCurve] : []));
  return curves.length ? (estimateFtp(mergeCurves(...curves))?.watts ?? null) : null;
}

/** The workouts ridden in Lactic on these rides, with how each interval went. */
async function loadRidden(supabase: Supabase, ids: string[]): Promise<Map<string, { workout: Workout; intervals: RideInterval[] | null }>> {
  if (!ids.length) return new Map();
  const { data, error } = await supabase.from("activity_streams").select("activity_id, workout, intervals").in("activity_id", ids);
  if (error) throw error;
  return new Map((data as { activity_id: string; workout: Workout | null; intervals: RideInterval[] | null }[]).flatMap((r) => (r.workout ? [[r.activity_id, { workout: r.workout, intervals: r.intervals }]] : [])));
}

/** What recent rides say FTP is, whether or not a check is due. Null without an FTP. */
export async function loadFtpCheck(supabase: Supabase, state: TrainingState): Promise<FtpCheckData | null> {
  const { athlete, today } = state;
  if (!athlete.ftp) return null;
  const since = readingSince(athlete.ftpHistory, today);
  const rides = state.rides.flatMap((r) => {
    const date = localDate(r.startedAt, athlete.timezone);
    return r.averagePower && !r.duplicateOf && date >= since && date <= today ? [{ id: r.id, date }] : [];
  });
  // Only the weeks around the last FTP change and the last four are read, not everything between.
  const changed = athlete.ftpHistory.reduce<string | null>((l, h) => (h.effectiveDate <= today && (!l || h.effectiveDate > l) ? h.effectiveDate : l), null);
  const wanted = rides.filter((r) => r.date > addDays(today, -CHECK_DAYS) || (changed && r.date <= addDays(changed, 7)));
  const recent = wanted.filter((r) => r.date > addDays(today, -CHECK_DAYS));
  const [streams, ridden, answered] = await Promise.all([
    loadHrStreams(supabase, wanted.map((r) => r.id)),
    loadRidden(supabase, recent.map((r) => r.id)),
    getSetting<FtpAnswer | null>(FTP_ANSWERED, null),
  ]);
  const sessions = recent.flatMap((r): HardSession[] => {
    const done = ridden.get(r.id);
    if (!done || !isHardWorkout(done.workout)) return [];
    const answer = state.feedback.find((f) => f.rideId === r.id);
    return [{ date: r.date, score: done.intervals ? (scoreExecution(done.workout, done.intervals)?.score ?? null) : null, difficulty: answer?.difficulty ?? null, rpe: answer?.rpe ?? null }];
  });
  const phase = state.plan.weeks.find((w) => w.start <= today && today <= addDays(w.start, 6))?.phase;
  const reading = readFtp({
    today,
    ftp: athlete.ftp,
    history: athlete.ftpHistory,
    thresholdHr: athlete.thresholdHr,
    rides: wanted.flatMap((r) => {
      const ride = streams.get(r.id);
      return ride ? [{ date: r.date, ride }] : [];
    }),
    sessions,
    floor: recentFloor(state),
    easing: phase === "taper" || state.breaks.some((b) => b.start <= today && today <= addDays(b.end, 7)),
  });
  return { reading, next: nextCheck(athlete.ftpHistory, answered, today) };
}

/**
 * The check Today shows: when four weeks are up, or best efforts already prove more. Null otherwise, so
 * most visits read nothing extra. While FTP is setup's guess, the first ramp test comes first.
 */
export async function loadDueFtpCheck(supabase: Supabase, state: TrainingState): Promise<FtpCheckData | null> {
  const { athlete, today } = state;
  if (!athlete.ftp || ftpIsGuess(athlete.ftpHistory, today) || ftpSource() !== "rides") return null;
  const answered = await getSetting<FtpAnswer | null>(FTP_ANSWERED, null);
  const proven = (recentFloor(state) ?? 0) >= athlete.ftp * (1 + FLOOR_ABOVE) && !(answered && addDays(answered.date, 7) > today);
  if (!checkDue(athlete.ftpHistory, answered, today) && !proven) return null;
  const check = await loadFtpCheck(supabase, state);
  return check && check.reading.status !== "wait" ? check : null;
}
