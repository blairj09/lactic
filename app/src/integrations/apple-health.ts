// Apple Health, which only lives on the iPhone. The best way in is Lactic on a paired iPhone: it
// reads Health directly (src/phone/health.ts) and its rows reach this computer in the sync, or
// straight away from a background wake (src/phone/computer.ts). Without it, a Shortcut (or the
// Health Auto Export app) saves a JSON file into iCloud Drive/Lactic each morning, and Lactic
// imports whatever lands there. Both use the same formats the web app's /api/health took, parsed
// by the same engine code.

import { autoExportSamples, columnDaySamples, columnSamples, cutShortNight, healthDays, healthNights, healthWeighIns } from "@/lib/engine/health-import";
import { loadAthlete, storeRides } from "@/lib/activities";
import { healthRuns } from "@/lib/engine/runs";
import { healthSessions, matchLogged, mergedDetails, type LoggedSession, type SessionDetails } from "@/lib/engine/sessions";
import { createClient } from "~/db/supabase-client";
import { invoke, isDesktop, isPhone, os } from "~/platform/native";
import { getSetting, setSetting } from "~/settings/store";
import { revalidatePath } from "~/shims/next-cache";
import { provideRecoverySetup } from "@/lib/recovery-source";
import { registerJob } from "./background";

export const SOURCE = "apple_health" as const;
/** Where a phone's workouts are kept: Apple Health on an iPhone, Health Connect on Android. */
const workoutSource = (body: Record<string, unknown>) => (body.source === "healthconnect" ? ("health_connect" as const) : SOURCE);
const FOLDER_SETTING = "health.folder";
/** The source picked in Sleep and recovery setup: "apple", or "watch" / "android" (both through intervals.icu). */
export const SOURCE_SETTING = "health.source";
/** Set by Lactic on the iPhone each time it reads Health (synced, so the computer sees it too). */
export const IPHONE_SETTING = "health.iphone";

/** A paired phone quiet this long is worth pointing out: it syncs every few minutes while open. */
const QUIET_MS = 3 * 3600_000;

export interface IphoneHealth {
  /** When the iPhone last read Health. */
  at: string;
  latest: string | null;
  nights: number;
  days: number;
}

export interface PairedPhone {
  id: string;
  name: string;
  pairedAt: number;
  lastSeen: number | null;
}

/** The iPhone paired with this computer, if any (null on the phone itself and outside the app). */
export async function pairedPhone(): Promise<PairedPhone | null> {
  if (!isDesktop || isPhone()) return null;
  const status = await invoke<{ devices: PairedPhone[] }>("phone_status").catch(() => null);
  return [...(status?.devices ?? [])].sort((a, b) => (b.lastSeen ?? 0) - (a.lastSeen ?? 0))[0] ?? null;
}

/** Health is coming from Lactic on a paired iPhone, so the Shortcut folder isn't needed. */
export async function phoneSuppliesHealth(): Promise<boolean> {
  const [phone, iphone] = await Promise.all([pairedPhone(), getSetting<IphoneHealth | null>(IPHONE_SETTING, null)]);
  return Boolean(phone && iphone);
}

/** On the phone: whether this app has asked for Health (iOS keeps each app's permission apart). Elsewhere true. */
async function healthConnectedHere(): Promise<boolean> {
  if (!isPhone()) return true;
  const { phoneStatus } = await import("~/phone/plugin");
  const status = await phoneStatus().catch(() => null);
  return Boolean(status?.healthAvailable && status.healthAsked && !status.healthToAsk);
}

// Today names the rider's recovery source from this.
provideRecoverySetup(async () => {
  const [picked, last, synced, connectedHere, phone] = await Promise.all([
    getSetting<string | null>(SOURCE_SETTING, null),
    getSetting<{ nights: number; days: number } | null>("health.lastImport", null),
    getSetting<IphoneHealth | null>(IPHONE_SETTING, null),
    healthConnectedHere(),
    pairedPhone().catch(() => null),
  ]);
  // On a phone that hasn't connected Health itself (a second Lactic app on the same iPhone, say),
  // the read that synced in was another app's: this phone isn't receiving anything, so Today asks
  // to connect instead of waiting for a night that will never come.
  const iphone = connectedHere ? synced : null;
  return {
    picked: picked === "apple" ? "apple" : picked === "watch" || picked === "android" ? "intervals" : null,
    appleReceiving: connectedHere && Boolean(iphone || (last && (last.nights > 0 || last.days > 0))),
    iphone: iphone ? { readAt: iphone.at, here: isPhone(), quietSince: phone?.lastSeen && Date.now() - phone.lastSeen > QUIET_MS ? new Date(phone.lastSeen).toISOString() : null } : null,
    // On the Android app, the phone's own health store is Health Connect.
    appleName: os() === "android" ? "Health Connect" : "Apple Health",
  };
});

