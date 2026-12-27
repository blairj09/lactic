// The FTP check read from the local database: a rider with one hard 20 minutes, riding stronger since.
import { beforeAll, describe, expect, it, vi } from "vitest";
import { openSqlJs } from "./sqljs";
import { setSql } from "./sql";
import { migrate } from "./migrate";
import { localClient } from "./supabase-client";
import { getSetting } from "~/settings/store";
import { acceptFtp, keepFtp } from "@/app/ftp-check-actions";
import { runTool } from "@shared/coach/tools";
import { addDays } from "@shared/engine/pmc";
import { loadDueFtpCheck, loadFtpCheck } from "@shared/ftp-rides-data";
import { FTP_ANSWERED } from "@shared/ftp-source";
import { loadTrainingState } from "@shared/training";

const day = (ago: number) => addDays(new Date().toISOString().slice(0, 10), -ago);

async function ride(ago: number, watts: number, bpm: number) {
  const id = crypto.randomUUID();
  const steps = (40 * 60) / 5;
  const { error } = await localClient.from("activities").insert({
    id, source: "fit", external_id: id, name: "Ride", started_at: `${day(ago)}T12:00:00.000Z`, duration_seconds: 2400,
    average_power: watts, normalized_power: watts, training_stress: 45, intensity_factor: 0.8, stress_method: "power",
  });
  if (error) throw error;
  // A minute near top heart rate at the end, as real rides have.
  const heart_rate = Array.from({ length: steps }, (_, i) => (i < steps - 12 ? bpm : 185));
  const streams = await localClient.from("activity_streams").insert({ activity_id: id, step_seconds: 5, watts: Array(steps).fill(watts), heart_rate });
  if (streams.error) throw streams.error;
}

beforeAll(async () => {
  // Settings tell open screens about a change through the window.
  vi.stubGlobal("window", new EventTarget());
  const db = await openSqlJs({ persist: false });
  await migrate(db);
  setSql(db);
  await localClient.from("athlete_settings").upsert({ ftp_watts: 230, timezone: "UTC", weight_kg: 72 });
  await localClient.from("ftp_history").insert({ effective_date: day(70), watts: 230, method: "manual" });
  for (let i = 0; i < 32; i++) await ride(2 + i * 5, 210, 158);
  await ride(100, 280, 180);
});

const load = async () => loadTrainingState(localClient as never);

describe("the FTP check on SQLite", () => {
  it("offers a higher FTP when it's due, and the coach reads the same numbers", async () => {
    const state = await load();
    const check = (await loadDueFtpCheck(localClient as never, state))!;
    expect(check.reading.status).toBe("change");
    expect(check.reading.basis).toBe("efforts");
    expect(check.reading.rides).toBe(8);
    expect(check.reading.watts).toBeGreaterThan(242);
    const told = JSON.parse(runTool({ state, planDays: [], recoveryDays: [], body: [], memory: [], ftpCheck: check }, "get_power", {}).content);
    expect(told.ftpCheck.estimateWatts).toBe(check.reading.watts);
  });

  it("keeps quiet for four weeks after Keep, but FTP details still reads", async () => {
    expect((await keepFtp()).ok).toBe(true);
    const state = await load();
    expect(await loadDueFtpCheck(localClient as never, state)).toBeNull();
    const check = (await loadFtpCheck(localClient as never, state))!;
    expect(check.next).toBe(day(-28));
    expect(check.reading.watts).toBeGreaterThan(242);
  });

  it("sets FTP from rides on Use", async () => {
    expect((await acceptFtp(260)).ok).toBe(true);
    const { athlete } = await load();
    expect(athlete.ftp).toBe(260);
    expect(athlete.ftpHistory.find((h) => h.effectiveDate === day(0))?.method).toBe("rides");
    expect(await getSetting(FTP_ANSWERED, null)).toEqual({ date: day(0) });
  });
});
