// Apply all on the corner stack: several waiting proposals applied in order as one App history
// entry, so one Undo takes them all back.
import { beforeAll, describe, expect, it } from "vitest";
import { openSqlJs } from "~/db/sqljs";
import { setSql } from "~/db/sql";
import { migrate } from "~/db/migrate";
import { localClient } from "~/db/supabase-client";
import { listEntries, undoEntry } from "~/history/store";
import { callTool } from "./bridge";
import { applyAll } from "./proposals";

const iso = (d: Date) => d.toISOString().slice(0, 10);
const inDays = (n: number) => iso(new Date(Date.now() + n * 86_400_000));

beforeAll(async () => {
  const db = await openSqlJs({ persist: false });
  await migrate(db);
  setSql(db);
  await localClient.from("athlete_settings").upsert({ ftp_watts: 250, timezone: "UTC", weight_kg: 72, availability: [60, 60, 60, 60, 60, 120, 90] });
  await localClient.from("training_plans").insert({ name: "Raise FTP", start_date: inDays(0), end_date: inDays(70), goal: "ftp" });
});

describe("Apply all", () => {
  it("applies every waiting proposal as one entry, and one Undo takes them back", async () => {
    for (const [i, name] of ["Race one", "Race two", "Race three"].entries())
      await callTool("propose_event", { action: "add", name, date: inDays(i + 2), priority: "C", kind: "criterium", reason: "This week's races" });
    const { data: rows } = await localClient.from("coach_proposals").select("id").eq("status", "pending");
    expect(rows).toHaveLength(3);

    const result = await applyAll((rows as { id: string }[]).map((r) => r.id));
    expect(result.applied).toBe(3);
    const { data: goals } = await localClient.from("training_goals").select("name");
    expect((goals as { name: string }[]).map((g) => g.name).sort()).toEqual(["Race one", "Race three", "Race two"]);
    const { data: left } = await localClient.from("coach_proposals").select("id").eq("status", "pending");
    expect(left).toHaveLength(0);

    const entries = await listEntries();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ author: "ai_app", title: "Applied 3 AI coach changes" });
    await undoEntry(entries[0].id);
    const { data: after } = await localClient.from("training_goals").select("name");
    expect(after).toHaveLength(0);
  });
});
