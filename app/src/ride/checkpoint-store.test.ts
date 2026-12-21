import { beforeEach, describe, expect, it, vi } from "vitest";
import { openSqlJs } from "~/db/sqljs";
import { setSql, sql } from "~/db/sql";
import { migrate } from "~/db/migrate";
import type { RideCheckpoint } from "@/lib/ride/checkpoint";
import { clearCheckpoint, unsavedRides, writeCheckpoint } from "./checkpoint-store";

beforeEach(async () => {
  const db = await openSqlJs({ persist: false });
  await migrate(db);
  setSql(db);
});

const ride = (startedAt: string, seconds: number): RideCheckpoint => ({
  startedAt,
  name: "Threshold 4×8",
  watts: Array(seconds).fill(210),
  heartRate: Array(seconds).fill(150),
  cadence: Array(seconds).fill(90),
  target: Array(seconds).fill(220),
  interval: Array(seconds).fill(0),
  savedAt: new Date().toISOString(),
});

describe("ride checkpoints", () => {
  it("keeps the latest copy of each ride, newest ride first", async () => {
    void writeCheckpoint(ride("2026-12-10T18:00:00.000Z", 60));
    void writeCheckpoint(ride("2026-12-11T18:00:00.000Z", 60));
    void writeCheckpoint(ride("2026-12-11T18:00:00.000Z", 75));
    const rides = await unsavedRides();
    expect(rides.map((r) => [r.startedAt, r.watts.length])).toEqual([
      ["2026-12-11T18:00:00.000Z", 75],
      ["2026-12-10T18:00:00.000Z", 60],
    ]);
  });

  it("forgets a ride once it's saved or discarded", async () => {
    await writeCheckpoint(ride("2026-12-11T18:00:00.000Z", 90));
    await clearCheckpoint("2026-12-11T18:00:00.000Z");
    expect(await unsavedRides()).toEqual([]);
  });

  it("drops copies too short to save", async () => {
    await writeCheckpoint(ride("2026-12-11T18:00:00.000Z", 30));
    expect(await unsavedRides()).toEqual([]);
    expect(await sql().select("SELECT * FROM ride_checkpoints")).toEqual([]);
  });
});

describe("keeping a ride for an update's restart", () => {
  // Settings say when they change.
  vi.stubGlobal("window", { dispatchEvent: () => true });
  vi.stubGlobal("CustomEvent", class {});
  it("keeps where the ride is beside its copy, and picks it up once", async () => {
    const { checkpointFor } = await import("./checkpoint-store");
    const { keepRideForRestart, setRideKeeper, takeResume } = await import("./resume-store");
    const started = "2026-12-21T18:00:00.000Z";
    const stop = setRideKeeper(async () => {
      await writeCheckpoint(ride(started, 120), { offset: 30 } as never);
      return started;
    });
    expect(await keepRideForRestart()).toBe(true);
    stop();
    expect(await keepRideForRestart()).toBe(false);
    const marker = await takeResume();
    expect(marker?.startedAt).toBe(started);
    expect(await takeResume()).toBeNull();
    const kept = await checkpointFor(started);
    expect(kept?.checkpoint.watts.length).toBe(120);
    // Not a whole resume: the ride is offered as unfinished instead.
    expect(kept?.resume).toBeNull();
  });
});
