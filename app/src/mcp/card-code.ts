// The code a suggestion's card sends back with Apply and Dismiss. It goes out only in the card's own
// data, never in the text the AI reads, so deciding takes the rider's tap on the card (or in Lactic).
// Worked out from the suggestion's id and a key kept on this computer, so a card still works after
// Lactic restarts and nothing is stored per suggestion.

import { getSetting, setSetting } from "~/settings/store";

/** Stays on this computer: settings starting "mcp." don't sync to a phone. */
const KEY = "mcp.card_key";

const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

let loading: Promise<string> | null = null;

/** This computer's key, made the first time a card needs one. One load at a time, so two cards share it. */
function cardKey(): Promise<string> {
  loading ??= (async () => {
    const saved = await getSetting<string | null>(KEY, null);
    if (saved) return saved;
    const made = hex(crypto.getRandomValues(new Uint8Array(32)));
    await setSetting(KEY, made);
    return made;
  })().finally(() => (loading = null));
  return loading;
}

export async function cardCode(proposalId: string): Promise<string> {
  const text = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", text.encode(await cardKey()), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(new Uint8Array(await crypto.subtle.sign("HMAC", key, text.encode(proposalId))));
}

export async function isCardCode(proposalId: string, code: unknown): Promise<boolean> {
  return typeof code === "string" && code === (await cardCode(proposalId));
}
