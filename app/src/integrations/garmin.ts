// Garmin Connect: rides recorded in Lactic upload to the rider's Garmin Connect, named like their
// Strava post (the workout's name, or the coach's title when that experiment is on) instead of
// Garmin's default name for every indoor ride.
//
// Garmin has no public way for apps to add activities, so the Rust core (src-tauri/src/garmin.rs)
// uses the calls Garmin Connect's own app makes. The rider signs in on Garmin's page in a Lactic
// window, and the tokens stay in the computer's keychain. Garmin can change those calls without
// notice, which Settings says.
//
// A ride is queued when it's saved and sent by the "garmin" background job. The computer sends: a
// paired iPhone queues the rides it records, and the queue syncs to the computer. Before each
// upload the job looks for an activity that already starts when the ride did, so a retry after a
// cut-off upload doesn't make a second one.

import type { GarminIdentity } from "@/lib/fit/encode";
import { createClient } from "~/db/supabase-client";
import { rideFit } from "~/data/export";
import { getFitExportSettings } from "~/data/fit-export-settings";
import { invoke, isDesktop, isPhone } from "~/platform/native";
import { phoneStatus } from "~/phone/plugin";
import { revalidatePath } from "~/shims/next-cache";
import { logEvent } from "~/support/log";
import { notifyChanged, registerJob } from "./background";
import { postedRide } from "./strava";
import { nameRide } from "./strava-names";

/** Uploads that keep failing stop being tried after this many goes. */
const MAX_TRIES = 6;
/** A send still marked as going after this long was cut off, and is tried again. */
const STALE_SEND_MS = 10 * 60_000;
/** Rides older than this when they'd go are dropped from the queue instead. */
const GIVE_UP_MS = 7 * 86_400_000;
/** An activity on Garmin Connect that starts this close to the ride is the ride. */
const SAME_START_MS = 60_000;
/** After an upload Garmin is still processing, how long to wait before each look for the activity. */
let PROCESSING_WAITS_MS = [2_000, 3_000, 5_000];
/** For tests. */
export function setProcessingWaits(waits: number[]) {
  PROCESSING_WAITS_MS = waits;
}

type Db = ReturnType<typeof createClient>;

export interface GarminConnection {
  name: string;
  uploadRides: boolean;
  useDevice: boolean;
  needsReconnect: boolean;
  connectedAt: string;
}

export interface GarminUpload {
  activityId: string;
  status: "pending" | "sending" | "processing" | "sent" | "skipped" | "failed";
  garminId: string | null;
  error: string | null;
  updatedAt: string;
  name: string | null;
}

/** Who uploads this device's rides: "here" (a computer), "computer" (a paired phone, whose computer uploads for it), or "nowhere". */
export async function garminUploader(): Promise<"here" | "computer" | "nowhere"> {
  if (!isDesktop) return "nowhere";
  if (!isPhone()) return "here";
  const paired = await phoneStatus()
    .then((s) => !!s.paired)
    .catch(() => false);
  return paired ? "computer" : "nowhere";
}

export async function loadGarmin(db: Db = createClient()): Promise<GarminConnection | null> {
  const { data, error } = await db.from("garmin_connections").select("*").maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return {
    name: (data.full_name as string) || (data.display_name as string) || "",
    uploadRides: data.upload_rides !== false,
    useDevice: data.use_device === true,
    needsReconnect: data.needs_reconnect === true,
    connectedAt: data.connected_at,
  };
}

/** Opens Garmin's sign-in in a window of its own and saves the connection once the rider is signed in. */
export async function connectGarmin(): Promise<GarminConnection> {
  if ((await garminUploader()) !== "here") throw new Error("Garmin Connect connects in Lactic on your computer.");
  const who = await invoke<{ displayName: string; fullName: string }>("garmin_connect");
  const db = createClient();
  const now = new Date().toISOString();
  const { error } = await db
    .from("garmin_connections")
    .upsert({ display_name: who.displayName, full_name: who.fullName, needs_reconnect: false, connected_at: now, updated_at: now }, { onConflict: "user_id" });
  if (error) throw error;
  logEvent("garmin", "info", "Connected to Garmin Connect.");
  notifyChanged("garmin");
  return (await loadGarmin(db))!;
}

