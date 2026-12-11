// Where the ride under way is kept between its 15-second copies: ride_checkpoints, a table that
// stays on this device (it never syncs). Writes queue behind each other, so a slow write never
// lands after a newer one, and a failed write is only logged: the ride itself carries on.

import { sql } from "~/db/sql";
import { readCheckpoint, type RideCheckpoint } from "@/lib/ride/checkpoint";

let queue: Promise<unknown> = Promise.resolve();
const enqueue = (job: () => Promise<unknown>) => {
  queue = queue.then(job).catch((e: unknown) => console.error("Ride checkpoint:", e));
  return queue as Promise<void>;
};

/** Writes (or replaces) the copy of the ride that started at `checkpoint.startedAt`. */
export function writeCheckpoint(checkpoint: RideCheckpoint): Promise<void> {
  const json = JSON.stringify(checkpoint);
  return enqueue(() =>
    sql().execute(
      `INSERT INTO ride_checkpoints (id, started_at, ride, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (started_at) DO UPDATE SET ride = excluded.ride, updated_at = excluded.updated_at`,
      [crypto.randomUUID(), checkpoint.startedAt, json, checkpoint.savedAt],
    ),
  );
}

/** Forgets a ride's copy, once it's saved or discarded. */
export function clearCheckpoint(startedAt: string): Promise<void> {
  return enqueue(() => sql().execute(`DELETE FROM ride_checkpoints WHERE started_at = ?`, [startedAt]));
}

/** Rides left unsaved, newest first. Copies too short or too damaged to keep are dropped. */
export async function unsavedRides(): Promise<RideCheckpoint[]> {
  await queue;
  const rows = await sql().select(`SELECT started_at, ride FROM ride_checkpoints ORDER BY started_at DESC`);
  const out: RideCheckpoint[] = [];
  for (const row of rows) {
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(String(row.ride));
    } catch {}
    const checkpoint = readCheckpoint(parsed);
    if (checkpoint) out.push(checkpoint);
    else await clearCheckpoint(String(row.started_at));
  }
  return out;
}