interface Entry {
  name: string;
  path: string;
  modifiedMs: number;
  size: number;
  isDir: boolean;
}

export interface IngestResult {
  nights: number;
  days: number;
  latest: string | null;
  /** Weigh-ins from other scales and apps in Health, newly added. */
  weighIns?: number;
  /** Runs newly added or changed. */
  runs?: number;
  /** Lifts, core and yoga newly added or changed. */
  sessions?: number;
}

const num = (v: unknown, lo: number, hi: number) => {
  const n = typeof v === "number" ? v : typeof v === "string" ? parseFloat(v.replace(",", ".")) : NaN;
  return Number.isFinite(n) && n >= lo && n <= hi ? n : null;
};

/** Writes one body (any of the accepted shapes) into recovery_days and health_days. */
export async function ingestHealth(body: Record<string, unknown>): Promise<IngestResult> {
  const supabase = createClient();
  const out: IngestResult = { nights: 0, days: 0, latest: null };

  const exported = autoExportSamples(body);
  const columns = exported ?? columnSamples(body);
  const nightInput = columns ?? ("sleep" in body || "restingHr" in body || (typeof body.hrv === "string" && body.hrv.includes("|")) ? body : null);
  const kind = exported ? "sdnn" : String(body.hrvKind ?? "sdnn").trim().toLowerCase() === "rmssd" ? "rmssd" : "sdnn";

  if (nightInput) {
    const nights = healthNights({
      sleep: nightInput.sleep,
      hrv: nightInput.hrv,
      restingHr: nightInput.restingHr,
      wristTemp: nightInput.wristTemp,
      respiratoryRate: nightInput.respiratoryRate,
    }).slice(-400);
    const iso = (unix: number | null) => (unix === null ? null : new Date(unix * 1000).toISOString());
    if (nights.length) {
      const { data: existing } = await supabase.from("recovery_days").select("*").in("day", nights.map((n) => n.day));
      const prior = new Map(((existing ?? []) as Record<string, unknown>[]).map((r) => [String(r.day), r]));
      const rows = nights.map((n) => {
        const was = prior.get(n.day) ?? {};
        const pick = <T>(v: T | null, key: string) => (v ?? (was[key] as T | undefined) ?? null);
        const hrv = num(n.hrv, 1, 400);
        const unix = (v: unknown) => (typeof v === "string" ? Date.parse(v) / 1000 : null);
        // Only the end of a night already stored in full (the read began partway through it): keep the stored sleep.
        const keepSleep = cutShortNight(
          { start: unix(was.sleep_start), end: unix(was.sleep_end), asleepHours: was.sleep_hours === undefined || was.sleep_hours === null ? null : Number(was.sleep_hours) },
          { start: n.start, end: n.end, asleepHours: n.asleepHours },
        );
        const sleep = <T>(v: T | null, key: string) => (keepSleep ? ((was[key] as T | undefined) ?? null) : pick(v, key));
        return {
          day: n.day,
          hrv_ms: pick(hrv, "hrv_ms"),
          hrv_kind: hrv !== null ? kind : pick(null, "hrv_kind"),
          resting_hr: pick(num(n.restingHr, 25, 150), "resting_hr"),
          sleep_hours: sleep(num(n.asleepHours, 0, 24), "sleep_hours"),
          sleep_deep_hours: sleep(num(n.deepHours, 0, 24), "sleep_deep_hours"),
          sleep_rem_hours: sleep(num(n.remHours, 0, 24), "sleep_rem_hours"),
          sleep_core_hours: sleep(num(n.coreHours, 0, 24), "sleep_core_hours"),
          sleep_awake_hours: sleep(num(n.awakeHours, 0, 24), "sleep_awake_hours"),
          sleep_start: sleep(iso(n.start), "sleep_start"),
          sleep_end: sleep(iso(n.end), "sleep_end"),
          wrist_temp_c: pick(n.wristTempC, "wrist_temp_c"),
          respiratory_rate: pick(n.respiratoryRate, "respiratory_rate"),
          sleep_segments: !keepSleep && n.segments.length ? n.segments.map((g) => [g.start, g.end, g.stage]) : pick(null, "sleep_segments"),
          // The Android app's reader says so; everything else is Apple Health (Shortcut, app or HealthKit).
          source: body.source === "healthconnect" ? "health_connect" : "shortcut",
        };
      });
      const { error } = await supabase.from("recovery_days").upsert(rows, { onConflict: "user_id,day" });
      if (error) throw new Error(error.message);
      out.nights = rows.length;
      const last = nights.at(-1)!;
      out.latest = `${last.day}: ${last.asleepHours === null ? "no sleep" : `${last.asleepHours.toFixed(1)} h asleep`}${last.hrv === null ? "" : `, HRV ${Math.round(last.hrv)} ms`}`;
    }
  }

  const daySamples = columnDaySamples(body);
  if (daySamples) {
    const days = healthDays(daySamples).slice(-400);
    if (days.length) {
      const { data: existing } = await supabase.from("health_days").select("*").in("day", days.map((d) => d.day));
      const prior = new Map(((existing ?? []) as { day: string; hr_minutes: (number | null)[] | null; active_kcal: number | null; steps: number | null; vo2max: number | null }[]).map((r) => [r.day, r]));
      const rows = days.map((d) => {
        const was = prior.get(d.day);
        const fresh = d.hrMinutes.length === 1440 && d.hrMinutes.some((v) => v !== null) ? d.hrMinutes.map((v) => (v !== null && v >= 25 && v <= 240 ? Math.round(v) : null)) : null;
        const hr = !fresh ? (was?.hr_minutes ?? null) : was?.hr_minutes?.length === 1440 ? fresh.map((v, i) => v ?? was.hr_minutes![i]) : fresh;
        const max = (a: number | null, b: number | null | undefined) => (a === null ? (b ?? null) : b == null ? a : Math.max(a, b));
        return {
          day: d.day,
          hr_minutes: hr,
          active_kcal: max(num(d.activeKcal, 0, 20000), was?.active_kcal),
          steps: max(num(d.steps, 0, 200000) === null ? null : Math.round(d.steps!), was?.steps),
          vo2max: num(d.vo2max, 10, 95) ?? was?.vo2max ?? null,
          source: SOURCE,
        };
      });
      const { error } = await supabase.from("health_days").upsert(rows, { onConflict: "user_id,day" });
      if (error) throw new Error(error.message);
      out.days = rows.length;
    }
  }

  out.weighIns = await ingestWeighIns(body);
  // Only where Health was read: the computer gets the phone's runs as rows in the sync, and saving
  // them here too would give each run two ids.
  if (isPhone()) {
    out.runs = await ingestRuns(body);
    out.sessions = await ingestSessions(body);
  }
  return out;
}

