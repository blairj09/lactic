import { STARTING_LEVELS } from "@/lib/engine/library";
import { loadCustomWorkouts } from "@/lib/custom-workouts";
import { ftpIsGuess } from "@/lib/engine/ftp-check";
import { authEnabled } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import { loadPlanDays, loadTrainingState, sessionFor } from "@/lib/training";
import { firstRideSession } from "@/lib/first-ride";
import { loadLayout } from "@/lib/layout-data";
import { todayOptions } from "@/lib/today-options";
import { loadBrief } from "@/lib/coach/store";
import type { OptionId } from "@/lib/engine/checkin";
import type { TrainingState } from "@/lib/training";
import RideScreen from "./ride-screen";
import { virtualCourseFromTrack } from "@/lib/engine/course/virtual";
import { unpackTrack, type PackedTrack } from "@/lib/engine/race/track";
import { loadRoutes } from "@/lib/routes";

export const metadata = { title: "Ride · My Coach" };
export const dynamic = "force-dynamic";

const DAY = /^\d{4}-\d\d-\d\d$/;

export default async function RidePage({ searchParams }: { searchParams: Promise<{ day?: string; source?: string; trainer?: string; first?: string; workout?: string; route?: string; resume?: string }> }) {
  if (!authEnabled) return <RideScreen initialFtp={null} canSave={false} levels={STARTING_LEVELS} />;
  const supabase = await createClient();
  const { day: asked, source, trainer, first, workout, route, resume } = await searchParams;
  // Ride now offers a plan day's session first: the one asked for (from Today's check-in), else today's.
  const [state, layout, savedRoutes] = await Promise.all([loadTrainingState(supabase), loadLayout(supabase), loadRoutes(supabase)]);
  const { data: courseRows } = await supabase.from("event_courses").select("id, file_name, track");
  const eventCourses = (courseRows ?? []).flatMap((row) => {
    try {
      const profile = virtualCourseFromTrack(unpackTrack(row.track as PackedTrack));
      return [{ id: row.id as string, name: (row.file_name as string | null) ?? "Event course", profile }];
    } catch { return []; }
  });
  const day = asked && DAY.test(asked) ? asked : state.today;
  const stored = day === state.today ? state.todayStored : ((await loadPlanDays(supabase, day, day))[0] ?? null);
  const session = sessionFor(state, day, stored);
  // Today's day-one card: an easy first ride, not tied to a plan day.
  if (first) {
    const saved = await loadCustomWorkouts(supabase).catch(() => []);
    return (
      <RideScreen
        key="first"
        initialFtp={state.athlete.ftp}
        ftpGuess={ftpIsGuess(state.athlete.ftpHistory, state.today)}
        canSave
        planned={firstRideSession(state)}
        plannedLabel="Your first ride"
        levels={state.levels}
        saved={saved}
        favorites={state.favorites}
        today={state.today}
        thresholdHr={state.athlete.thresholdHr}
        weightKg={state.athlete.weightKg}
        rideFields={layout.ride}
        eventCourses={eventCourses}
        savedRoutes={savedRoutes}
      />
    );
  }
  // My workouts is optional: the page still works before its table exists.
  const [saved, suggested] = await Promise.all([loadCustomWorkouts(supabase).catch(() => []), day === state.today ? suggestion(supabase, state) : null]);
  return (
    <RideScreen
      key={`${day}:${workout ?? ""}:${route ?? ""}:${resume ?? ""}`}
      suggested={suggested}
      initialFtp={state.athlete.ftp}
      ftpGuess={ftpIsGuess(state.athlete.ftpHistory, state.today)}
      canSave
      planned={session}
      plannedDay={session ? day : undefined}
      plannedLabel={day === state.today ? "Today's plan" : `Plan for ${shortDay(day)}`}
      levels={state.levels}
      saved={saved}
      favorites={state.favorites}
      today={state.today}
      thresholdHr={state.athlete.thresholdHr}
      weightKg={state.athlete.weightKg}
      rideFields={layout.ride}
      eventCourses={eventCourses}
      savedRoutes={savedRoutes}
      initialRoute={route}
      initialSource={source === "library" || source === "custom" || source === "free" ? source : undefined}
      initialTrainer={source === "free" && trainer === "app" ? "app" : undefined}
      initialWorkout={workout}
      resumeFrom={resume}
    />
  );
}

const shortDay = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });

/**
 * Today's suggested ride, as Today shows it beside the plan: the brief's pick, else the engine's, when it
 * isn't the plan itself. Null when today is settled or the plan already fits.
 */
async function suggestion(supabase: Awaited<ReturnType<typeof createClient>>, state: TrainingState) {
  const options = todayOptions(state);
  if (!options || !state.todayPlan?.session) return null;
  const coachEnabled = Boolean(process.env.OPENROUTER_API_KEY);
  const brief = coachEnabled ? await loadBrief(supabase, state.today).catch(() => null) : null;
  const pick = (brief?.meta.today as OptionId | undefined) ?? null;
  const id = pick && options.options.some((o) => o.id === pick) ? pick : options.recommended;
  const option = options.options.find((o) => o.id === id);
  if (!option?.session || id === "asPlanned") return null;
  return { id, session: option.session, reason: options.reasons[0] ?? null };
}
