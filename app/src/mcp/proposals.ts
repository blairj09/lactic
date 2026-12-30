// Applying or dismissing a change an external AI coach proposed: from the stack in Lactic's corner
// (suggestions.tsx) or from the card the AI app shows beside the proposal (an MCP App, bridge.ts).
// Both go through the same engine path as the built-in coach's Apply.

import { applyChange } from "@/app/coach/actions";
import { isReplacedBy, type Proposal } from "@/lib/coach/changes";
import { createClient } from "~/db/supabase-client";
import { revalidatePath } from "~/shims/next-cache";
import { recordChange, setChangeTitle } from "~/history/changes";

/** Tells the stack in Lactic's corner to reload. */
export const PROPOSALS_CHANGED = "lactic:proposals";

export type ProposalStatus = Proposal["status"];

export interface ProposalRow {
  id: string;
  proposal: Proposal;
  status: ProposalStatus;
  client?: string | null;
}

export async function loadProposal(id: string): Promise<ProposalRow | null> {
  const { data } = await createClient().from("coach_proposals").select("id, proposal, status, client").eq("id", id).maybeSingle();
  return (data as ProposalRow | null) ?? null;
}

/**
 * Applies or dismisses a waiting proposal and returns what happened in words. One already decided
 * (in Lactic or another card) is left as it is.
 */
export async function decideProposal(id: string, apply: boolean): Promise<{ status: ProposalStatus; message: string }> {
  const row = await loadProposal(id);
  if (!row) throw new Error("That suggestion is no longer in Lactic.");
  if (row.status !== "pending") return { status: row.status, message: row.status === "applied" ? "Already applied." : row.status === "replaced" ? "There's a newer version of that workout." : "Already dismissed." };
  const supabase = createClient();
  // App history: made by the AI app that suggested it, applied by the rider.
  const message = apply ? await recordChange({ author: "ai_app", client: row.client ?? null }, () => applyChange(supabase, row.proposal.change)) : "Dismissed.";
  const status = apply ? "applied" : "dismissed";
  await supabase.from("coach_proposals").update({ status }).eq("id", id);
  revalidatePath("/");
  globalThis.dispatchEvent?.(new Event(PROPOSALS_CHANGED));
  return { status, message };
}

/** Marks waiting new workouts that `newer` is the next version of replaced, so only the newest waits. */
export async function replaceOlder(newer: Proposal): Promise<void> {
  if (newer.change.kind !== "new_workout" || !newer.change.replaces) return;
  const supabase = createClient();
  const { data } = await supabase.from("coach_proposals").select("id, proposal, status").eq("status", "pending");
  for (const row of (data ?? []) as ProposalRow[]) {
    if (isReplacedBy(row.proposal, newer)) await supabase.from("coach_proposals").update({ status: "replaced" }).eq("id", row.id);
  }
}

/**
 * Applies the waiting proposals `ids`, in order, as one App history entry (one Undo). Each goes
 * through the engine from what the ones before it wrote. Stops at the first that fails and throws;
 * the ones before it stay applied.
 */
export async function applyAll(ids: string[]): Promise<{ applied: number; message: string }> {
  const supabase = createClient();
  const rows = (await Promise.all(ids.map(loadProposal))).filter((r): r is ProposalRow => r?.status === "pending");
  let applied = 0;
  try {
    await recordChange({ author: "ai_app", client: rows[0]?.client ?? null }, async () => {
      for (const row of rows) {
        await applyChange(supabase, row.proposal.change);
        await supabase.from("coach_proposals").update({ status: "applied" }).eq("id", row.id);
        applied++;
      }
      setChangeTitle(`Applied ${applied} AI coach ${applied === 1 ? "change" : "changes"}`);
    });
  } finally {
    revalidatePath("/");
    globalThis.dispatchEvent?.(new Event(PROPOSALS_CHANGED));
  }
  return { applied, message: `Applied ${applied} ${applied === 1 ? "change" : "changes"}.` };
}
