// Strength on Apple Watch (ios/watch/Lift.swift). The Watch logs a lift on its own, so it works with
// the phone in a locker: this gives it last time's sets and what beats each best (the kit, sent with
// every widget snapshot), passes the draft both ways while the two are in reach, and saves lifts the
// Watch finished. The Watch saves its Strength workout to Health itself (heart rate, rings, effort);
// the sets join that session in Lactic, not a second one.

import { finishHyrox } from "@/app/hyrox/actions";
import { finishLift } from "@/app/lift/actions";
import { loadAthlete } from "@/lib/activities";
import { localDate } from "@/lib/engine/activity";
import { hyroxWatchKit, readWatchHyroxDone } from "@/lib/engine/hyrox-session";
import { watchLiftKit as buildKit } from "@/lib/engine/lifts";
import { lifts, RUNNING_OFFERED, sports } from "@/lib/sports";
import { readUnits } from "@/lib/units";
import { EXTRA_LABELS } from "@/lib/engine/extras";
import { loadExtras } from "@/lib/extras-data";
import { LIFT_DRAFT_EVENT, readDraft, storeDraft, storedDraft, type LiftDraft } from "@/lib/lift-draft";
import { loadLiftHistory } from "@/lib/lifts-data";
import { loadGoals } from "@/lib/training";
import { createClient } from "~/db/supabase-client";
import { isPhone, os } from "~/platform/native";
import { logEvent } from "~/support/log";
import { ackWatchLifts, onWatchLift, takeWatchLifts, watchLiftDraft, watchLiftEnd, watchLiftKit, watchLiftStart, type WatchLiftDone } from "./plugin";

const YEAR_MS = 365 * 86_400_000;

export const canUseWatchLift = () => isPhone() && os() === "ios";

/** Sends the Watch today's planned lift, last time's sets and what beats each best, and today's Hyrox session. */
export async function sendLiftKit(): Promise<void> {
  if (!canUseWatchLift()) return;
  const supabase = createClient() as never;
  const athlete = await loadAthlete(supabase);
  const today = localDate(new Date(), athlete.timezone);
  const [history, extras, goals] = await Promise.all([
    loadLiftHistory(supabase, { since: new Date(Date.now() - YEAR_MS) }),
    loadExtras(supabase, today, today, athlete.timezone),
    loadGoals(supabase),
  ]);
  const lift = extras.find((e) => (e.kind === "strength" || e.kind === "core") && !e.done && e.via === "lactic");
  const planned = lift ? { id: lift.id, name: EXTRA_LABELS[lift.kind], minutes: lift.minutes } : null;
  // Targets come from the next Hyrox's goal time, as on the phone's Hyrox screen.
  const session = extras.find((e) => e.kind === "hyrox" && !e.done && e.hyrox);
  const goal = goals.find((g) => g.kind === "hyrox" && g.date >= today && g.goalSeconds);
  const hyrox = RUNNING_OFFERED && session?.hyrox ? hyroxWatchKit(session.hyrox, session.id, today, goal?.goalSeconds ?? null) : null;
  // Riders with strength and core off get no Start a lift card on the Watch (Settings → Add to your plan).
  const off = !lifts(sports()) && !planned;
  await watchLiftKit(JSON.stringify({ ...buildKit(history, planned, today, readUnits() === "imperial" ? "lb" : "kg"), hyrox, off }));
}

let pushTimer: ReturnType<typeof setTimeout> | undefined;

/** The draft changed here: the Watch shows the same (a moment later, so typing doesn't flood it). */
export function pushDraftToWatch(draft: LiftDraft) {
  if (!canUseWatchLift()) return;
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => void watchLiftDraft(JSON.stringify(draft)).catch(() => {}), 400);
}

/** A new lift here: open the Watch with a Strength workout for heart rate, once it has the draft. */
export async function startLiftOnWatch(draft: LiftDraft) {
  if (!canUseWatchLift()) return;
  await watchLiftDraft(JSON.stringify(draft)).catch(() => {});
  await watchLiftStart().catch((e: unknown) => logEvent("health", "info", `Watch not started for a lift: ${e instanceof Error ? e.message : String(e)}`));
}

/** Saved or thrown away here: the Watch stops its workout (and saves it to Health with this effort when kept). */
export function endLiftOnWatch(draft: LiftDraft, saved: boolean, effort: number | null) {
  if (!canUseWatchLift()) return;
  clearTimeout(pushTimer);
  void watchLiftEnd(draft.id, saved, effort).catch(() => {});
}

const tell = (detail: { savedId?: string; discarded?: boolean } = {}) => window.dispatchEvent(new CustomEvent(LIFT_DRAFT_EVENT, { detail }));

/** Takes what the Watch sent: a newer draft replaces this one; finished lifts are saved. */
export async function takeFromWatch(): Promise<void> {
  if (!canUseWatchLift()) return;
  const { draft, done, gone } = await takeWatchLifts();
  const here = storedDraft();
  if (here && gone.includes(here.id)) {
    storeDraft(null);
    tell({ discarded: true });
  }
  if (draft) {
    const incoming = readDraft(JSON.parse(draft));
    const now = storedDraft();
    if (incoming && !gone.includes(incoming.id) && (!now || incoming.updatedAt > now.updatedAt)) {
      storeDraft(incoming);
      tell();
    }
  }
  const saved: string[] = [];
  for (const json of done) {
    let lift: WatchLiftDone;
    try {
      lift = JSON.parse(json) as WatchLiftDone;
    } catch {
      continue;
    }
    const hyrox = readWatchHyroxDone(lift);
    if (hyrox) {
      const r = await finishHyrox({ extraId: hyrox.extraId, startedAt: hyrox.startedAt, effort: hyrox.effort, record: hyrox.record, watchId: hyrox.id });
      if (r.ok || r.message === "Already logged") saved.push(hyrox.id);
      else logEvent("health", "warn", `Hyrox session from Apple Watch not saved: ${r.message}`);
      continue;
    }
    const r = await finishLift({ extraId: lift.extraId, name: lift.name, startedAt: lift.startedAt, seconds: Math.max(60, lift.seconds), effort: lift.effort, sets: lift.sets, watchId: lift.id, healthId: lift.healthId });
    if (!r.ok && r.message !== "Already logged") {
      logEvent("health", "warn", `Lift from Apple Watch not saved: ${r.message}`);
      continue;
    }
    saved.push(lift.id);
    if (storedDraft()?.id === lift.id) {
      storeDraft(null);
      tell(r.ok ? { savedId: r.id } : {});
    }
  }
  if (saved.length) {
    await ackWatchLifts(saved);
    window.dispatchEvent(new Event("lactic:data-changed"));
  }
}

/** Listens for the Watch while the app runs. */
export function startWatchLift(): () => void {
  if (!canUseWatchLift()) return () => {};
  const take = () => void takeFromWatch().catch((e: unknown) => logEvent("health", "warn", `Watch lift not taken: ${e instanceof Error ? e.message : String(e)}`));
  take();
  const stop = onWatchLift(take).catch(() => () => {});
  const onVisible = () => {
    if (document.visibilityState === "visible") take();
  };
  document.addEventListener("visibilitychange", onVisible);
  return () => {
    document.removeEventListener("visibilitychange", onVisible);
    void stop.then((s) => s());
  };
}
