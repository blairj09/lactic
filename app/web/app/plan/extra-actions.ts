"use server";

// Adding, removing and logging the sessions beside a day's ride (engine/extras.ts): a run, a lift, core or yoga,
// in Lactic or Apple Fitness+.

import { revalidatePath } from "next/cache";
import { recordChange } from "~/history/changes";
import { loadAthlete } from "@/lib/activities";
import { effortStress } from "@/lib/engine/all-training";
import { hyroxById, hyroxMinutes, readHyrox } from "@/lib/engine/hyrox-workouts";
import { EXTRA_KINDS, EXTRA_LABELS, EXTRA_SPORT, type ExtraKind, type ExtraVia } from "@/lib/engine/extras";
import { runById, runSeconds } from "@/lib/engine/run-workouts";
import { flexRoutineById, readRoutine, routineById, type LiftRoutine } from "@/lib/engine/lift-routines";
import { localDate } from "@/lib/engine/activity";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "../actions";

const DATE = /^\d{4}-\d\d-\d\d$/;

async function attempt(work: () => Promise<string>): Promise<ActionResult> {
  try {
    const message = await recordChange({}, work);
    revalidatePath("/", "layout");
    return { ok: true, message };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
}

const wholeMinutes = (minutes: number) => {
  const m = Math.round(Number(minutes));
  if (!Number.isFinite(m) || m < 5 || m > 240) throw new Error("Pick 5 to 240 minutes");
  return m;
};

/** Adds a run (`run` is its id in the run library), lift, core or yoga session to a day, before or after its ride. */
export async function addExtra(input: { date: string; kind: ExtraKind; minutes: number; via: ExtraVia; position?: "before" | "after"; run?: string; routine?: string | LiftRoutine }): Promise<ActionResult> {
  return attempt(async () => {
    if (!DATE.test(input.date)) throw new Error("Pick a day");
    if (!(EXTRA_KINDS as readonly string[]).includes(input.kind)) throw new Error("Pick a run, Hyrox, strength, core or yoga");
    const run = input.kind === "run" ? runById(input.run ?? "") : null;
    if (input.kind === "run" && !run) throw new Error("Pick a run");
    const hyrox = input.kind === "hyrox" ? hyroxById(input.run ?? "") : null;
    if (input.kind === "hyrox" && !hyrox) throw new Error("Pick a Hyrox session");
    const routine = input.routine && (input.kind === "strength" || input.kind === "core" || input.kind === "yoga") ? (typeof input.routine === "string" ? (input.kind === "yoga" ? flexRoutineById(input.routine) : routineById(input.routine)) : readRoutine(input.routine)) : null;
    if (input.routine && !routine) throw new Error("Pick a routine");
    const supabase = await createClient();
    const athlete = await loadAthlete(supabase);
    if (input.date < localDate(new Date(), athlete.timezone)) throw new Error("That day has passed");
    const { error } = await supabase.from("plan_extras").insert({
      user_id: athlete.userId,
      day: input.date,
      kind: input.kind,
      minutes: run ? Math.round(runSeconds(run) / 60) : hyrox ? hyroxMinutes(hyrox) : routine ? routine.minutes : wholeMinutes(input.minutes),
      position: input.position === "before" ? "before" : "after",
      via: input.via === "fitness_plus" && !run && !hyrox && !routine ? "fitness_plus" : "lactic",
      ...(run ? { steps: run } : hyrox ? { steps: hyrox, effort: hyrox.effort } : routine ? { steps: routine } : {}),
    });
    if (error) throw error;
    return `Added ${run || hyrox ? (run?.name ?? hyrox!.name).toLowerCase() : (routine?.name ?? EXTRA_LABELS[input.kind].toLowerCase())}.`;
  });
}

export async function removeExtra(id: string): Promise<ActionResult> {
  return attempt(async () => {
    const supabase = await createClient();
    // One the plan put there stays stored as removed, so the plan doesn't put it back.
    const { data } = await supabase.from("plan_extras").select("planned_by").eq("id", id).maybeSingle();
    const { error } =
      data?.planned_by === "plan"
        ? await supabase.from("plan_extras").update({ planned_by: "removed", updated_at: new Date().toISOString() }).eq("id", id)
        : await supabase.from("plan_extras").delete().eq("id", id);
    if (error) throw error;
    return "Removed.";
  });
}

/**
 * Logs a planned session as done: an activity of its sport with its time and how hard it was (1 to 10),
 * which counts toward load by effort × time. For sessions done without a watch recording them.
 */
export async function logExtra(id: string, minutes: number, effort: number): Promise<ActionResult> {
  return attempt(async () => {
    const e = Math.round(Number(effort));
    if (!(e >= 1 && e <= 10)) throw new Error("Pick an effort from 1 to 10");
    const m = wholeMinutes(minutes);
    const supabase = await createClient();
    const athlete = await loadAthlete(supabase);
    const { data: extra, error } = await supabase.from("plan_extras").select("day, kind, activity_id, steps").eq("id", id).single();
    if (error) throw error;
    if (extra.activity_id) throw new Error("Already logged");
    const kind = extra.kind as ExtraKind;
    const today = localDate(new Date(), athlete.timezone);
    if (extra.day > today) throw new Error("Log it on the day");
    // Today: it ended now. An earlier day: midday, which lands on that day in any time zone near yours.
    const startedAt = extra.day === today ? new Date(Date.now() - m * 60_000) : new Date(`${extra.day}T12:00:00Z`);
    const { data: activity, error: insertError } = await supabase
      .from("activities")
      .insert({
        user_id: athlete.userId,
        source: "app",
        sport: EXTRA_SPORT[kind],
        name: kind === "hyrox" ? (readHyrox(extra.steps)?.name ?? "Hyrox") : EXTRA_LABELS[kind],
        started_at: startedAt.toISOString(),
        duration_seconds: m * 60,
        training_stress: effortStress(m * 60, e),
        stress_method: "effort",
        details: { effort: e, effortFrom: "logged" },
      })
      .select("id")
      .single();
    if (insertError) throw insertError;
    const { error: linkError } = await supabase.from("plan_extras").update({ activity_id: activity.id, effort: e, minutes: m, updated_at: new Date().toISOString() }).eq("id", id);
    if (linkError) throw linkError;
    return `Logged ${EXTRA_LABELS[kind].toLowerCase()}.`;
  });
}
