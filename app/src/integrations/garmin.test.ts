// Rides recorded here on their way to Garmin Connect: queued when saved, uploaded, then named after
// the workout. A retry finds a ride already there instead of uploading it twice.
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

type Listed = { id: number; startGmt: string | null };
const calls: { command: string; args: Record<string, unknown> }[] = [];
/** What Garmin Connect lists, and answers to the next uploads (an Error is thrown). */
let listed: Listed[] = [];
let uploads: ({ activityId: string | null; duplicate: boolean } | Error)[] = [];
let renameFails: Error | null = null;
/** What Garmin Connect lists once a file has been uploaded, when that differs from `listed`. */
let listedAfterUpload: Listed[] | null = null;
let uploaded = false;
let device: "computer" | "paired" = "computer";

vi.mock("~/platform/native", () => ({
  isDesktop: true,
  isPhone: () => device !== "computer",
  invoke: async (command: string, args: Record<string, unknown> = {}) => {
    calls.push({ command, args });
    if (command === "garmin_connect") return { displayName: "jb123", fullName: "J B" };
    if (command === "garmin_activities") return uploaded && listedAfterUpload ? listedAfterUpload : listed;
    if (command === "garmin_upload") {
      uploaded = true;
      const next = uploads.shift() ?? new Error("Garmin Connect couldn't take the ride right now (503).");
      if (next instanceof Error) throw next.message;
      return next;
    }
    if (command === "garmin_rename" && renameFails) throw renameFails.message;
  },
}));
vi.mock("~/phone/plugin", () => ({ phoneStatus: async () => ({ paired: device === "paired" ? { computer: "Mac" } : null }) }));
vi.mock("~/phone/link", () => ({ syncWithComputer: async () => {} }));
vi.mock("./background", () => ({ registerJob: () => {}, notifyChanged: () => {} }));
vi.mock("~/data/fit-export-settings", () => ({ getFitExportSettings: async () => ({ enabled: false, product: 3843, unitId: "1234" }) }));

import { openSqlJs } from "~/db/sqljs";
import { setSql } from "~/db/sql";
import { migrate } from "~/db/migrate";
import { localClient } from "~/db/supabase-client";
import { decodeFit } from "@/lib/fit/decode";
import { connectGarmin, garminUploadFor, loadGarmin, queueGarminRide, recentGarminUploads, setGarminOptions, setProcessingWaits, syncGarmin, uploadRideToGarmin } from "./garmin";

const RIDE = "00000000-0000-4000-8000-0000000000b1";
const START = "2026-11-09T13:00:00.000Z";
const commands = () => calls.map((c) => c.command);

beforeAll(async () => {
  setProcessingWaits([0, 0]);
  const db = await openSqlJs({ persist: false });
  await migrate(db);
  setSql(db);
});

beforeEach(async () => {
  calls.length = 0;
  listed = [];
  uploads = [];
  renameFails = null;
  listedAfterUpload = null;
  uploaded = false;
  device = "computer";
  await localClient.from("garmin_uploads").delete().neq("status", "");
  await localClient.from("activities").delete().neq("source", "");
  await localClient.from("garmin_connections").delete().neq("display_name", "~");
  await localClient
    .from("activities")
    .insert({ id: RIDE, source: "app", external_id: START, name: "Sweet Spot 3×12", started_at: START, duration_seconds: 4500, normalized_power: 241 });
  await localClient.from("garmin_connections").insert({ display_name: "jb123", full_name: "J B" });
});

