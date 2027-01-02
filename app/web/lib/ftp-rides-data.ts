// The FTP check's rides, read from the database for the engine (engine/ftp-rides.ts).

import { localDate } from "@/lib/engine/activity";
import { ftpIsGuess } from "@/lib/engine/ftp-check";
import { effortRide, type EffortRide } from "@/lib/engine/ftp-efforts";
import { CHECK_DAYS, checkDue, nextCheck, PROVEN_CHANGE, READ_DAYS, readFtp, type FtpAnswer, type FtpReading } from "@/lib/engine/ftp-rides";
import { addDays } from "@/lib/engine/pmc";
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

/** Each ride's efforts, kept while the app is open: two years of recordings are slow to read again. */
const efforts = new Map<string, EffortRide | null>();
const BATCH = 40;

/** What the rider's rides say FTP is, whether or not a check is due. Null without an FTP. */
export async function loadFtpCheck(supabase: Supabase, state: TrainingState): Promise<FtpCheckData | null> {
  const { athlete, today } = state;
  if (!athlete.ftp) return null;
  const since = addDays(today, -READ_DAYS);
  const wanted = state.rides.flatMap((r) => {
    const date = localDate(r.startedAt, athlete.timezone);
    // The key changes when the ride is recorded again or trimmed.
    return r.averagePower && !r.duplicateOf && date >= since && date <= today ? [{ id: r.id, date, key: `${r.id} ${date} ${r.durationSeconds} ${r.averagePower}` }] : [];
  });
  const unread = wanted.filter((r) => !efforts.has(r.key));
  for (let i = 0; i < unread.length; i += BATCH) {
    const batch = unread.slice(i, i + BATCH);
    const streams = await loadHrStreams(supabase, batch.map((r) => r.id));
    for (const r of batch) {
      const ride = streams.get(r.id);
      // One without a recording isn't kept: it may still be on its way.
      if (ride) efforts.set(r.key, effortRide(r.date, ride));
    }
  }
  const answered = await getSetting<FtpAnswer | null>(FTP_ANSWERED, null);
  const phase = state.plan.weeks.find((w) => w.start <= today && today <= addDays(w.start, 6))?.phase;
  const reading = readFtp({
    today,
    ftp: athlete.ftp,
    history: athlete.ftpHistory,
    rides: wanted.flatMap((r) => efforts.get(r.key) ?? []).sort((a, b) => a.date.localeCompare(b.date)),
    easing: phase === "taper" || state.breaks.some((b) => b.start <= today && today <= addDays(b.end, 7)),
  });
  return { reading, next: nextCheck(athlete.ftpHistory, answered, today) };
}

/** Whether a ride in the last four weeks already proves a higher FTP: 20 minutes well over it. */
function provenHigher(state: TrainingState): boolean {
  const { athlete, today } = state;
  const since = addDays(today, -CHECK_DAYS);
  return state.rides.some((r) => !r.duplicateOf && 0.95 * (r.powerCurve?.[1200] ?? 0) >= athlete.ftp! * (1 + PROVEN_CHANGE) && localDate(r.startedAt, athlete.timezone) > since);
}

/**
 * The check Today shows: when four weeks are up, or a ride already proves more. Null otherwise, so most
 * visits read nothing extra. While FTP is setup's guess, the first ramp test comes first.
 */
export async function loadDueFtpCheck(supabase: Supabase, state: TrainingState): Promise<FtpCheckData | null> {
  const { athlete, today } = state;
  if (!athlete.ftp || ftpIsGuess(athlete.ftpHistory, today) || ftpSource() !== "rides") return null;
  const answered = await getSetting<FtpAnswer | null>(FTP_ANSWERED, null);
  if (checkDue(athlete.ftpHistory, answered, today)) return loadFtpCheck(supabase, state);
  if (!provenHigher(state) || (answered && addDays(answered.date, 7) > today)) return null;
  const check = await loadFtpCheck(supabase, state);
  return check?.reading.status === "change" ? check : null;
}
