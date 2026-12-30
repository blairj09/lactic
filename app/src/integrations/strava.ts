// Strava: rides recorded in Lactic are posted to the rider's Strava as Lactic activities, titled
// with the workout and described with how each interval went (web/lib/strava/describe.ts).
//
// Sign-in and token refreshes happen in the Rust core (src-tauri/src/strava.rs) through the
// lactic.fit relay, which holds Strava's client secret; the tokens stay in the keychain and uploads
// carry the `keychain:strava` placeholder. Experimental for now (Settings → Experimental features).
//
// A ride is queued when it's saved and sent by the "strava" background job: upload the FIT file,
// then check back until Strava has made the activity.
//
// One device posts, so no ride goes twice: the computer, or an iPhone used on its own. A paired
// iPhone still queues the rides it records (and "Post to Strava" from a ride page), but the queue
// syncs to the computer and the computer sends them. The sign-in follows the rider between the two
// (secrets.rs SYNCED, newer sign-in wins), so the rider can connect on either one, but only the
// device that posts refreshes it.

import { lapStarts, type RideInterval } from "@/lib/engine/ride-detail";
import type { Workout } from "@/lib/engine/workout";
import { stravaDescription, stravaTitle } from "@/lib/strava/describe";
import { encodeRideFit } from "@/lib/fit/encode";
import { storedRideSamples } from "@/lib/fit/stored";
import { loadSeconds, loadStream } from "@/lib/activities";
import { createClient } from "~/db/supabase-client";
import { invoke, isDesktop, isPhone, os } from "~/platform/native";
import { phoneStatus, webAuth } from "~/phone/plugin";
import { placeholder, secretStatus } from "~/platform/secrets";
import { revalidatePath } from "~/shims/next-cache";
import { logEvent } from "~/support/log";
import { notifyChanged, registerJob } from "./background";
import { askCoachForTitle, nameRide, type CoachNames } from "./strava-names";
import type { TitledRide } from "@/lib/strava/coach-title";

export const STRAVA_RELAY = "https://lactic.fit/api/strava";
export const SECRET_STRAVA = "strava";
const API = "https://www.strava.com/api/v3";
/** Strava's own orange, for the Connect with Strava button and its mark. */
export const STRAVA_ORANGE = "#FC5200";

/** Uploads that keep failing (Strava down, a file it can't read) stop being tried after this many goes. */
const MAX_TRIES = 6;
/** A send still marked as going after this long was cut off, and is tried again. */
const STALE_SEND_MS = 10 * 60_000;
/** Rides older than this when they'd go are dropped from the queue instead. */
const GIVE_UP_MS = 7 * 86_400_000;

type Db = ReturnType<typeof createClient>;

export interface StravaConnection {
  athleteId: string;
  athleteName: string;
  uploadRides: boolean;
  needsReconnect: boolean;
  connectedAt: string;
}

export interface StravaUpload {
  activityId: string;
  status: "pending" | "sending" | "processing" | "sent" | "skipped" | "failed";
  stravaId: string | null;
  error: string | null;
  updatedAt: string;
  name: string | null;
}

/** Where Strava's sign-in sends the iPhone back to (inside lactic.fit, the API app's callback domain). */
export const STRAVA_PHONE_REDIRECT = "lactic://lactic.fit/strava";

/**
 * Who posts this device's rides: "here" (a computer, or an iPhone on its own), "computer" (an
 * iPhone paired with a computer, which posts for it), or "nowhere" (outside the app, or a phone
 * that can't sign in to Strava yet).
 */
export async function stravaPoster(): Promise<"here" | "computer" | "nowhere"> {
  if (!isDesktop) return "nowhere";
  if (!isPhone()) return "here";
  const paired = await phoneStatus()
    .then((s) => !!s.paired)
    .catch(() => false);
  if (paired) return "computer";
  return os() === "ios" ? "here" : "nowhere";
}

/** Reads the address Strava's sign-in came back to on the iPhone: the code and what the rider allowed. */
export function readStravaReturn(url: string, state: string): { code: string; scope: string } {
  let back: URL;
  try {
    back = new URL(url);
  } catch {
    throw new Error("Strava sent back something unexpected. Try again.");
  }
  const q = back.searchParams;
  if (q.get("state") !== state) throw new Error("That Strava sign-in was out of date. Try again.");
  if (q.get("error")) throw new Error("You didn't allow Lactic on Strava.");
  const code = q.get("code");
  if (!code) throw new Error("Strava didn't finish the sign-in. Try again.");
  return { code, scope: q.get("scope") ?? "" };
}