/**
 * Lifts, core and yoga from the phone's workouts. One logged by hand in Lactic the same day becomes the
 * recorded one (same row, so the plan keeps its link), keeping the effort you logged unless you rated it
 * on the Watch.
 */
export async function ingestSessions(body: Record<string, unknown>): Promise<number> {
  const sessions = healthSessions(body);
  const source = workoutSource(body);
  if (!sessions.length) return 0;
  const supabase = createClient();
  const { data: existing, error } = await supabase
    .from("activities")
    .select("external_id, duration_seconds, average_hr, details")
    .eq("source", source)
    .in("external_id", sessions.map((s) => s.id));
  if (error) throw new Error(error.message);
  const stored = new Map(((existing ?? []) as { external_id: string; duration_seconds: number; average_hr: number | null; details: SessionDetails | null }[]).map((r) => [r.external_id, r]));
  const fresh = sessions.filter((s) => {
    const was = stored.get(s.id);
    if (!was) return true;
    const sameHr = was.average_hr === null || s.summary.averageHeartRate === null ? was.average_hr === s.summary.averageHeartRate : Math.abs(Number(was.average_hr) - s.summary.averageHeartRate) <= 0.5;
    // Rated on the Watch after Lactic first read it: take the new effort.
    const newRating = s.details.effortFrom === "rated" && was.details?.effortFrom !== "rated";
    return was.duration_seconds !== s.summary.durationSeconds || !sameHr || newRating;
  });
  if (!fresh.length) return 0;

  // Logged by hand on the same days and not yet tied to a recorded session.
  const { timezone } = await loadAthlete(supabase);
  const starts = fresh.map((s) => Date.parse(s.startedAt));
  const { data: hand } = await supabase
    .from("activities")
    .select("id, sport, started_at")
    .eq("source", "app")
    .eq("stress_method", "effort")
    .gte("started_at", new Date(Math.min(...starts) - 86_400_000).toISOString())
    .lte("started_at", new Date(Math.max(...starts) + 86_400_000).toISOString());
  const handRows = (hand ?? []) as { id: string; sport: string; started_at: string }[];
  const { data: efforts } = handRows.length ? await supabase.from("plan_extras").select("activity_id, effort").in("activity_id", handRows.map((r) => r.id)) : { data: [] };
  const effortOf = new Map(((efforts ?? []) as { activity_id: string; effort: number | null }[]).map((e) => [e.activity_id, e.effort]));
  const logged: LoggedSession[] = handRows.map((r) => ({ id: r.id, sport: r.sport, startedAt: new Date(r.started_at), effort: effortOf.get(r.id) ?? null }));
  const matches = matchLogged(fresh.filter((s) => !stored.has(s.id)), logged, timezone);
  for (const [sessionId, hand] of matches) {
    // The hand-logged row becomes the recorded one; storeRides then fills in the rest.
    const { error: moveError } = await supabase.from("activities").update({ source, external_id: sessionId, updated_at: new Date().toISOString() }).eq("id", hand.id);
    if (moveError) throw new Error(moveError.message);
  }

  const { saved } = await storeRides(
    supabase,
    fresh.map((s) => {
      const hand = matches.get(s.id);
      return {
        source,
        externalId: s.id,
        sport: s.sport,
        name: s.name,
        startedAt: s.startedAt,
        distanceMeters: s.distanceMeters ?? null,
        summary: s.summary,
        details: hand ? mergedDetails(s.details, hand) : s.details,
        ...(s.stream ? { stream: { step: s.stream.step, watts: null, cadence: null, target: null, heartRate: s.stream.heartRate } } : {}),
      };
    }),
  );
  return saved;
}

