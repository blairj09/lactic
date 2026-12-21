// What the Analysis page reads: every ride as a dated slice for range summaries, and the fitness series.

import { loadActivities, loadAthlete } from "./activities";
import { dailyStress, ftpOn, localDate } from "./engine/activity";
import { keepersWithCopyData, type RangeRide } from "./engine/analysis";
import { addDays, fitnessSeries } from "./engine/pmc";
import { hasOtherSports, sportGroup, weeklyLoadBySport, type WeekLoad } from "./engine/all-training";
import type { createClient } from "./supabase/server";

type Supabase = Awaited<ReturnType<typeof createClient>>;

export interface AnalysisData {
  today: string;
  /** First day with a ride, or today. */
  earliest: string;
  rides: RangeRide[];
  days: { date: string; fitness: number; fatigue: number; form: number }[];
  ftp: number | null;
  /** The profile weight. The Progress page swaps in the latest weigh-in, so W/kg matches VO2 max. */
  weightKg: number | null;
  sex: "male" | "female" | null;
  /** Rides with power but no histogram: imported before histograms were kept. */
  missingHistograms: number;
  /** Only when there's training other than riding: fitness from rides alone, and every week's load by sport. */
  rideDays?: { date: string; fitness: number; fatigue: number; form: number }[];
  sportWeeks?: WeekLoad[];
}

export async function loadAnalysis(supabase: Supabase): Promise<AnalysisData> {
  const athlete = await loadAthlete(supabase);
  const tz = athlete.timezone;
  const today = localDate(new Date(), tz);
  const rides = keepersWithCopyData(await loadActivities(supabase, undefined, { includeCopies: true }));
  const earliest = rides.length ? localDate(rides[rides.length - 1].startedAt, tz) : today;
  const first = earliest < today ? earliest : addDays(today, -1);
  const series = fitnessSeries(dailyStress(rides, tz), first, today);
  const others = hasOtherSports(rides);
  const onlyRides = rides.filter((r) => sportGroup(r.sport) === "ride");
  return {
    today,
    earliest: earliest < today ? earliest : today,
    // Range summaries and power charts are about riding; runs and lifts show in the all-training views.
    rides: onlyRides.map((r) => {
      const date = localDate(r.startedAt, tz);
      return {
        date,
        durationSeconds: r.durationSeconds,
        ftp: ftpOn(date, athlete.ftpHistory, athlete.ftp),
        powerCurve: r.powerCurve,
        powerHistogram: r.powerHistogram,
      };
    }),
    days: series.map(({ date, fitness, fatigue, form }) => ({ date, fitness, fatigue, form })),
    ftp: athlete.ftp,
    weightKg: athlete.weightKg,
    sex: athlete.sex,
    missingHistograms: onlyRides.filter((r) => r.powerCurve && !r.powerHistogram).length,
    ...(others
      ? {
          rideDays: fitnessSeries(dailyStress(onlyRides, tz), first, today).map(({ date, fitness, fatigue, form }) => ({ date, fitness, fatigue, form })),
          sportWeeks: weeklyLoadBySport(rides, tz, first, today),
        }
      : {}),
  };
}