/** The relay's public client id, or null when Strava isn't switched on for Lactic yet (or lactic.fit can't be reached). */
export async function stravaClientId(): Promise<string | null> {
  try {
    const res = await fetch(STRAVA_RELAY, { headers: { "x-lactic-client": "lactic" } });
    if (!res.ok) return null;
    const body: { clientId?: string } = await res.json();
    return body.clientId && /^\d+$/.test(body.clientId) ? body.clientId : null;
  } catch {
    return null;
  }
}

export async function loadStrava(db: Db = createClient()): Promise<StravaConnection | null> {
  const { data, error } = await db.from("strava_connections").select("*").maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return {
    athleteId: data.athlete_id,
    athleteName: data.athlete_name ?? "",
    uploadRides: data.upload_rides !== false,
    needsReconnect: data.needs_reconnect === true,
    connectedAt: data.connected_at,
  };
}

/** Opens Strava's sign-in (the browser on a computer, a sign-in sheet on the iPhone) and saves the connection once the rider allows Lactic. */
export async function connectStrava(): Promise<StravaConnection> {
  const poster = await stravaPoster();
  if (poster === "nowhere") throw new Error(isDesktop ? "Strava connects in Lactic on your computer for now." : "Strava connects in the desktop app.");
  const clientId = await stravaClientId();
  if (!clientId) throw new Error("Strava isn't switched on for Lactic yet, or lactic.fit can't be reached. Try again later.");
  const who = isPhone() ? await connectOnPhone(clientId) : await invoke<{ athleteId: string; name: string; scope: string }>("strava_connect", { clientId });
  const db = createClient();
  const { error } = await db
    .from("strava_connections")
    .upsert(
      { athlete_id: who.athleteId, athlete_name: who.name, scope: who.scope, needs_reconnect: false, connected_at: new Date().toISOString(), updated_at: new Date().toISOString() },
      { onConflict: "user_id" },
    );
  if (error) throw error;
  logEvent("strava", "info", "Connected to Strava.");
  notifyChanged("strava");
  // A paired iPhone hands the sign-in and the connection to the computer, which posts.
  handOver();
  return (await loadStrava(db))!;
}

/** The iPhone's sign-in: Strava's page in the system sign-in sheet, which closes when Strava sends the rider back to Lactic. */
async function connectOnPhone(clientId: string) {
  const state = crypto.randomUUID().replace(/-/g, "");
  const url =
    `https://www.strava.com/oauth/mobile/authorize?client_id=${clientId}&response_type=code&approval_prompt=auto&scope=activity:write` +
    `&state=${state}&redirect_uri=${encodeURIComponent(STRAVA_PHONE_REDIRECT)}`;
  const back = await webAuth(url, "lactic");
  const { code, scope } = readStravaReturn(back.url, state);
  return invoke<{ athleteId: string; name: string; scope: string }>("strava_finish", { code, scope });
}

export async function disconnectStrava() {
  if (isDesktop) await invoke("strava_disconnect").catch((e) => logEvent("strava", "error", `Couldn't sign out of Strava: ${String(e)}`));
  const db = createClient();
  const { error } = await db.from("strava_connections").delete().eq("athlete_id", (await loadStrava(db))?.athleteId ?? "");
  if (error) throw error;
  // Rides still waiting won't go anywhere now.
  await db.from("strava_uploads").update({ status: "skipped", fit_base64: null, error: "Strava was disconnected." }).in("status", ["pending", "sending"]);
  logEvent("strava", "info", "Disconnected from Strava.");
  handOver();
}

export async function setStravaUploads(on: boolean) {
  const db = createClient();
  const { error } = await db.from("strava_connections").update({ upload_rides: on, updated_at: new Date().toISOString() }).neq("athlete_id", "");
  if (error) throw error;
}