/** Runs from the phone's workouts. One already stored the same is left alone, so a read every few minutes doesn't re-sync it. */
export async function ingestRuns(body: Record<string, unknown>): Promise<number> {
  const runs = healthRuns(body);
  const source = workoutSource(body);
  if (!runs.length) return 0;
  const supabase = createClient();
  const { data: existing, error } = await supabase
    .from("activities")
    .select("external_id, duration_seconds, distance_meters, average_hr")
    .eq("source", source)
    .in("external_id", runs.map((r) => r.id));
  if (error) throw new Error(error.message);
  const stored = new Map(((existing ?? []) as { external_id: string; duration_seconds: number; distance_meters: number | null; average_hr: number | null }[]).map((r) => [r.external_id, r]));
  const near = (a: number | null, b: number | null, by: number) => (a === null || b === null ? a === b : Math.abs(Number(a) - Number(b)) <= by);
  const fresh = runs.filter((r) => {
    const was = stored.get(r.id);
    return !was || was.duration_seconds !== r.summary.durationSeconds || !near(was.distance_meters, r.distanceMeters, 1) || !near(was.average_hr, r.summary.averageHeartRate, 0.5);
  });
  if (!fresh.length) return 0;
  const { saved } = await storeRides(
    supabase,
    fresh.map((r) => ({
      source,
      externalId: r.id,
      sport: "run",
      name: r.name,
      startedAt: r.startedAt,
      distanceMeters: r.distanceMeters,
      summary: r.summary,
      details: r.details,
      ...(r.stream ? { stream: { step: r.stream.step, watts: null, cadence: null, target: null, heartRate: r.stream.heartRate, speed: r.stream.speed } } : {}),
    })),
  );
  return saved;
}