export async function disconnectGarmin() {
  if (isDesktop) await invoke("garmin_disconnect").catch((e) => logEvent("garmin", "error", `Couldn't forget the Garmin sign-in: ${String(e)}`));
  const db = createClient();
  const { error } = await db.from("garmin_connections").delete().neq("user_id", "");
  if (error) throw error;
  // Rides still waiting won't go anywhere now.
  await db.from("garmin_uploads").update({ status: "skipped", fit_base64: null, error: "Garmin Connect was disconnected." }).in("status", ["pending", "sending"]);
  logEvent("garmin", "info", "Disconnected from Garmin Connect.");
}

export async function setGarminOptions(options: Partial<Pick<GarminConnection, "uploadRides" | "useDevice">>) {
  const fields: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (options.uploadRides !== undefined) fields.upload_rides = options.uploadRides;
  if (options.useDevice !== undefined) fields.use_device = options.useDevice;
  const { error } = await createClient().from("garmin_connections").update(fields).neq("user_id", "");
  if (error) throw error;
}

/** The Garmin model and unit ID to upload as, when the rider chose to: the ones set under FIT export. */
async function identityFor(connection: GarminConnection): Promise<GarminIdentity | undefined> {
  if (!connection.useDevice) return undefined;
  const device = await getFitExportSettings();
  return { product: device.product, unitId: device.unitId ? Number(device.unitId) : undefined };
}

/** Queues a ride recorded here for Garmin Connect, when it's connected and uploading is on. `encode` writes the FIT file, as a Garmin device when given one. */
export async function queueGarminRide(activityId: string, encode: (garmin?: GarminIdentity) => Uint8Array) {
  const db = createClient();
  const connection = await loadGarmin(db);
  if (!connection?.uploadRides) return;
  const fit = encode(await identityFor(connection));
  await enqueue(db, activityId, fit);
}

async function enqueue(db: Db, activityId: string, fit: Uint8Array) {
  const now = new Date().toISOString();
  const { error } = await db
    .from("garmin_uploads")
    .upsert({ activity_id: activityId, fit_base64: toBase64(fit), status: "pending", tries: 0, error: null, garmin_id: null, created_at: now, updated_at: now }, { onConflict: "activity_id" });
  if (error) throw error;
  notifyChanged("garmin");
  if (isPhone()) void import("~/phone/link").then((l) => l.syncWithComputer()).catch(() => {});
}

/** A ride's place on the way to Garmin Connect, for its ride page: null when it was never sent. */
export async function garminUploadFor(activityId: string): Promise<GarminUpload | null> {
  const { data, error } = await createClient().from("garmin_uploads").select("activity_id, status, garmin_id, error, updated_at").eq("activity_id", activityId).maybeSingle();
  if (error) throw error;
  return data ? toUpload(data, null) : null;
}

/** Sends an earlier ride recorded here to Garmin Connect (one saved before connecting, or one that failed). */
export async function uploadRideToGarmin(activityId: string) {
  const db = createClient();
  const connection = await loadGarmin(db);
  if (!connection) throw new Error("Connect Garmin Connect in Settings → Connections first.");
  if (connection.needsReconnect) throw new Error("Garmin Connect signed Lactic out. Connect again in Settings.");
  // The same file Export FIT saves for this ride.
  const fit = await rideFit(activityId, await identityFor(connection));
  if (!fit) throw new Error("This ride has no recording to send.");
  await enqueue(db, activityId, fit.bytes);
}

/** The latest uploads, newest first, for Settings. */
export async function recentGarminUploads(limit = 5): Promise<GarminUpload[]> {
  const db = createClient();
  const { data, error } = await db.from("garmin_uploads").select("activity_id, status, garmin_id, error, updated_at").order("updated_at", { ascending: false }).limit(limit);
  if (error) throw error;
  const ids = (data ?? []).map((u) => u.activity_id as string);
  const names = new Map<string, string | null>();
  if (ids.length) {
    const { data: rides } = await db.from("activities").select("id, name").in("id", ids);
    for (const r of rides ?? []) names.set(r.id as string, (r.name as string | null) ?? null);
  }
  return (data ?? []).map((u) => toUpload(u, names.get(u.activity_id) ?? null));
}