/** Queues a ride recorded here for Strava, when Strava is connected and posting is on. */
export async function queueStravaRide(activityId: string, fit: Uint8Array) {
  const db = createClient();
  const connection = await loadStrava(db);
  if (!connection?.uploadRides) return;
  const { error } = await db
    .from("strava_uploads")
    .upsert({ activity_id: activityId, fit_base64: toBase64(fit), status: "pending", tries: 0, error: null, updated_at: new Date().toISOString() }, { onConflict: "activity_id" });
  if (error) throw error;
  notifyChanged("strava");
  handOver();
}

/** On a paired iPhone: sync now, so the computer has the ride to post. */
function handOver() {
  if (!isPhone()) return;
  void import("~/phone/link").then((l) => l.syncWithComputer()).catch(() => {});
}

/** A ride's place on the way to Strava, for its ride page: null when it was never sent. */
export async function stravaUploadFor(activityId: string): Promise<StravaUpload | null> {
  const db = createClient();
  const { data, error } = await db.from("strava_uploads").select("activity_id, status, strava_id, error, updated_at").eq("activity_id", activityId).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return { activityId: data.activity_id, status: data.status, stravaId: data.strava_id ?? null, error: data.error ?? null, updatedAt: data.updated_at, name: null };
}

/** Sends an earlier ride recorded here to Strava (rides saved before Strava was connected, or one that failed). */
export async function postRideToStrava(activityId: string) {
  const db = createClient();
  const connection = await loadStrava(db);
  if (!connection) throw new Error("Connect Strava in Settings → Connections first.");
  if (connection.needsReconnect) throw new Error("Strava signed Lactic out. Connect Strava again in Settings.");
  const { data: ride, error } = await db.from("activities").select("started_at, source, power_curve").eq("id", activityId).maybeSingle();
  if (error) throw error;
  const [stream, seconds] = await Promise.all([loadStream(db, activityId), loadSeconds(db, activityId)]);
  if (!ride || !stream || !(stream.watts?.length || stream.heartRate?.length)) throw new Error("This ride has no recording to send.");
  const { data: settings } = await db.from("athlete_settings").select("weight_kg").maybeSingle();
  const weightKg = settings?.weight_kg === null || settings?.weight_kg === undefined ? null : Number(settings.weight_kg);
  const samples = storedRideSamples({ ...stream, source: ride.source, seconds, bestSecond: ride.power_curve?.[1] ?? null }, weightKg);
  if (!samples) throw new Error("This ride has no recording to send.");
  const fit = encodeRideFit({
    startedAt: new Date(ride.started_at),
    ...samples,
    laps: lapStarts(stream.intervals),
  });
  const { error: queueError } = await db
    .from("strava_uploads")
    .upsert({ activity_id: activityId, fit_base64: toBase64(fit), status: "pending", tries: 0, error: null, strava_id: null, upload_id: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString() }, { onConflict: "activity_id" });
  if (queueError) throw queueError;
  notifyChanged("strava");
  handOver();
}

/** The latest uploads, newest first, for Settings. */
export async function recentStravaUploads(limit = 5): Promise<StravaUpload[]> {
  const db = createClient();
  const { data, error } = await db.from("strava_uploads").select("activity_id, status, strava_id, error, updated_at").order("updated_at", { ascending: false }).limit(limit);
  if (error) throw error;
  const ids = (data ?? []).map((u) => u.activity_id as string);
  const names = new Map<string, string | null>();
  if (ids.length) {
    const { data: rides } = await db.from("activities").select("id, name").in("id", ids);
    for (const r of rides ?? []) names.set(r.id as string, (r.name as string | null) ?? null);
  }
  return (data ?? []).map((u) => ({
    activityId: u.activity_id,
    status: u.status,
    stravaId: u.strava_id ?? null,
    error: u.error ?? null,
    updatedAt: u.updated_at,
    name: names.get(u.activity_id) ?? null,
  }));
}

export const stravaActivityUrl = (id: string) => `https://www.strava.com/activities/${id}`;