/** A weigh-in already in Lactic this close to one from Health is the same one (a scale that writes to both). */
const SAME_WEIGH_IN_MS = 10 * 60_000;

/** Weigh-ins from other scales and apps in Apple Health, as body measurements; the profile weight follows the newest. */
async function ingestWeighIns(body: Record<string, unknown>): Promise<number> {
  const weighIns = healthWeighIns(body);
  if (!weighIns.length) return 0;
  const supabase = createClient();
  const from = new Date((weighIns[0].at - 86_400) * 1000).toISOString();
  const { data: existing, error } = await supabase.from("body_measurements").select("measured_at").gte("measured_at", from);
  if (error) throw new Error(error.message);
  const times = ((existing ?? []) as { measured_at: string }[]).map((m) => Date.parse(m.measured_at));
  const fresh = weighIns
    .filter((w) => !times.some((t) => Math.abs(t - w.at * 1000) < SAME_WEIGH_IN_MS))
    .map((w) => ({ measured_at: new Date(w.at * 1000).toISOString(), source: SOURCE, weight_kg: w.weightKg, body_fat_pct: w.bodyFatPercent }));
  if (!fresh.length) return 0;
  const { error: insertError } = await supabase.from("body_measurements").upsert(fresh, { onConflict: "user_id,measured_at" });
  if (insertError) throw new Error(insertError.message);
  const { data: newest } = await supabase.from("body_measurements").select("measured_at, weight_kg").order("measured_at", { ascending: false }).limit(1);
  const latest = (newest as { measured_at: string; weight_kg: number | string }[] | null)?.[0];
  if (latest && fresh.some((f) => Date.parse(f.measured_at) === Date.parse(latest.measured_at))) {
    await supabase.from("athlete_settings").upsert({ weight_kg: Math.round(Number(latest.weight_kg) * 100) / 100, updated_at: new Date().toISOString() });
  }
  return fresh.length;
}

// --- the iCloud Drive folder --------------------------------------------------------------------

/** iCloud Drive/Lactic, created if needed; null without iCloud Drive (or outside the app). */
export async function healthFolder(): Promise<string | null> {
  if (!isDesktop) return null;
  const custom = await getSetting<string | null>(FOLDER_SETTING, null);
  if (custom) return invoke<string>("folder_ensure", { path: custom });
  const drive = await invoke<string | null>("icloud_drive");
  return drive ? invoke<string>("folder_ensure", { path: `${drive}/Lactic` }) : null;
}

export async function setHealthFolder(path: string | null) {
  await setSetting(FOLDER_SETTING, path);
}

/** Imports every JSON file in the folder, then files it under Imported/. */
export async function importHealthFolder(): Promise<{ ok: boolean; message: string } | void> {
  // The paired iPhone reads Health itself: don't make an iCloud folder nobody fills. A folder the
  // rider chose stays in use.
  if (!(await getSetting<string | null>(FOLDER_SETTING, null)) && (await phoneSuppliesHealth())) return;
  const folder = await healthFolder();
  if (!folder) return;
  const entries = (await invoke<Entry[]>("folder_list", { path: folder })).filter((e) => !e.isDir && /\.(json|txt)$/i.test(e.name));
  if (!entries.length) return;
  let nights = 0;
  let days = 0;
  let latest: string | null = null;
  const failed: string[] = [];
  for (const e of entries.sort((a, b) => a.modifiedMs - b.modifiedMs)) {
    try {
      const body = JSON.parse(await invoke<string>("file_read_text", { path: e.path }));
      const r = await ingestHealth(body);
      nights += r.nights;
      days += r.days;
      latest = r.latest ?? latest;
      await invoke("file_move_into", { path: e.path, folder: `${folder}/Imported` });
    } catch (err) {
      failed.push(`${e.name}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  if (nights || days) revalidatePath("/");
  await setSetting("health.lastImport", { at: new Date().toISOString(), nights, days, latest, failed });
  return {
    ok: failed.length === 0,
    message: failed.length ? `Couldn't read ${failed.join("; ")}` : `Imported ${nights} night${nights === 1 ? "" : "s"} and ${days} day${days === 1 ? "" : "s"}${latest ? `. Latest ${latest}` : ""}.`,
  };
}

registerJob("health", importHealthFolder);
