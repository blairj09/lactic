// Saving and loading what the rider trains (web/lib/sports.ts holds it for the screens).

import { ALL_SPORTS, parseSports, setCurrentSports, SPORTS_SETTING, type Sports } from "@/lib/sports";
import { revalidatePath } from "~/shims/next-cache";
import { getSetting, setSetting } from "./store";

/** Reads the saved choice into the app. No saved choice (riders from before it existed) means all three. */
export async function loadSports(): Promise<Sports> {
  const saved = parseSports(await getSetting<unknown>(SPORTS_SETTING, ALL_SPORTS).catch(() => ALL_SPORTS));
  setCurrentSports(saved);
  return saved;
}

export async function saveSports(next: Sports) {
  const value = parseSports(next);
  await setSetting(SPORTS_SETTING, value);
  setCurrentSports(value);
  revalidatePath("/");
}
