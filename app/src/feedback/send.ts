// Sends feedback through the relay on lactic.fit, which files it as a public GitHub issue.

import { appInfo } from "~/platform/native";
import { RELAY_URL, relayPayload, type FeedbackInput, type SystemInfo } from "./report";

/** The version and OS that go with every note. */
export async function systemInfo(): Promise<SystemInfo> {
  try {
    const { version, os, arch, osVersion } = await appInfo();
    return { version, os, arch, osVersion };
  } catch {
    return { version: "unknown", os: "unknown", arch: "" };
  }
}

export async function sendFeedback(input: FeedbackInput): Promise<{ url: string | null; duplicate: boolean }> {
  const res = await fetch(RELAY_URL, { method: "POST", headers: { "content-type": "application/json", "x-lactic-client": input.system.version }, body: JSON.stringify(relayPayload(input)) });
  const body = (await res.json().catch(() => ({}))) as { url?: string; error?: string; duplicate?: boolean };
  if (!res.ok) throw new Error(body.error ?? `The feedback service answered ${res.status}.`);
  return { url: body.url ?? null, duplicate: Boolean(body.duplicate) };
}