describe("uploading rides to Garmin Connect", () => {
  it("uploads the ride and names it after the workout", async () => {
    await queueGarminRide(RIDE, () => new Uint8Array([1, 2, 3]));
    uploads.push({ activityId: "777", duplicate: false });
    expect(await syncGarmin()).toMatchObject({ ok: true });
    expect(commands()).toEqual(["garmin_activities", "garmin_upload", "garmin_rename"]);
    expect(calls[0].args).toEqual({ from: "2026-11-08", to: "2026-11-10" });
    expect(calls[1].args).toEqual({ fitBase64: "AQID" });
    expect(calls[2].args).toEqual({ activityId: "777", name: "Sweet Spot 3×12" });
    expect((await recentGarminUploads())[0]).toMatchObject({ status: "sent", garminId: "777", name: "Sweet Spot 3×12" });
  });

  it("names the activity once Garmin has made it, a few seconds after the upload", async () => {
    await queueGarminRide(RIDE, () => new Uint8Array([1]));
    uploads.push({ activityId: null, duplicate: false });
    await syncGarmin();
    // Looked for before the upload, then after each short wait.
    expect(commands()).toEqual(["garmin_activities", "garmin_upload", "garmin_activities", "garmin_activities"]);
    expect(await garminUploadFor(RIDE)).toMatchObject({ status: "processing" });

    calls.length = 0;
    listed = [{ id: 888, startGmt: "2026-11-09 13:00:01" }];
    await syncGarmin();
    expect(commands()).toEqual(["garmin_activities", "garmin_rename"]);
    expect(await garminUploadFor(RIDE)).toMatchObject({ status: "sent", garminId: "888" });
  });

  it("names the activity as soon as Garmin lists it after a processing upload", async () => {
    await queueGarminRide(RIDE, () => new Uint8Array([1]));
    uploads.push({ activityId: null, duplicate: false });
    listedAfterUpload = [{ id: 444, startGmt: "2026-11-09 13:00:00" }];
    await syncGarmin();
    expect(commands()).toEqual(["garmin_activities", "garmin_upload", "garmin_activities", "garmin_rename"]);
    expect(await garminUploadFor(RIDE)).toMatchObject({ status: "sent", garminId: "444" });
  });

  it("names a ride already on Garmin Connect instead of uploading it again", async () => {
    await queueGarminRide(RIDE, () => new Uint8Array([1]));
    listed = [
      { id: 5, startGmt: "2026-11-09 09:00:00" },
      { id: 6, startGmt: "2026-11-09 12:59:30" },
    ];
    await syncGarmin();
    expect(commands()).not.toContain("garmin_upload");
    expect(await garminUploadFor(RIDE)).toMatchObject({ status: "sent", garminId: "6" });
  });

  it("retries after an upload that failed partway, without a second copy", async () => {
    await queueGarminRide(RIDE, () => new Uint8Array([1]));
    uploads.push({ activityId: "901", duplicate: false });
    renameFails = new Error("Garmin Connect didn't rename the ride (500).");
    expect(await syncGarmin()).toMatchObject({ ok: false });
    expect(await garminUploadFor(RIDE)).toMatchObject({ status: "pending" });

    // Garmin kept the first upload; the retry finds it and only names it.
    calls.length = 0;
    renameFails = null;
    listed = [{ id: 901, startGmt: "2026-11-09 13:00:00" }];
    await syncGarmin();
    expect(commands()).toEqual(["garmin_activities", "garmin_rename"]);
    expect(await garminUploadFor(RIDE)).toMatchObject({ status: "sent", garminId: "901" });
  });

  it("keeps a ride waiting when Garmin is down, and stops on a file Garmin refuses", async () => {
    await queueGarminRide(RIDE, () => new Uint8Array([1]));
    await syncGarmin();
    expect(await garminUploadFor(RIDE)).toMatchObject({ status: "pending", error: expect.stringMatching(/503/) });

    uploads.push(new Error("rejected: File is not valid."));
    expect(await syncGarmin()).toMatchObject({ ok: false, message: "File is not valid." });
    expect(await garminUploadFor(RIDE)).toMatchObject({ status: "failed", error: "File is not valid." });
  });

  it("asks to connect again when Garmin signs Lactic out, keeping the ride", async () => {
    await queueGarminRide(RIDE, () => new Uint8Array([1]));
    uploads.push(new Error("reconnect: Garmin Connect signed Lactic out."));
    expect(await syncGarmin()).toMatchObject({ ok: false, message: expect.stringMatching(/connecting again/) });
    expect((await loadGarmin())?.needsReconnect).toBe(true);
    expect(await garminUploadFor(RIDE)).toMatchObject({ status: "pending" });
    // Nothing more is tried until the rider connects again.
    calls.length = 0;
    expect(await syncGarmin()).toBeUndefined();
    expect(calls).toEqual([]);
  });

  it("skips a ride Garmin already has", async () => {
    await queueGarminRide(RIDE, () => new Uint8Array([1]));
    uploads.push({ activityId: null, duplicate: true });
    await syncGarmin();
    expect(await garminUploadFor(RIDE)).toMatchObject({ status: "skipped", error: "Already on Garmin Connect." });
  });

  it("writes the file as the chosen Garmin device only when asked to", async () => {
    const asked: unknown[] = [];
    await queueGarminRide(RIDE, (garmin) => (asked.push(garmin), new Uint8Array([1])));
    await setGarminOptions({ useDevice: true });
    await queueGarminRide(RIDE, (garmin) => (asked.push(garmin), new Uint8Array([1])));
    expect(asked).toEqual([undefined, { product: 3843, unitId: 1234 }]);
  });

  it("sends an earlier ride as the file Export FIT saves, as the chosen device", async () => {
    await expect(uploadRideToGarmin(RIDE)).rejects.toThrow(/no recording/);
    await localClient.from("activity_streams").insert({ activity_id: RIDE, step_seconds: 1, watts: [200, 210, 220], heart_rate: [140, 141, 142], cadence: [90, 90, 90] });
    await setGarminOptions({ useDevice: true });
    await uploadRideToGarmin(RIDE);
    expect(await garminUploadFor(RIDE)).toMatchObject({ status: "pending" });
    uploads.push({ activityId: "321", duplicate: false });
    await syncGarmin();
    const sent = Uint8Array.from(atob(String(calls.find((c) => c.command === "garmin_upload")!.args.fitBase64)), (c) => c.charCodeAt(0));
    expect(decodeFit(sent)).toMatchObject({ manufacturer: 1, product: 3843 });
    expect(await garminUploadFor(RIDE)).toMatchObject({ status: "sent", garminId: "321" });
    await localClient.from("activity_streams").delete().eq("activity_id", RIDE);
  });

  it("queues nothing with uploading turned off", async () => {
    await setGarminOptions({ uploadRides: false });
    await queueGarminRide(RIDE, () => new Uint8Array([1]));
    expect(await recentGarminUploads()).toEqual([]);
  });

  it("leaves uploading to the computer on a paired phone", async () => {
    device = "paired";
    await queueGarminRide(RIDE, () => new Uint8Array([1]));
    expect(await syncGarmin()).toBeUndefined();
    expect(calls).toEqual([]);
    await expect(connectGarmin()).rejects.toThrow(/on your computer/);
  });

  it("saves who signed in", async () => {
    await localClient.from("garmin_connections").delete().neq("display_name", "~");
    expect(await connectGarmin()).toMatchObject({ name: "J B", uploadRides: true, useDevice: false, needsReconnect: false });
  });
});
