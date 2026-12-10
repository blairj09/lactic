import { getSetting, setSetting } from "~/settings/store";
import { isDemo } from "~/demo/flag";

export const GARMIN_MODELS = [
  { product: 3121, name: "Edge 530" }, { product: 3122, name: "Edge 830" },
  { product: 4061, name: "Edge 540" }, { product: 4062, name: "Edge 840" },
  { product: 2713, name: "Edge 1030" }, { product: 3570, name: "Edge 1030 Plus" },
  { product: 3843, name: "Edge 1040" }, { product: 4440, name: "Edge 1050" },
] as const;

export interface FitExportSettings { enabled: boolean; product: number; unitId: string }
const KEY = "fit.garmin";
const DEFAULT: FitExportSettings = { enabled: false, product: 3122, unitId: "" };

export async function getFitExportSettings(): Promise<FitExportSettings> {
  let fallback = DEFAULT;
  if (isDemo) {
    try {
      const saved = sessionStorage.getItem(KEY);
      if (saved) fallback = JSON.parse(saved) as FitExportSettings;
    } catch { /* Storage may be unavailable; use the demo defaults. */ }
  }
  return getSetting(KEY, fallback);
}

export async function saveFitExportSettings(settings: FitExportSettings): Promise<void> {
  const unit = settings.unitId.trim();
  if (!GARMIN_MODELS.some((m) => m.product === settings.product) ||
    (unit !== "" && (!/^\d+$/.test(unit) || Number(unit) < 1 || Number(unit) > 0xffffffff))) {
    throw new Error("Enter a unit ID between 1 and 4294967295.");
  }
  const value = { ...settings, unitId: unit };
  await setSetting(KEY, value);
  if (isDemo) {
    try { sessionStorage.setItem(KEY, JSON.stringify(value)); } catch { /* The current demo session still has the setting. */ }
  }
}
