// Saving and loading what the rider trains (web/lib/sports.ts holds it for the screens).

import { parsePerWeek, parseSports, setCurrentSports, SPORTS_SETTING, SUPPLEMENTS, type PerWeek, type Sports } from "@/lib/sports";
import { revalidatePath } from "~/shims/next-cache";
import { getSetting, setSetting } from "./store";

const saved = () => getSetting<unknown>(SPORTS_SETTING, null).catch(() => null);

/** Reads the saved choice into the app. No saved choice (riders from before it existed) means cycling only. */
export async function loadSports(): Promise<Sports> {
  const value = await saved();
  setCurrentSports(value);
  return parseSports(value);
}

/**
 * Saves the supplements switched on and their sessions a week. Anything else in the saved value (a
 * running choice from before running was hidden) stays as it was.
 */
export async function saveSupplements(next: Pick<Sports, "strength" | "core" | "flexibility">, perWeek: PerWeek) {
  const before = await saved();
  const value = {
    ...(before && typeof before === "object" ? before : {}),
    cycling: true,
    ...Object.fromEntries(SUPPLEMENTS.map((s) => [s, next[s]])),
    perWeek: parsePerWeek({ perWeek }),
  };
  await setSetting(SPORTS_SETTING, value);
  setCurrentSports(value);
  revalidatePath("/");
}
