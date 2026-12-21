import Nav from "@/components/nav";
import { loadActivities, loadAthlete } from "@/lib/activities";
import { weeklyBasics } from "@/lib/engine/all-training";
import { loadDaytime } from "@/lib/daytime-data";
import { healthSummary } from "@/lib/health-summary";
import { loadBodyMeasurements } from "@/lib/body-data";
import { localDate } from "@/lib/engine/activity";
import { loadRecovery, loadRecoveryTrend } from "@/lib/recovery-data";
import { loadRideRecoveries, USUAL_HRR_DAYS } from "@/lib/hr-recovery-data";
import { createClient } from "@/lib/supabase/server";
import { Page, PageHeader } from "@/components/ui";
import HealthView, { TREND_DAYS, WEIGHT_DAYS } from "./health-view";
import { redirect } from "next/navigation";
import { features, hasHealth } from "@/lib/features";

export const metadata = { title: "Health · My Coach" };
export const dynamic = "force-dynamic";

export default async function HealthPage() {
  const tracking = features();
  if (!hasHealth(tracking)) redirect("/");
  const supabase = await createClient();
  const athlete = await loadAthlete(supabase);
  const tz = athlete.timezone;
  const today = localDate(new Date(), tz);
  const daytimeLoad = loadDaytime(supabase, athlete, today).catch((e) => (console.error(e), null));
  const [daytime, measurementsOldestFirst, recovery, trend, hrRecoveries, weekActivities] = await Promise.all([
    daytimeLoad,
    loadBodyMeasurements(supabase, new Date(Date.now() - WEIGHT_DAYS * 86_400_000)),
    loadRecovery(supabase, today, athlete.sleepNeedHours, daytimeLoad),
    loadRecoveryTrend(supabase, today, athlete.sleepNeedHours, TREND_DAYS, daytimeLoad),
    loadRideRecoveries(supabase, athlete, new Date(Date.now() - USUAL_HRR_DAYS * 86_400_000)).catch((e) => (console.error(e), [])),
    // Eight days back covers this week from Monday in any time zone.
    loadActivities(supabase, new Date(Date.now() - 8 * 86_400_000)).catch((e) => (console.error(e), [])),
  ]);
  const basics = weeklyBasics({
    activities: weekActivities,
    timeZone: tz,
    today,
    sleep: trend.days.flatMap((d) => (d.sleepHours === null ? [] : [{ date: d.day, hours: d.sleepHours }])),
    sleepNeedHours: athlete.sleepNeedHours,
  });
  const summary = healthSummary({
    athlete,
    today,
    daytime,
    trend: trend.days,
    nights: trend.nights,
    recovery: recovery.score?.score ?? null,
  });
  return (
    <HealthView
      athlete={athlete}
      today={today}
      measurements={measurementsOldestFirst}
      recovery={recovery}
      trend={trend}
      summary={summary}
      hasWatch={daytime?.hasWatch ?? false}
      tracking={tracking}
      hrRecoveries={hrRecoveries}
      basics={basics}
    />
  );
}
