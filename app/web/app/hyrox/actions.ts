"use server";

// Saving a Hyrox session done split by split: an activity that counts by effort × time, with its splits.

import { revalidatePath } from "next/cache";
import { loadAthlete } from "@/lib/activities";
import { effortStress } from "@/lib/engine/all-training";
import { readHyroxRecord } from "@/lib/engine/hyrox-session";
import { oneAtATime } from "@/lib/one-at-a-time";
import { createClient, writeTogether } from "@/lib/supabase/server";

export type FinishResult = { ok: true; id: string } | { ok: false; message: string };

interface HyroxInput {
  extraId?: string | null;
  startedAt: string;
  effort: number;
  record: unknown;
  watchId?: string | null;
}

/** A session can arrive from the Watch twice at once; the second waits and finds it saved. */
const queue = oneAtATime();

/** `watchId`: finished on Apple Watch, so it's saved once however often the Watch sends it. */
export async function finishHyrox(input: HyroxInput): Promise<FinishResult> {
  return queue(() => saveHyrox(input));
}

async function saveHyrox(input: HyroxInput): Promise<FinishResult> {
  try {
    const effort = Math.round(Number(input.effort));
    if (!(effort >= 1 && effort <= 10)) throw new Error("Pick an effort from 1 to 10");
    const started = new Date(input.startedAt);
    if (!Number.isFinite(started.getTime()) || started.getTime() > Date.now() + 60_000) throw new Error("Unknown start time");
    const record = readHyroxRecord(input.record);
    if (!record || !record.splits.length) throw new Error("Finish at least one step");
    const seconds = record.splits.reduce((t, s) => t + s.seconds, 0);
    if (!(seconds >= 60 && seconds <= 6 * 3600)) throw new Error("A session runs 1 minute to 6 hours");
    const supabase = await createClient();
    const athlete = await loadAthlete(supabase);
    const watchId = typeof input.watchId === "string" && input.watchId ? input.watchId.slice(0, 64) : null;
    if (watchId) {
      const { data: saved } = await supabase.from("activities").select("id").contains("details", { watchId }).limit(1).maybeSingle();
      if (saved) return { ok: true, id: (saved as { id: string }).id };
    }
    if (input.extraId) {
      const { data: extra, error } = await supabase.from("plan_extras").select("activity_id").eq("id", input.extraId).maybeSingle();
      if (error) throw error;
      if (extra?.activity_id) throw new Error("Already logged");
    }
    // The session and the link to the planned one are saved together, or not at all.
    const id = crypto.randomUUID();
    await writeTogether([
      supabase.from("activities").insert({
        id,
        user_id: athlete.userId,
        source: "app",
        sport: "hyrox",
        name: record.workout.name,
        started_at: started.toISOString(),
        duration_seconds: seconds,
        training_stress: effortStress(seconds, effort),
        stress_method: "effort",
        details: { effort, effortFrom: "logged", hyrox: record, ...(watchId ? { watchId } : {}) },
      }),
      ...(input.extraId ? [supabase.from("plan_extras").update({ activity_id: id, effort, minutes: Math.max(5, Math.round(seconds / 60)) }).eq("id", input.extraId)] : []),
    ]);
    revalidatePath("/", "layout");
    return { ok: true, id };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
}
