import { EXTRA_LABELS, type ExtraKind } from "@/lib/engine/extras";
import { readRoutine, routineById, routineFromLift } from "@/lib/engine/lift-routines";
import { loadLiftHistory } from "@/lib/lifts-data";
import { createClient } from "@/lib/supabase/server";
import Nav from "@/components/nav";
import { Page } from "@/components/ui";
import Logger from "./logger";

export const metadata = { title: "Strength · Lactic" };
export const dynamic = "force-dynamic";

const YEAR_MS = 365 * 86_400_000;

/** Log a strength session set by set; with ?extra=, the planned one it does. */
export default async function LiftPage({ searchParams }: { searchParams: Promise<{ extra?: string; routine?: string }> }) {
  const { extra: extraId, routine: routineId } = await searchParams;
  // ?routine=last does your last lift again.
  const supabase = await createClient();
  const [history, extra] = await Promise.all([
    loadLiftHistory(supabase, { since: new Date(Date.now() - YEAR_MS) }),
    extraId
      ? supabase.from("plan_extras").select("id, kind, minutes, activity_id, steps").eq("id", extraId).maybeSingle().then((r) => r.data as { id: string; kind: ExtraKind; minutes: number; activity_id: string | null; steps: unknown } | null)
      : null,
  ]);
  const routine = extra ? readRoutine(extra.steps) : null;
  const planned = extra && !extra.activity_id ? { id: extra.id, name: routine?.name ?? EXTRA_LABELS[extra.kind], minutes: extra.minutes, routine } : null;
  return (
    <>
      <Nav current={planned ? "/" : "/health"} />
      <Page>
        <Logger history={history.map(({ at, sets }) => ({ at, sets }))} planned={planned} routine={planned ? null : routineId === "last" ? lastLift(history) : routineById(routineId)} />
      </Page>
    </>
  );
}

/** Your newest lift as a routine to do again. */
function lastLift(history: { at: string; sets: { exercise: string; reps: number; seconds?: number }[] }[]) {
  const last = [...history].sort((a, b) => b.at.localeCompare(a.at))[0];
  return last ? routineFromLift(last.sets, "Last lift again") : null;
}
