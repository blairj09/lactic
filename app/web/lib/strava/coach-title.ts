// An experiment: the rider's coach writes the title of a ride posted to Strava, following a short
// prompt the rider wrote ("short and a bit silly, no emoji"). This builds what the coach is asked and
// cleans what it answers; src/integrations/strava-names.ts makes the call and falls back to the
// workout's name (stravaTitle) if anything goes wrong.
//
// The coach only sees Lactic's own numbers for the ride (the engine's, as stored), never anything
// read from Strava: Strava's API agreement bars AI use of data that comes from its API.
// No browser or Node APIs, so it runs and tests anywhere.

import type { PostedRide } from "./describe";

/** Strava's own limit is far longer; a title past this is a sentence, not a name. */
export const MAX_TITLE = 80;
/** The rider's prompt is kept to a few sentences. */
export const MAX_PROMPT = 500;

export type TitleStyle = "punny" | "epic" | "deadpan" | "facts" | "own";

/** Ready-made styles; the rider's own words add to any of them, or stand alone with "own". */
export const TITLE_STYLES: { id: TitleStyle; label: string; line: string; ask: string }[] = [
  { id: "punny", label: "Punny", line: "Wordplay on the workout and how it felt.", ask: "Make it a pun or playful wordplay on the workout and how hard it was." },
  { id: "epic", label: "Epic", line: "A grand saga of a title.", ask: "Make it sound epic and over the top, like the title of a legendary quest." },
  { id: "deadpan", label: "Deadpan", line: "Dry and understated.", ask: "Make it dry, deadpan and understated, a little wry." },
  { id: "facts", label: "Just the facts", line: "The workout and its key number.", ask: "Keep it plain: the kind of workout and its single most telling number from the ride." },
  { id: "own", label: "Your own", line: "Only your words.", ask: "" },
];

export const DEFAULT_STYLE: TitleStyle = "punny";

export const isTitleStyle = (v: unknown): v is TitleStyle => TITLE_STYLES.some((s) => s.id === v);

export interface TitledRide extends PostedRide {
  startedAt: string;
}

const round = (n: number | null, digits = 0) => (n === null || !Number.isFinite(n) ? null : Number(n.toFixed(digits)));

function timeOfDay(hour: number) {
  if (hour < 5) return "night";
  if (hour < 12) return "morning";
  if (hour < 17) return "afternoon";
  if (hour < 21) return "evening";
  return "night";
}

/** The ride as plain lines for the coach: only what's stored for it, rounded. */
export function rideFacts(ride: TitledRide): string {
  const start = new Date(ride.startedAt);
  const valid = !Number.isNaN(start.getTime());
  const intervals = ride.intervals ?? [];
  const efforts = intervals.filter((i) => i.target !== null && i.ridden > 0);
  const lines = [
    `Workout: ${(ride.workout?.name || ride.name || "Free ride").trim()}`,
    valid ? `When: ${start.toLocaleDateString("en-US", { weekday: "long" })} ${timeOfDay(start.getHours())}` : null,
    `Length: ${Math.round(ride.durationSeconds / 60)} min`,
    ride.averagePower !== null ? `Average power: ${round(ride.averagePower)} W` : null,
    ride.normalizedPower !== null ? `Normalized power: ${round(ride.normalizedPower)} W` : null,
    ride.intensityFactor !== null ? `Intensity factor: ${round(ride.intensityFactor, 2)}` : null,
    ride.trainingStress !== null ? `Training stress: ${round(ride.trainingStress)}` : null,
    ride.averageHr !== null ? `Average heart rate: ${round(ride.averageHr)} bpm` : null,
    efforts.length ? `Intervals ridden: ${efforts.length}` : null,
  ];
  return lines.filter(Boolean).join("\n");
}

/** What the coach is asked: the style and the rider's own words, then the ride. */
export function titleMessages(ride: TitledRide, style: TitleStyle, prompt: string) {
  const own = prompt.trim().slice(0, MAX_PROMPT);
  const styled = TITLE_STYLES.find((s) => s.id === style)?.ask ?? "";
  return [
    {
      role: "system" as const,
      content:
        "You name a cyclist's indoor training ride for its Strava post. Reply with the title only: one line, " +
        `under ${MAX_TITLE} characters, no quotes, no explanation. Don't invent numbers that aren't in the ride.` +
        (styled ? `\n\n${styled}` : "") +
        (own ? `\n\nThe rider's instructions for titles (these win over the style):\n${own}` : ""),
    },
    { role: "user" as const, content: rideFacts(ride) },
  ];
}

/** One line of an answer as a title: label, quotes and markdown stripped. */
function asTitle(line: string): string {
  return line
    .replace(/^#+\s*/, "")
    .replace(/^(suggested\s+)?(title|name)\s*:\s*/i, "")
    .replace(/^["'“”‘’`*_]+|["'“”‘’`*_]+$/g, "")
    .replace(/^(suggested\s+)?(title|name)\s*:\s*/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** The coach's answer as a title, or null if there's nothing usable in it. */
export function cleanTitle(text: string | null | undefined): string | null {
  if (!text) return null;
  const title = text
    .replace(/<think>[\s\S]*?(<\/think>|$)/gi, "")
    .split("\n")
    .map(asTitle)
    .find((l) => l && !/^(here'?s|here is|sure)\b.*:$/i.test(l));
  if (!title) return null;
  return [...title].length > MAX_TITLE ? [...title].slice(0, MAX_TITLE - 1).join("").trimEnd() + "…" : title;
}
