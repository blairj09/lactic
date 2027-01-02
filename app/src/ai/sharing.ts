// The phone apps ask before the built-in coach shares anything with the AI company the rider picked
// (Apple and Google both require it, in the app itself). The answer belongs to this phone and to that
// company: a key that syncs over from the computer, or a change of provider, asks again. Computers and
// models that run on one don't ask. Nothing is sent without a yes: applyEnv keeps the coach off, and
// every call checks here too.

import { useEffect, useState } from "react";
import { revalidatePath } from "~/shims/next-cache";
import { isPhone } from "~/platform/native";
import { secretStatus } from "~/platform/secrets";
import { getSetting, setSetting } from "~/settings/store";
import { preset } from "./providers";
import { builtinReady, coachSetup, SECRET_AI, type CoachSetup } from "./settings";

/** "phone." never syncs. */
const SETTING = "phone.ai.sharing";
/** After an answer has taken effect. */
const CHANGED = "lactic:ai-sharing";
const ASK = "lactic:ai-sharing-ask";

export interface Company {
  id: string;
  name: string;
}

interface Answer {
  company: string;
  allowed: boolean;
}

export type Sharing = "allowed" | "declined" | "unasked";

/** Who the coach's messages go to: null when they stay on the rider's own computer. */
export function company(setup: Pick<CoachSetup, "provider">): Company | null {
  const p = setup.provider;
  if (!p) return null;
  if (p.kind !== "custom") {
    const info = preset(p.kind);
    return info.local ? null : { id: p.kind, name: info.label.replace(/ \(.*\)$/, "") };
  }
  let host = p.baseUrl;
  try {
    host = new URL(p.baseUrl).host;
  } catch {
    // Not a full address yet: shown as typed.
  }
  return { id: `custom:${host}`, name: host || "your AI service" };
}

/** What an answer means for this setup. An answer about another company doesn't count. */
export function sharingFor(setup: Pick<CoachSetup, "provider">, answer: unknown): Sharing {
  const to = company(setup);
  if (!to) return "allowed";
  const a = answer && typeof answer === "object" ? (answer as Partial<Answer>) : null;
  if (a?.company !== to.id) return "unasked";
  return a.allowed === true ? "allowed" : "declined";
}

/** Whether the coach may share the rider's training from this device. */
export async function sharing(setup: Pick<CoachSetup, "provider">): Promise<Sharing> {
  return isPhone() ? sharingFor(setup, await getSetting<unknown>(SETTING, null)) : "allowed";
}

/** Stops a coach call that the rider hasn't said yes to. */
export async function requireSharing(setup: Pick<CoachSetup, "provider">) {
  if ((await sharing(setup)) !== "allowed") throw new Error(`Coach is off on this phone until you allow sharing with ${company(setup)?.name ?? "your AI service"} in Settings → Coach.`);
}

export async function answerSharing(to: Company, allowed: boolean) {
  await setSetting(SETTING, { company: to.id, allowed } satisfies Answer);
  const { applyEnv } = await import("~/boot/env");
  await applyEnv();
  window.dispatchEvent(new Event(CHANGED));
  // Screens that show the coach's parts load again with it on or off.
  revalidatePath("/");
}

/** Shows the question again, for a rider who said no and changed their mind. */
export const askSharing = () => window.dispatchEvent(new Event(ASK));
export function onAskSharing(listener: () => void) {
  window.addEventListener(ASK, listener);
  return () => window.removeEventListener(ASK, listener);
}

export interface SharingState {
  sharing: Sharing;
  company: Company;
  /** The coach could run: a model and key are in place. */
  ready: boolean;
  model: string | null;
}

/** The model as the picker names it. */
function modelName(setup: CoachSetup): string | null {
  const id = setup.chat?.model;
  if (!id || !setup.provider) return null;
  return preset(setup.provider.kind).suggested.find((s) => s.id === id)?.label ?? id;
}

/** The sharing question for the coach as it's set up now; null where there's nothing to ask. */
export function useSharing(): SharingState | null {
  const [state, setState] = useState<SharingState | null>(null);
  useEffect(() => {
    if (!isPhone()) return;
    let latest = 0;
    const load = async () => {
      const n = ++latest;
      const setup = await coachSetup();
      const to = setup.mode === "builtin" ? company(setup) : null;
      const keySaved = to && setup.provider?.hasKey ? Boolean(await secretStatus(SECRET_AI).catch(() => null)) : false;
      const now = to && { sharing: await sharing(setup), company: to, ready: builtinReady(setup, keySaved), model: modelName(setup) };
      if (n === latest) setState(now);
    };
    void load();
    const onSettings = (e: Event) => {
      const key = (e as CustomEvent<string>).detail;
      if (key === "coach.setup" || key === "secrets") void load();
    };
    const onChanged = () => void load();
    window.addEventListener("lactic:settings", onSettings);
    window.addEventListener(CHANGED, onChanged);
    return () => {
      latest = -1;
      window.removeEventListener("lactic:settings", onSettings);
      window.removeEventListener(CHANGED, onChanged);
    };
  }, []);
  return state;
}
