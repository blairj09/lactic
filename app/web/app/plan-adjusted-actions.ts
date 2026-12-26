"use server";

// Today's "Plan adjusted" card: swap today's key ride with the easier day it offers (or ride today easy), or keep the plan.

import { revalidatePath } from "next/cache";
import { recordChange } from "~/history/changes";
import { getSetting, setSetting } from "~/settings/store";
import { createClient } from "@/lib/supabase/server";
import { applyChange } from "./coach/actions";
import type { ActionResult } from "./actions";
import { PLAN_ADJUST_KEPT } from "@/lib/engine/recorded-adapt";

async function answered(ids: string[]) {
  const before = await getSetting<string[]>(PLAN_ADJUST_KEPT, []).catch(() => [] as string[]);
  await setSetting(PLAN_ADJUST_KEPT, [...new Set([...ids, ...before])].slice(0, 50));
}

export async function swapForRecorded(date: string, otherDate: string, ids: string[]): Promise<ActionResult> {
  try {
    const supabase = await createClient();
    const message = await recordChange({}, () => applyChange(supabase, { kind: "swap", date, otherDate }));
    await answered(ids);
    revalidatePath("/", "layout");
    return { ok: true, message };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
}

/** Today's key ride swapped to the check-in's endurance ride, when no later day can take it. */
export async function rideEasier(date: string, ids: string[]): Promise<ActionResult> {
  try {
    const supabase = await createClient();
    const message = await recordChange({}, () => applyChange(supabase, { kind: "day", date, option: "endurance" }));
    await answered(ids);
    revalidatePath("/", "layout");
    return { ok: true, message };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
}

export async function keepPlan(ids: string[]): Promise<ActionResult> {
  await answered(ids);
  revalidatePath("/", "layout");
  return { ok: true, message: "" };
}
