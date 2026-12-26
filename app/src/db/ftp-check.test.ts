// The FTP check read from the local database: a rider whose heart rate has dropped at the same power.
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

async function ride(ago: number, bpm: number, copyOf: string | null = null) {
  const id = crypto.randomUUID();
  const minutes = 40;
  const fill = (v: number) => Array.from({ length: (minutes * 60) / 5 }, () => v);
  const { error } = await localClient.from("activities").insert({
    id, source: "fit", external_id: id, name: "Tempo", started_at: `${day(ago)}T12:00:00.000Z`, duration_seconds: minutes * 60,
    average_power: 200, normalized_power: 200, training_stress: 45, intensity_factor: 0.8, stress_method: "power", duplicate_of: copyOf,
  });
  if (error) throw error;
  const workout = { name: "Sweet spot", segments: [{ kind: "steady", duration: minutes * 60, target: 0.9 }] };
  const streams = await localClient.from("activity_streams").insert({ activity_id: id, step_seconds: 5, watts: fill(200), heart_rate: fill(bpm), workout });
  if (streams.error) throw streams.error;
  const feedback = await localClient.from("ride_feedback").insert({ activity_id: id, difficulty: "right", rpe: 5 });
  if (feedback.error) throw feedback.error;
  return id;
}

beforeAll(async () => {
  // Settings tell open screens about a change through the window.
  vi.stubGlobal("window", new EventTarget());
  const db = await openSqlJs({ persist: false });
  await migrate(db);
  setSql(db);
  await localClient.from("athlete_settings").upsert({ ftp_watts: 250, timezone: "UTC", weight_kg: 72, threshold_hr: 170 });
  await localClient.from("ftp_history").insert({ effective_date: day(70), watts: 250, method: "manual" });
  for (const ago of [84, 80, 77, 74, 72]) await ride(ago, 150);
  for (const ago of [26, 22, 19, 15, 12, 8, 5]) await ride(ago, 146);
});

const load = async () => loadTrainingState(localClient as never);

describe("the FTP check on SQLite", () => {
  it("offers a higher FTP when it's due, and the coach reads the same numbers", async () => {
    const state = await load();
    const check = (await loadDueFtpCheck(localClient as never, state))!;
    expect(check.reading.status).toBe("change");
    expect(check.reading.rides).toBe(7);
    expect(check.reading.watts).toBeGreaterThan(255);
    expect(check.reading.signs.heartRate!.change).toBeCloseTo(-4);
    expect(check.reading.signs.workouts).toMatchObject({ sessions: 7, felt: 5 });
    const told = JSON.parse(runTool({ state, planDays: [], recoveryDays: [], body: [], memory: [], ftpCheck: check }, "get_power", {}).content);
    expect(told.ftpCheck.estimateWatts).toBe(check.reading.watts);
  });

  it("keeps quiet for four weeks after Keep, but FTP details still reads", async () => {
    expect((await keepFtp()).ok).toBe(true);
    const state = await load();
    expect(await loadDueFtpCheck(localClient as never, state)).toBeNull();
    const check = (await loadFtpCheck(localClient as never, state))!;
    expect(check.next).toBe(day(-28));
    expect(check.reading.watts).toBeGreaterThan(255);
  });

  it("sets FTP from rides on Use", async () => {
    expect((await acceptFtp(260)).ok).toBe(true);
    const { athlete } = await load();
    expect(athlete.ftp).toBe(260);
    expect(athlete.ftpHistory.find((h) => h.effectiveDate === day(0))?.method).toBe("rides");
    expect(await getSetting(FTP_ANSWERED, null)).toEqual({ date: day(0) });
  });
});