function toUpload(u: Record<string, unknown>, name: string | null): GarminUpload {
  return {
    activityId: u.activity_id as string,
    status: u.status as GarminUpload["status"],
    garminId: (u.garmin_id as string | null) ?? null,
    error: (u.error as string | null) ?? null,
    updatedAt: u.updated_at as string,
    name,
  };
}

export const garminActivityUrl = (id: string) => `https://connect.garmin.com/modern/activity/${id}`;

function toBase64(bytes: Uint8Array) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

async function setUpload(db: Db, activityId: string, fields: Record<string, unknown>, onlyIf?: string) {
  let query = db.from("garmin_uploads").update({ ...fields, updated_at: new Date().toISOString() }).eq("activity_id", activityId);
  if (onlyIf) query = query.eq("status", onlyIf);
  const { data, error } = await query.select("activity_id");
  if (error) throw error;
  return data.length > 0;
}

/** The Rust core's errors, sorted: signed out, uploads not allowed on the account, a file Garmin won't take, or anything else (tried again). */
class Reconnect extends Error {}
function sortError(e: unknown): Error {
  if (e instanceof Reconnect) return e;
  const message = e instanceof Error ? e.message : String(e);
  if (message.startsWith("reconnect:")) return new Reconnect(message.slice(10).trim());
  return new Error(message);
}

const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** The activity on Garmin Connect that starts when the ride did, if there is one. */
export async function findOnGarmin(startedAt: string): Promise<string | null> {
  const start = Date.parse(startedAt);
  const listed = await invoke<{ id: number; startGmt: string | null }[]>("garmin_activities", { from: day(start - 86_400_000), to: day(start + 86_400_000) });
  const match = listed.find((a) => a.startGmt && Math.abs(Date.parse(`${a.startGmt.replace(" ", "T")}Z`) - start) <= SAME_START_MS);
  return match ? String(match.id) : null;
}

/** The ride is on Garmin Connect as `garminId`: give it the ride's name. */
async function finish(db: Db, activityId: string, garminId: string, name: string) {
  await invoke("garmin_rename", { activityId: garminId, name });
  logEvent("garmin", "info", `On Garmin Connect as activity ${garminId}, named "${name}".`);
  return setUpload(db, activityId, { status: "sent", garmin_id: garminId, fit_base64: null, error: null });
}

/** Sends one queued ride. */
async function send(db: Db, activityId: string, fitBase64: string) {
  const ride = await postedRide(db, activityId);
  if (!ride) return setUpload(db, activityId, { status: "skipped", fit_base64: null, error: "The ride was deleted." });
  const name = await nameRide(activityId, ride);
  // Already there (an upload cut off after Garmin had it): name that one instead of sending it again.
  const existing = await findOnGarmin(ride.startedAt);
  if (existing) return finish(db, activityId, existing, name);
  logEvent("garmin", "info", `Uploading "${name}".`);
  const reply = await invoke<{ activityId: string | null; duplicate: boolean }>("garmin_upload", { fitBase64 });
  if (reply.duplicate && !reply.activityId) return setUpload(db, activityId, { status: "skipped", fit_base64: null, error: "Already on Garmin Connect." });
  if (reply.activityId) return finish(db, activityId, reply.activityId, name);
  // Garmin usually makes the activity within seconds of taking the file: look for it a few times
  // before leaving it to a later pass.
  await setUpload(db, activityId, { status: "processing", error: null });
  for (const wait of PROCESSING_WAITS_MS) {
    await new Promise((r) => setTimeout(r, wait));
    const found = await findOnGarmin(ride.startedAt);
    if (found) return finish(db, activityId, found, name);
  }
  logEvent("garmin", "info", "Garmin is still making the activity; Lactic looks again shortly.");
}

