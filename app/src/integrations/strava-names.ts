// Experimental: the built-in coach names rides posted to Strava, following a style and the rider's own words
// (Settings → Connections → Strava). One short call per ride, counted against the monthly AI limit
// like any coach call. Any trouble (no coach, no key, limit reached, a slow or empty answer) and the
// ride posts with the workout's name, as it would with this off. Names are kept per ride for this
// session, so a retried upload doesn't ask again.

import { stravaTitle } from "@/lib/strava/describe";
import { cleanTitle, DEFAULT_STYLE, isTitleStyle, MAX_PROMPT, titleMessages, type TitledRide, type TitleStyle } from "@/lib/strava/coach-title";
import { builtinReady, coachSetup, SECRET_AI } from "~/ai/settings";
import { sharing } from "~/ai/sharing";
import { complete, type ReplyInfo } from "~/ai/client";
import { secretStatus } from "~/platform/secrets";
import { getSetting, setSetting } from "~/settings/store";
import { logEvent } from "~/support/log";

export const COACH_NAMES_SETTING = "strava.coach_names";
/** The coach gets this long before the ride posts with its usual name. */
const WAIT_MS = 45_000;
/**
 * Room for the reply. A title is a few words, but models that think first (Gemini, DeepSeek, Kimi,
 * Qwen and others on OpenRouter) spend tokens reasoning before they answer, and with too little room
 * they stop with nothing written. Claude and GPT get extra thinking room from sampling().
 */
const REPLY_TOKENS = 2000;

export interface CoachNames {
  on: boolean;
  style: TitleStyle;
  prompt: string;
}

export const NO_COACH_NAMES: CoachNames = { on: false, style: DEFAULT_STYLE, prompt: "" };

export function parseCoachNames(value: unknown): CoachNames {
  const v = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  return { on: v.on === true, style: isTitleStyle(v.style) ? v.style : DEFAULT_STYLE, prompt: typeof v.prompt === "string" ? v.prompt.slice(0, MAX_PROMPT) : "" };
}

export async function loadCoachNames(): Promise<CoachNames> {
  return parseCoachNames(await getSetting<unknown>(COACH_NAMES_SETTING, NO_COACH_NAMES).catch(() => NO_COACH_NAMES));
}

export async function saveCoachNames(next: CoachNames) {
  await setSetting(COACH_NAMES_SETTING, parseCoachNames(next));
}

/** Whether the built-in coach is set up and can be asked. */
export async function coachCanName(): Promise<boolean> {
  const setup = await coachSetup();
  const keySaved = setup.mode === "builtin" && setup.provider?.hasKey ? Boolean(await secretStatus(SECRET_AI).catch(() => null)) : false;
  return builtinReady(setup, keySaved) && (await sharing(setup)) === "allowed";
}

/** Asks the coach for a title. Throws on any trouble; `nameRide` turns that into the usual name. */
export async function askCoachForTitle(ride: TitledRide, { style, prompt }: Pick<CoachNames, "style" | "prompt">): Promise<string> {
  if (!(await coachCanName())) throw new Error("The built-in Coach isn't set up.");
  let info: ReplyInfo | null = null;
  const ask = complete({ maxTokens: REPLY_TOKENS, job: "strava_title", onReply: (i) => (info = i) });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`The coach took longer than ${WAIT_MS / 1000} seconds.`)), WAIT_MS);
  });
  try {
    const reply = await Promise.race([ask(titleMessages(ride, style, prompt), []), late]);
    const title = cleanTitle(reply.content);
    if (!title) throw new Error(emptyReason(info));
    return title;
  } finally {
    clearTimeout(timer);
  }
}

/** Why an answer had no title in it, in words the rider can act on. */
export function emptyReason(info: ReplyInfo | null): string {
  const model = info?.model ? ` (${info.model})` : "";
  if (info?.finishReason === "length") return `The coach${model} ran out of room before writing a title${info.reasoned ? ", thinking it over" : ""}. Try again, or pick a different model in Settings → Coach.`;
  if (info?.finishReason === "content_filter") return `The coach's provider blocked the answer${model}.`;
  if (info?.reasoned) return `The coach${model} thought it over but wrote no title. Try again, or pick a different model in Settings → Coach.`;
  return `The coach${model} answered with no title${info?.finishReason ? ` (it stopped with "${info.finishReason}")` : ""}. Try again, or pick a different model in Settings → Coach.`;
}

const named = new Map<string, string>();

/** The title to post: the coach's when the experiment is on and it answers, else the workout's name. */
export async function nameRide(activityId: string, ride: TitledRide): Promise<string> {
  const fallback = stravaTitle(ride);
  const settings = await loadCoachNames();
  if (!settings.on) return fallback;
  const kept = named.get(activityId);
  if (kept) return kept;
  try {
    const title = await askCoachForTitle(ride, settings);
    named.set(activityId, title);
    return title;
  } catch (e) {
    logEvent("strava", "warn", `Coach title skipped: ${e instanceof Error ? e.message : String(e)}`);
    return fallback;
  }
}
