"use server";

// Saving a strength session logged set by set: an activity that counts by effort × time, and its sets.

import { revalidatePath } from "next/cache";
import { loadAthlete } from "@/lib/activities";
import { effortStress } from "@/lib/engine/all-training";
import { EXTRA_LABELS, EXTRA_SPORT, type ExtraKind } from "@/lib/engine/extras";
import { readSet } from "@/lib/engine/lifts";
import { oneAtATime } from "@/lib/one-at-a-time";
import { createClient, writeTogether } from "@/lib/supabase/server";

export type FinishResult = { ok: true; id: string } | { ok: false; message: string };

const MAX_SETS = 200;

/** A lift can arrive from the Watch twice at once; the second waits and finds it saved. */
const queue = oneAtATime();

/**
 * Saves the session: `extraId` ties it to the planned one it did. A lift logged on the Apple Watch
 * carries its `watchId` (so it's saved once however often it arrives) and the Strength workout the
 * Watch saved to Health (`healthId`): when Lactic has read that workout already, the sets join it
 * rather than making a second session.
 */
export async function finishLift(input: LiftInput): Promise<FinishResult> {
  return queue(() => saveLift(input));
}

interface LiftInput {
  extraId?: string | null;
  name: string;
  startedAt: string;
  seconds: number;
  effort: number;
  sets: unknown[];
  watchId?: string | null;
  healthId?: string | null;
}

async function saveLift(input: LiftInput): Promise<FinishResult> {
  try {
    const effort = Math.round(Number(input.effort));
    if (!(effort >= 1 && effort <= 10)) throw new Error("Pick an effort from 1 to 10");
    const seconds = Math.round(Number(input.seconds));
    if (!(seconds >= 60 && seconds <= 6 * 3600)) throw new Error("A session runs 1 minute to 6 hours");
    const started = new Date(input.startedAt);
    if (!Number.isFinite(started.getTime()) || started.getTime() > Date.now() + 60_000) throw new Error("Unknown start time");
    const sets = (Array.isArray(input.sets) ? input.sets : []).slice(0, MAX_SETS).map(readSet).filter((s) => s !== null);
    if (!sets.length) throw new Error("Tick off at least one set");

    const supabase = await createClient();
    const athlete = await loadAthlete(supabase);
    let kind: ExtraKind = "strength";
    if (input.extraId) {
      const { data: extra, error } = await supabase.from("plan_extras").select("kind, activity_id").eq("id", input.extraId).maybeSingle();
      if (error) throw error;
      if (extra?.activity_id) throw new Error("Already logged");
      if (extra?.kind === "core") kind = "core";
    }
    const name = input.name.trim().slice(0, 80) || EXTRA_LABELS[kind];
    const watchId = typeof input.watchId === "string" && input.watchId ? input.watchId.slice(0, 64) : null;
    if (watchId) {
      const { data: saved } = await supabase.from("activities").select("id").contains("details", { watchId }).limit(1).maybeSingle();
      if (saved) return { ok: true, id: (saved as { id: string }).id };
    }
    const healthId = typeof input.healthId === "string" && input.healthId ? input.healthId : null;
    const { data: recorded } = healthId ? await supabase.from("activities").select("id, details").eq("source", "apple_health").eq("external_id", healthId).maybeSingle() : { data: null };
    // The session, its sets and the link to the planned one are saved together, or not at all.
    const writes: unknown[] = [];
    let id: string;
    if (recorded) {
      // Health's copy came in first: it becomes the lift, keeping the Watch's heart rate.
      const was = ((recorded as { details: Record<string, unknown> | null }).details ?? {}) as Record<string, unknown>;
      const details = { ...was, ...(was.effortFrom === "rated" ? {} : { effort, effortFrom: "logged" }), watchId };
      id = (recorded as { id: string }).id;
      writes.push(supabase.from("activities").update({ name, training_stress: effortStress(seconds, Number(details.effort) || effort), details }).eq("id", id));
    } else {
      id = crypto.randomUUID();
      writes.push(
        supabase.from("activities").insert({
          id,
          user_id: athlete.userId,
          source: "app",
          sport: EXTRA_SPORT[kind],
          name,
          started_at: started.toISOString(),
          duration_seconds: seconds,
          training_stress: effortStress(seconds, effort),
          stress_method: "effort",
          details: { effort, effortFrom: "logged", ...(watchId ? { watchId } : {}) },
        }),
      );
    }
    writes.push(
      supabase
        .from("lift_sets")
        .insert(sets.map((s, i) => ({ user_id: athlete.userId, activity_id: id, exercise: s.exercise, position: i, kg: s.kg, reps: s.reps, seconds: s.seconds ?? null, metres: s.metres ?? null }))),
    );
    if (input.extraId) writes.push(supabase.from("plan_extras").update({ activity_id: id, effort, minutes: Math.max(5, Math.round(seconds / 60)) }).eq("id", input.extraId));
    await writeTogether(writes);
    revalidatePath("/", "layout");
    return { ok: true, id };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
}