function toBase64(bytes: Uint8Array) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromBase64(b64: string) {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

class Reconnect extends Error {}

async function setUpload(db: Db, activityId: string, fields: Record<string, unknown>, onlyIf?: string) {
  let query = db.from("strava_uploads").update({ ...fields, updated_at: new Date().toISOString() }).eq("activity_id", activityId);
  if (onlyIf) query = query.eq("status", onlyIf);
  const { data, error } = await query.select("activity_id");
  if (error) throw error;
  return data.length > 0;
}

/** Strava's reply to an upload, and to checking on one. */
interface UploadReply {
  id?: number;
  id_str?: string;
  error?: string | null;
  status?: string;
  activity_id?: number | null;
}

async function strava(path: string, init: RequestInit = {}): Promise<Response> {
  const res = await fetch(`${API}${path}`, { ...init, headers: { ...(init.headers ?? {}), authorization: `Bearer ${placeholder(SECRET_STRAVA)}` } });
  if (res.status === 401) throw new Reconnect("Strava signed Lactic out. Connect Strava again.");
  if (res.status === 429) throw new Error("Strava's rate limit is reached. Rides go on the next try.");
  return res;
}

/** A stored ride as the Strava post's words are made from it. */
export async function postedRide(db: Db, activityId: string): Promise<TitledRide | null> {
  const { data: ride, error } = await db
    .from("activities")
    .select("name, started_at, duration_seconds, average_power, normalized_power, training_stress, intensity_factor, average_hr")
    .eq("id", activityId)
    .maybeSingle();
  if (error) throw error;
  if (!ride) return null;
  const { data: stream } = await db.from("activity_streams").select("workout, intervals").eq("activity_id", activityId).maybeSingle();
  return {
    name: ride.name ?? null,
    startedAt: ride.started_at as string,
    durationSeconds: ride.duration_seconds,
    averagePower: ride.average_power ?? null,
    normalizedPower: ride.normalized_power ?? null,
    trainingStress: ride.training_stress ?? null,
    intensityFactor: ride.intensity_factor ?? null,
    averageHr: ride.average_hr ?? null,
    workout: (stream?.workout as Workout | null) ?? null,
    intervals: (stream?.intervals as RideInterval[] | null) ?? null,
  };
}

/** What to post: the title (the coach's, when that experiment is on) and description, from the stored ride. */
async function describeRide(db: Db, activityId: string) {
  const posted = await postedRide(db, activityId);
  if (!posted) return null;
  return { startedAt: posted.startedAt, name: await nameRide(activityId, posted), description: stravaDescription(posted) };
}

/** Settings' "Try on last ride": the coach's title for the latest ride, beside the one it would replace. */
export async function previewCoachTitle(names: Pick<CoachNames, "style" | "prompt">): Promise<{ title: string; usual: string; ride: TitledRide }> {
  const db = createClient();
  const { data, error } = await db.from("activities").select("id").eq("sport", "ride").order("started_at", { ascending: false }).limit(1).maybeSingle();
  if (error) throw error;
  const ride = data ? await postedRide(db, data.id as string) : null;
  if (!ride) throw new Error("Record a ride first, then try again.");
  return { title: await askCoachForTitle(ride, names), usual: stravaTitle(ride), ride };
}

/** Sends one queued ride; resolves with what Strava said. */
async function send(db: Db, activityId: string, fitBase64: string) {
  const ride = await describeRide(db, activityId);
  if (!ride) return setUpload(db, activityId, { status: "skipped", fit_base64: null, error: "The ride was deleted." });
  const form = new FormData();
  form.append("file", new Blob([fromBase64(fitBase64) as BlobPart], { type: "application/vnd.ant.fit" }), "ride.fit");
  form.append("data_type", "fit");
  form.append("name", ride.name);
  form.append("description", ride.description);
  // No `trainer` flag: Strava hides the map and the climbing of a ride that has it, which a virtual
  // route needs. A file with no positions is marked as a trainer ride by Strava itself.
  form.append("external_id", `lactic-${ride.startedAt}`);
  const res = await strava("/uploads", { method: "POST", body: form });
  const reply: UploadReply = await res.json().catch(() => ({}));
  if (!res.ok || reply.error) return uploadFailed(db, activityId, res.status, reply.error ?? `Strava didn't take the ride (${res.status}).`);
  const uploadId = reply.id_str ?? (reply.id !== undefined ? String(reply.id) : null);
  if (reply.activity_id) return setUpload(db, activityId, { status: "sent", upload_id: uploadId, strava_id: String(reply.activity_id), fit_base64: null, error: null });
  return setUpload(db, activityId, { status: "processing", upload_id: uploadId, error: null });
}

/** Strava read the file and said no. A duplicate is skipped; anything else is tried again a few times. */
async function uploadFailed(db: Db, activityId: string, status: number, error: string) {
  const duplicate = /duplicate/i.test(error);
  const { data } = await db.from("strava_uploads").select("tries").eq("activity_id", activityId).maybeSingle();
  const tries = ((data?.tries as number | undefined) ?? 0) + 1;
  const final = duplicate || tries >= MAX_TRIES || (status >= 400 && status < 500 && status !== 408);
  const id = duplicate ? error.match(/activities\/(\d+)/)?.[1] ?? null : null;
  return setUpload(db, activityId, {
    status: duplicate ? "skipped" : final ? "failed" : "pending",
    tries,
    error: duplicate ? "Already on Strava." : error.slice(0, 300),
    ...(id ? { strava_id: id } : {}),
    ...(final ? { fit_base64: null } : {}),
  });
}

/** Checks on an upload Strava is still processing. */
async function check(db: Db, activityId: string, uploadId: string) {
  const res = await strava(`/uploads/${uploadId}`);
  const reply: UploadReply = await res.json().catch(() => ({}));
  if (reply.error) return uploadFailed(db, activityId, 422, reply.error);
  if (reply.activity_id) return setUpload(db, activityId, { status: "sent", strava_id: String(reply.activity_id), fit_base64: null, error: null });
}

/** The background job: refresh the token, send what's waiting, and check on what Strava is processing. */
export async function syncStrava(): Promise<{ ok: boolean; message: string } | void> {
  if (!isDesktop) return;
  // A paired iPhone leaves posting to the computer: its queue goes there when it syncs.
  if ((await stravaPoster()) !== "here") return;
  const db = createClient();
  const connection = await loadStrava(db);
  if (!connection || connection.needsReconnect) return;
  const { data, error } = await db.from("strava_uploads").select("activity_id, fit_base64, status, upload_id, created_at, updated_at").in("status", ["pending", "sending", "processing"]);
  if (error) throw error;
  const now = Date.now();
  const waiting = (data ?? []).filter((u) => !(u.status === "sending" && now - Date.parse(u.updated_at) < STALE_SEND_MS));
  if (!waiting.length) return;

  // Connected on the paired iPhone, and its sign-in hasn't come across yet (it travels on the next
  // sync over Wi-Fi): wait for it rather than calling the connection signed out.
  if (!(await secretStatus("strava.refresh").catch(() => "unknown"))) return { ok: false, message: "Waiting for the Strava sign-in from your iPhone." };
  try {
    await invoke("strava_refresh");
  } catch (e) {
    if (String(e).startsWith("reconnect:")) {
      await db.from("strava_connections").update({ needs_reconnect: true }).neq("athlete_id", "");
      return { ok: false, message: "Strava needs connecting again." };
    }
    throw new Error(String(e));
  }

  let sent = 0;
  try {
    for (const u of waiting) {
      if (u.status === "processing" && u.upload_id) {
        await check(db, u.activity_id, u.upload_id);
        continue;
      }
      if (now - Date.parse(u.created_at) > GIVE_UP_MS || !u.fit_base64) {
        await setUpload(db, u.activity_id, { status: "failed", fit_base64: null, error: "Couldn't post it within a week." });
        continue;
      }
      // Claim it first, so two runs at once don't both send it.
      if (!(await setUpload(db, u.activity_id, { status: "sending" }, u.status))) continue;
      try {
        await send(db, u.activity_id, u.fit_base64);
        sent++;
      } catch (e) {
        await setUpload(db, u.activity_id, { status: "pending" });
        throw e;
      }
    }
  } catch (e) {
    if (e instanceof Reconnect) {
      await db.from("strava_connections").update({ needs_reconnect: true }).neq("athlete_id", "");
      return { ok: false, message: e.message };
    }
    throw e;
  }
  const { data: still } = await db.from("strava_uploads").select("activity_id").eq("status", "processing");
  if (still?.length) checkSoon();
  revalidatePath("/settings");
  return { ok: true, message: sent ? `Posted ${sent} ride${sent === 1 ? "" : "s"} to Strava.` : "Checked rides on their way to Strava." };
}

registerJob("strava", syncStrava);

// A ride that's still processing on Strava is looked at again a minute later rather than in 20.
let followUp: ReturnType<typeof setTimeout> | null = null;
export function checkSoon() {
  if (followUp) clearTimeout(followUp);
  followUp = setTimeout(() => notifyChanged("strava"), 60_000);
}
