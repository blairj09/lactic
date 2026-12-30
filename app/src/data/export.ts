// Getting your data out: one ride as a FIT file (for Garmin Connect, Strava, TrainingPeaks and the
// rest), or everything as a zip of FIT files, a rides CSV and every table as JSON. Nothing here is
// sent anywhere; files go where the rider saves them.

import { strToU8, zipSync } from "fflate";
import { encodeRideFit, type GarminIdentity } from "@/lib/fit/encode";
import { storedRideSamples, type RideSeconds } from "@/lib/fit/stored";
import { lapStarts, type RideInterval } from "@/lib/engine/ride-detail";
import { TABLES } from "~/db/schema";
import { sql, type Row } from "~/db/sql";
import { decode } from "~/db/supa";
import { invoke, isDesktop } from "~/platform/native";
import { getFitExportSettings } from "./fit-export-settings";

interface RideRow {
  id: string;
  name: string | null;
  started_at: string;
  duration_seconds: number;
  source: string;
  sport?: string;
  power_curve?: string | null;
}

interface StreamRow {
  step_seconds: number;
  watts: string | null;
  heart_rate: string | null;
  cadence: string | null;
  route: string | null;
  intervals?: string | null;
  virtual_altitude?: string | null;
  virtual_speed?: string | null;
  virtual_route?: string | null;
  watts_max?: string | null;
  heart_rate_max?: string | null;
  seconds?: string | null;
}

const parse = <T>(text: string | null | undefined): T | null => {
  if (text == null) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
};

/** A file name that works on every OS. */
export function safeName(name: string) {
  return (
    name
      .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 80) || "Ride"
  );
}

function rideFileName(ride: RideRow) {
  return `${ride.started_at.slice(0, 10)} ${safeName(ride.name ?? "Ride")}.fit`;
}

function fitFor(ride: RideRow, stream: StreamRow | undefined, weightKg: number | null, garmin?: GarminIdentity): Uint8Array | null {
  if (!stream) return null;
  const samples = storedRideSamples(
    {
      source: ride.source,
      step: stream.step_seconds || 1,
      watts: parse<number[]>(stream.watts),
      heartRate: parse<number[]>(stream.heart_rate),
      cadence: parse<number[]>(stream.cadence),
      peaks: { watts: parse<number[]>(stream.watts_max), heartRate: parse<number[]>(stream.heart_rate_max) },
      seconds: parse<RideSeconds>(stream.seconds),
      bestSecond: parse<Record<number, number>>(ride.power_curve)?.[1] ?? null,
      route: parse<[number, number, number?][]>(stream.route),
      virtualSpeed: parse<number[]>(stream.virtual_speed),
      virtualAltitude: parse<number[]>(stream.virtual_altitude),
      virtualRoute: parse<[number, number, number?][]>(stream.virtual_route),
    },
    weightKg,
  );
  if (!samples) return null;
  return encodeRideFit({
    startedAt: new Date(ride.started_at),
    ...samples,
    laps: lapStarts(parse<RideInterval[]>(stream.intervals)),
  }, garmin);
}

/** The rider's weight for virtual speed, or null when it isn't set. */
async function riderWeight(): Promise<number | null> {
  const [row] = (await sql().select("select weight_kg from athlete_settings limit 1")) as unknown as { weight_kg: number | null }[];
  return row?.weight_kg === null || row?.weight_kg === undefined ? null : Number(row.weight_kg);
}

/** One ride as a FIT file, or null when it has no samples to write. */
export async function rideFit(activityId: string, garmin?: GarminIdentity): Promise<{ name: string; bytes: Uint8Array } | null> {
  const [ride] = (await sql().select("select id, name, started_at, duration_seconds, source, power_curve from activities where id = ?", [activityId])) as unknown as RideRow[];
  if (!ride) return null;
  const [stream] = (await sql().select("select step_seconds, watts, heart_rate, cadence, route, intervals, virtual_speed, virtual_route, virtual_altitude, watts_max, heart_rate_max, seconds from activity_streams where activity_id = ?", [activityId])) as unknown as StreamRow[];
  const bytes = fitFor(ride, stream, await riderWeight(), garmin);
  return bytes && { name: rideFileName(ride), bytes };
}

