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

/** What the coach is asked: the rider's own instructions, then the ride. */
export function titleMessages(ride: TitledRide, prompt: string) {
  const own = prompt.trim().slice(0, MAX_PROMPT);
  return [
    {
      role: "system" as const,
      content:
        "You name a cyclist's indoor training ride for its Strava post. Reply with the title only: one line, " +
        `under ${MAX_TITLE} characters, no quotes, no explanation. Don't invent numbers that aren't in the ride.` +
        (own ? `\n\nThe rider's instructions for titles:\n${own}` : ""),
    },
    { role: "user" as const, content: rideFacts(ride) },
  ];
}

/** The coach's answer as a title, or null if there's nothing usable in it. */
export function cleanTitle(text: string | null | undefined): string | null {
  if (!text) return null;
  const line = text
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .split("\n")
    .map((l) => l.trim())
    .find(Boolean);
  if (!line) return null;
  const title = line
    .replace(/^(title|name)\s*:\s*/i, "")
    .replace(/^["'“”‘’`*_]+|["'“”‘’`*_]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!title) return null;
  return [...title].length > MAX_TITLE ? [...title].slice(0, MAX_TITLE - 1).join("").trimEnd() + "…" : title;
}