/** An uploaded ride that wasn't named yet: find it and name it. */
async function check(db: Db, activityId: string, tries: number) {
  const ride = await postedRide(db, activityId);
  if (!ride) return setUpload(db, activityId, { status: "skipped", fit_base64: null, error: "The ride was deleted." });
  const found = await findOnGarmin(ride.startedAt);
  if (found) return finish(db, activityId, found, await nameRide(activityId, ride));
  // Garmin took the file but never made an activity.
  if (tries + 1 >= MAX_TRIES) return setUpload(db, activityId, { status: "failed", fit_base64: null, error: "Garmin Connect took the file but didn't make an activity from it." });
  return setUpload(db, activityId, { tries: tries + 1 });
}

/** A send that didn't work: tried again a few times, unless Garmin refused the file or the account. */
async function failed(db: Db, activityId: string, tries: number, message: string) {
  const refused = message.startsWith("rejected:") || message.startsWith("consent:");
  const text = message.replace(/^(rejected|consent):\s*/, "").slice(0, 300);
  const final = refused || tries + 1 >= MAX_TRIES;
  return setUpload(db, activityId, { status: final ? "failed" : "pending", tries: tries + 1, error: text, ...(final ? { fit_base64: null } : {}) });
}

/** The background job: send what's waiting and name what Garmin has made since. */
export async function syncGarmin(): Promise<{ ok: boolean; message: string } | void> {
  if ((await garminUploader()) !== "here") return;
  const db = createClient();
  const connection = await loadGarmin(db);
  if (!connection || connection.needsReconnect) return;
  const { data, error } = await db.from("garmin_uploads").select("activity_id, fit_base64, status, tries, created_at, updated_at").in("status", ["pending", "sending", "processing"]);
  if (error) throw error;
  const now = Date.now();
  const waiting = (data ?? []).filter((u) => !(u.status === "sending" && now - Date.parse(u.updated_at) < STALE_SEND_MS));
  if (!waiting.length) return;

  let sent = 0;
  let trouble: string | null = null;
  try {
    for (const u of waiting) {
      const tries = (u.tries as number | null) ?? 0;
      if (u.status === "processing") {
        try {
          await check(db, u.activity_id, tries);
        } catch (e) {
          const err = sortError(e);
          if (err instanceof Reconnect) throw err;
          // Looked at again on the next pass, a few times.
          trouble = err.message;
          await setUpload(db, u.activity_id, tries + 1 >= MAX_TRIES ? { status: "failed", fit_base64: null, error: err.message.slice(0, 300) } : { tries: tries + 1 });
        }
        continue;
      }
      if (now - Date.parse(u.created_at) > GIVE_UP_MS || !u.fit_base64) {
        await setUpload(db, u.activity_id, { status: "failed", fit_base64: null, error: "Couldn't upload it within a week." });
        continue;
      }
      // Claim it first, so two runs at once don't both send it.
      if (!(await setUpload(db, u.activity_id, { status: "sending" }, u.status))) continue;
      try {
        await send(db, u.activity_id, u.fit_base64);
        sent++;
      } catch (e) {
        const err = sortError(e);
        if (err instanceof Reconnect) {
          await setUpload(db, u.activity_id, { status: "pending" });
          throw err;
        }
        await failed(db, u.activity_id, tries, err.message);
        trouble = err.message.replace(/^(rejected|consent):\s*/, "");
      }
    }
  } catch (e) {
    const err = sortError(e);
    if (err instanceof Reconnect) {
      await db.from("garmin_connections").update({ needs_reconnect: true }).neq("user_id", "");
      logEvent("garmin", "warn", err.message);
      return { ok: false, message: "Garmin Connect needs connecting again." };
    }
    throw err;
  }
  const { data: still } = await db.from("garmin_uploads").select("activity_id").eq("status", "processing");
  if (still?.length) checkSoon();
  revalidatePath("/settings");
  if (trouble) {
    logEvent("garmin", "warn", trouble);
    return { ok: false, message: trouble };
  }
  return { ok: true, message: sent ? `Uploaded ${sent} ride${sent === 1 ? "" : "s"} to Garmin Connect.` : "Checked rides on their way to Garmin Connect." };
}

registerJob("garmin", syncGarmin);

// A ride Garmin is still making is looked at again 20 seconds later rather than in 20 minutes.
let followUp: ReturnType<typeof setTimeout> | null = null;
function checkSoon() {
  if (followUp) clearTimeout(followUp);
  followUp = setTimeout(() => notifyChanged("garmin"), 20_000);
}
