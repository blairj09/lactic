// The web app's own loaders, run unchanged on the local database.
import { beforeAll, describe, expect, it } from "vitest";
import { openSqlJs } from "./sqljs";
import { setSql } from "./sql";
import { migrate } from "./migrate";
import { localClient } from "./supabase-client";
import { loadTrainingState } from "@shared/training";
import { localDate } from "@shared/engine/activity";

beforeAll(async () => {
  const db = await openSqlJs({ persist: false });
  await migrate(db);
  setSql(db);
  await localClient.from("athlete_settings").upsert({ ftp_watts: 250, timezone: "America/Los_Angeles", weight_kg: 72 });
  const start = Date.now() - 3 * 86_400_000;
  await localClient.from("activities").insert({
    source: "fit",
    external_id: "x",
    name: "Endurance",
    started_at: new Date(start).toISOString(),
    duration_seconds: 3600,
    average_power: 180,
    normalized_power: 190,
    training_stress: 58,
    intensity_factor: 0.76,
    stress_method: "power",
    power_curve: { "5": 600, "60": 350, "300": 280, "1200": 250 },
  });
});

describe("web loaders on SQLite", () => {
  it("builds the training state and plan", async () => {
    const state = await loadTrainingState(localClient as never);
    expect(state.athlete.ftp).toBe(250);
    expect(state.rides).toHaveLength(1);
    expect(state.fitness).toBeGreaterThan(0);
    expect(state.plan.weeks.length).toBeGreaterThan(0);
  });

  it("leaves a free ride out of the day's planned workout until the rider counts it for one", async () => {
    const day = localDate(new Date(Date.now() - 2 * 86_400_000), "America/Los_Angeles");
    const session = { zone: "sweetSpot", level: 4, duration: 3600, stress: 71, workout: { name: "Sweet spot", segments: [{ kind: "steady", duration: 3600, target: 0.9 }] } };
    await localClient.from("plan_days").insert({ day, planned: session, chosen: { option: "asPlanned", session } });
    const add = async (id: string, workout: unknown) => {
      const { data } = await localClient
        .from("activities")
        .insert({ source: "app", external_id: id, name: "Free ride", started_at: `${day}T20:00:00Z`, duration_seconds: 6720, training_stress: 125, intensity_factor: 0.82, stress_method: "power" })
        .select("id")
        .single();
      const rideId = (data as { id: string }).id;
      await localClient.from("activity_streams").insert({ activity_id: rideId, step_seconds: 5, watts: [200, 200], workout });
      return rideId;
    };
    const freeId = await add("free", null);
    const workoutId = await add("workout", session.workout);

    let state = await loadTrainingState(localClient as never);
    expect(state.rides.find((r) => r.id === freeId)?.freeRide).toBe(true);
    expect(state.rides.find((r) => r.id === workoutId)?.freeRide).toBeUndefined();

    await localClient.from("activities").delete().eq("id", workoutId);
    state = await loadTrainingState(localClient as never);
    expect(state.levelOutcomes).toEqual([]);

    await localClient.from("plan_days").update({ activity_id: freeId }).eq("day", day);
    state = await loadTrainingState(localClient as never);
    expect(state.rides.find((r) => r.id === freeId)?.freeRide).toBeUndefined();
    expect(state.levelOutcomes).toHaveLength(1);
  });
});
