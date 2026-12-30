// A workout the coach writes: proposed, replaced by a newer version, saved to My workouts and put on a day.
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { applyProposal } from "@/app/coach/actions";
import { loadCustomWorkouts } from "@/lib/custom-workouts";
import { coachChat } from "@/lib/coach/chat";
import type { Proposal } from "@/lib/coach/changes";
import type { ChatMessage } from "@/lib/coach/openrouter";
import { currentConversation, loadCoachData, loadMessage, replaceOlderWorkouts, saveMessage } from "@/lib/coach/store";
import { openSqlJs } from "~/db/sqljs";
import { setSql } from "~/db/sql";
import { migrate } from "~/db/migrate";
import { localClient } from "~/db/supabase-client";
import { listEntries, undoEntry } from "~/history/store";
import { callTool } from "./bridge";
import { decideProposal } from "./proposals";

const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const steps = (on: number) => [
  { seconds: 600, from_percent: 45, to_percent: 75 },
  { repeat: 3, steps: [{ repeat: 4, steps: [{ seconds: on, percent: 140 }, { seconds: 150 - on, percent: 50 }] }] },
  { seconds: 600, from_percent: 50, to_percent: 40 },
];
const call = (args: unknown): ChatMessage => ({ role: "assistant", content: null, tool_calls: [{ id: "a", type: "function", function: { name: "propose_new_workout", arguments: JSON.stringify(args) } }] });
const supabase = localClient as never;

/** One chat turn: the model makes these calls, then answers. The reply is saved as the app does. */
async function turn(...calls: unknown[]) {
  const conversation = await currentConversation(supabase);
  const replies = [...calls.map(call), { role: "assistant", content: "Built it." } as ChatMessage];
  const { loadUnsummarized } = await import("@/lib/coach/store");
  const history = await loadUnsummarized(supabase, conversation, 40);
  const seen: ChatMessage[][] = [];
  const reply = await coachChat(async (m) => (seen.push([...m]), replies.shift()!), await loadCoachData(supabase), history);
  const saved = await saveMessage(supabase, conversation, { role: "assistant", content: reply.message, proposals: reply.proposals });
  await replaceOlderWorkouts(supabase, history, saved);
  return { saved, system: String(seen[0][0].content), results: seen.at(-1)!.filter((m) => m.role === "tool").map((m) => String(m.content)) };
}

beforeAll(async () => {
  const db = await openSqlJs({ persist: false });
  await migrate(db);
  setSql(db);
  await localClient.from("athlete_settings").upsert({ ftp_watts: 250, timezone: "UTC", weight_kg: 72, availability: [60, 60, 60, 60, 60, 120, 90] });
  await localClient.from("training_plans").insert({ name: "Raise FTP", start_date: inDays(0), end_date: inDays(70), goal: "ftp" });
});
beforeEach(async () => {
  for (const t of ["custom_workouts", "coach_messages", "coach_proposals"]) await localClient.from(t).delete().not("id", "is", null);
});

describe("in the chat", () => {
  it("measures it, and saves it only on Apply, with undo", async () => {
    const { saved, results } = await turn({ name: "Hockey game", steps: steps(30), reason: "Like shifts" });
    const p = saved.proposals[0];
    expect(p.summary).toBe("New workout: Hockey game");
    expect(p.preview?.fields?.map((f) => f.label)).toEqual(["Length", "Type", "Main set"]);
    expect(p.preview?.fields?.[1].value).toMatch(/^Anaerobic, level 5 \(you’re at /);
    expect(p.workout?.workout.segments).toHaveLength(26);
    expect(results[0]).toContain("50 min");
    expect(await loadCustomWorkouts(supabase)).toHaveLength(0);

    expect(await applyProposal(saved.id, 0)).toMatchObject({ ok: true, message: "Saved “Hockey game” to My workouts." });
    const [mine] = await loadCustomWorkouts(supabase);
    expect(mine).toMatchObject({ fromCoach: true, workout: { name: "Hockey game" } });
    expect(p.change).toMatchObject({ id: mine.id });
    const [entry] = await listEntries();
    expect(entry).toMatchObject({ author: "coach", title: "Saved Hockey game" });
    await undoEntry(entry.id);
    expect(await loadCustomWorkouts(supabase)).toHaveLength(0);
  });

  it("shows only the last try of a reply, and replaces the older card", async () => {
    const first = await turn({ name: "Hockey game", steps: steps(60), reason: "x" }, { name: "Hockey game", steps: steps(30), replaces: "Hockey game", reason: "x" });
    expect(first.saved.proposals).toHaveLength(1);
    const second = await turn({ name: "Hockey game", steps: steps(40), replaces: "Hockey game", reason: "Longer shifts" });
    // The coach was given the steps it wrote before.
    expect(second.system).toContain('"seconds":30,"percent":140');
    expect((await loadMessage(supabase, first.saved.id)).proposals[0].status).toBe("replaced");
    expect((await loadMessage(supabase, second.saved.id)).proposals[0].status).toBe("pending");
    expect(await applyProposal(first.saved.id, 0)).toMatchObject({ ok: false });
  });

  it("puts it on a day and in My workouts in one go", async () => {
    const date = inDays(2);
    const { saved } = await turn({ name: "Hockey game", steps: steps(30), date, reason: "x" });
    expect(saved.proposals[0].summary).toMatch(/→ Hockey game$/);
    expect(await applyProposal(saved.id, 0)).toMatchObject({ ok: true });
    const [mine] = await loadCustomWorkouts(supabase);
    const { data } = await localClient.from("plan_days").select("planned").eq("day", date).single();
    expect((data as { planned: unknown }).planned).toMatchObject({ custom: mine.id, workout: { name: "Hockey game" } });
  });

  it("gives a second one of the same name its own", async () => {
    const a = await turn({ name: "Hockey game", steps: steps(30), reason: "x" });
    await applyProposal(a.saved.id, 0);
    const b = await turn({ name: "Hockey game", steps: steps(40), reason: "x" });
    expect(b.saved.proposals[0].summary).toBe("New workout: Hockey game 2");
  });

  it("sends mistakes back to the coach", async () => {
    const { saved, results } = await turn({ name: "Bad", steps: [{ seconds: 600, percent: 0.9 }], reason: "x" }, { name: "Late", steps: steps(30), date: "2020-01-01", reason: "x" });
    expect(saved.proposals).toHaveLength(0);
    expect(results[0]).toMatch(/^Error: steps\[0\]/);
    expect(results[1]).toMatch(/^Error: Past days/);
  });
});

describe("from an AI app", () => {
  it("waits in Lactic, newest version only, and saves on Apply", async () => {
    await callTool("propose_new_workout", { name: "Hockey game", steps: steps(30), reason: "x" });
    await callTool("propose_new_workout", { name: "Hockey game", steps: steps(40), replaces: "hockey game", reason: "x" });
    const { data } = await localClient.from("coach_proposals").select("id, status, proposal");
    const rows = data as { id: string; status: string; proposal: Proposal }[];
    expect(rows.map((r) => r.status).sort()).toEqual(["pending", "replaced"]);
    const old = rows.find((r) => r.status === "replaced")!;
    expect((await decideProposal(old.id, true)).status).toBe("replaced");
    await decideProposal(rows.find((r) => r.status === "pending")!.id, true);
    expect((await loadCustomWorkouts(supabase)).map((w) => w.workout.segments[1].duration)).toEqual([40]);
  });
});
