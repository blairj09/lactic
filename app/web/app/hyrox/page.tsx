import { hyroxById, readHyrox } from "@/lib/engine/hyrox-workouts";
import { RACE_WORKOUT } from "@/lib/engine/hyrox-session";
import { loadGoals } from "@/lib/training";
import { createClient } from "@/lib/supabase/server";
import Nav from "@/components/nav";
import { Page } from "@/components/ui";
import Runner from "./runner";

export const metadata = { title: "Hyrox · Lactic" };
export const dynamic = "force-dynamic";

/**
 * Do a Hyrox session split by split: with ?extra=, the planned one; with ?workout=, one from the library;
 * else the race itself, to time a race or a simulation.
 */
export default async function HyroxPage({ searchParams }: { searchParams: Promise<{ extra?: string; workout?: string }> }) {
  const { extra: extraId, workout: workoutId } = await searchParams;
  const supabase = await createClient();
  const [extra, goals] = await Promise.all([
    extraId
      ? supabase.from("plan_extras").select("id, kind, steps, activity_id").eq("id", extraId).maybeSingle().then((r) => r.data as { id: string; kind: string; steps: unknown; activity_id: string | null } | null)
      : null,
    loadGoals(supabase),
  ]);
  const planned = extra && extra.kind === "hyrox" && !extra.activity_id ? readHyrox(extra.steps) : null;
  // Targets come from the next Hyrox's goal time.
  const today = new Date().toISOString().slice(0, 10);
  const goal = goals.find((g) => g.kind === "hyrox" && g.date >= today && g.goalSeconds) ?? null;
  const race = goals.find((g) => g.kind === "hyrox" && g.date === today);
  // On race day the race is saved under the event's name.
  const workout = planned ?? hyroxById(workoutId) ?? (race ? { ...RACE_WORKOUT, name: race.name.slice(0, 80) } : RACE_WORKOUT);
  return (
    <>
      <Nav current="/" />
      <Page>
        <Runner workout={workout} extraId={planned ? extra!.id : null} goalSeconds={goal?.goalSeconds ?? null} goalName={goal?.name ?? null} />
      </Page>
    </>
  );
}
