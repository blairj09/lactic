// Sends planned runs to Apple Watch's own Workout app (WorkoutKit, in the plugin's WatchRuns.swift):
// the coming week's, rescheduled with every widget snapshot, so a change made on the computer
// reaches the Watch once it syncs. Lactic's run workouts stay its own format (engine/run-workouts.ts);
// this is one way to deliver them.

import { loadAthlete } from "@/lib/activities";
import { localDate } from "@/lib/engine/activity";
import { addDays } from "@/lib/engine/pmc";
import { watchRun } from "@/lib/engine/run-workouts";
import { runThresholdHr } from "@/lib/engine/runs";
import { loadExtras } from "@/lib/extras-data";
import { createClient } from "~/db/supabase-client";
import { isPhone, os } from "~/platform/native";
import { getSetting, setSetting } from "~/settings/store";
import { scheduleRuns, type WatchRunsStatus } from "./plugin";
import { RUNNING_OFFERED } from "@/lib/sports";

/** The Watch shows scheduled workouts about a week ahead. */
const DAYS_AHEAD = 7;
/** How the last send went, on this phone ("phone." never syncs). */
export const WATCH_RUNS = "phone.runs.watch";

export const canSendRuns = () => isPhone() && os() !== "android";

/** Makes the Watch's list match the plan. `ask` shows Apple's permission prompt if it hasn't been answered. */
export async function sendRunsToWatch(ask = false): Promise<WatchRunsStatus | null> {
  // While running is hidden (sports.ts) the app is built without the part that sends them.
  if (!RUNNING_OFFERED || !canSendRuns()) return null;
  const supabase = createClient() as never;
  const athlete = await loadAthlete(supabase);
  const today = localDate(new Date(), athlete.timezone);
  const planned = await loadExtras(supabase, today, addDays(today, DAYS_AHEAD), athlete.timezone);
  const threshold = runThresholdHr(athlete);
  const runs = planned.flatMap((e) => (e.run && !e.done ? [watchRun(e.id, e.date, e.run, threshold)] : []));
  const status = await scheduleRuns(runs, ask);
  const was = await getSetting<WatchRunsStatus | null>(WATCH_RUNS, null);
  if (JSON.stringify(was) !== JSON.stringify(status)) await setSetting(WATCH_RUNS, status);
  return status;
}