/** A manual ride export uses the rider's saved device preference. */
export async function rideFitWithDefaults(activityId: string) {
  const settings = await getFitExportSettings();
  return rideFit(activityId, settings.enabled ? { product: settings.product, unitId: settings.unitId ? Number(settings.unitId) : undefined } : undefined);
}

/** Rows as JSON values: JSON columns parsed, booleans as booleans. Keys never leave. */
function tableJson(table: string, rows: Row[]) {
  const columns = TABLES[table].columns;
  return rows.map((row) => {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(row)) {
      if (table === "intervals_connections" && key === "api_key") out[key] = String(value ?? "").startsWith("keychain:") ? value : "(removed)";
      else out[key] = decode(columns[key], value);
    }
    return out;
  });
}

const csvCell = (v: unknown) => {
  const s = v == null ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

const RIDE_COLUMNS = ["started_at", "name", "sport", "source", "duration_seconds", "distance_meters", "virtual_distance", "average_power", "normalized_power", "intensity_factor", "training_stress", "average_hr", "ftp_used", "duplicate_of", "id"];

/** Tables left out of the export: a hash of the Apple Health shortcut's token, and the ride under way. */
const SKIP = new Set(["ingest_tokens", "ride_checkpoints"]);

const README = `Your Lactic data

rides/        Each ride with recorded samples as a FIT file. Garmin Connect, Strava,
              TrainingPeaks, intervals.icu and most training apps import these.
rides.csv     One line per ride: date, name, source, duration, power, stress and heart rate.
tables/       Every table in Lactic's database as JSON: plan, workouts, recovery, weight,
              coach chats and settings. API keys aren't included; they stay in your keychain.

For a copy Lactic itself can open, use Settings > Your data > Back up.
`;

/** Everything as a zip. */
export async function exportEverything(): Promise<Uint8Array> {
  const files: Record<string, Uint8Array> = { "README.txt": strToU8(README) };
  const tables: Record<string, Row[]> = {};
  for (const table of Object.keys(TABLES)) {
    if (SKIP.has(table)) continue;
    tables[table] = await sql().select(`select * from "${table}"`);
    files[`tables/${table}.json`] = strToU8(JSON.stringify(tableJson(table, tables[table]), null, 1));
  }

  const rides = tables.activities as unknown as (RideRow & Row)[];
  const streams = new Map((tables.activity_streams as unknown as (StreamRow & { activity_id: string })[]).map((s) => [s.activity_id, s]));
  const taken = new Set<string>();
  const weightKg = await riderWeight();
  for (const ride of rides) {
    // The FIT writer is for rides; runs are in the CSV and tables.
    if ((ride.sport ?? "ride") !== "ride") continue;
    const bytes = fitFor(ride, streams.get(ride.id), weightKg);
    if (!bytes) continue;
    let name = rideFileName(ride);
    for (let n = 2; taken.has(name); n++) name = rideFileName(ride).replace(/\.fit$/, ` (${n}).fit`);
    taken.add(name);
    files[`rides/${name}`] = bytes;
  }
  const sorted = [...rides].sort((a, b) => a.started_at.localeCompare(b.started_at));
  files["rides.csv"] = strToU8([RIDE_COLUMNS.join(","), ...sorted.map((r) => RIDE_COLUMNS.map((c) => csvCell(r[c])).join(","))].join("\n") + "\n");

  // FIT and JSON barely shrink further, but zipping keeps the download one file.
  return zipSync(files, { level: 6 });
}

export function base64(bytes: Uint8Array) {
  let out = "";
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
}

/** Asks where to save, then writes the file. Returns the path, or null if the rider cancelled. */
export async function saveBytes(defaultName: string, bytes: Uint8Array, filter: { name: string; extensions: string[] }): Promise<string | null> {
  if (!isDesktop) {
    // Browser development: a normal download.
    const url = URL.createObjectURL(new Blob([bytes as BlobPart]));
    const a = Object.assign(document.createElement("a"), { href: url, download: defaultName });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return defaultName;
  }
  const { save } = await import("@tauri-apps/plugin-dialog");
  const to = await save({ defaultPath: defaultName, filters: [filter] });
  if (!to) return null;
  await invoke("file_write_base64", { path: to, data: base64(bytes) });
  return to;
}
