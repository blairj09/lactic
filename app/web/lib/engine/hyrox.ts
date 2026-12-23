// Hyrox: eight 1 km runs, each followed by a station. The stations, the weights each division and
// category carries, and the splits a goal finish time asks for. Pure: no browser or Node APIs.

export const HYROX_DIVISIONS = ["open", "pro", "doubles", "doublesPro", "relay"] as const;
export type HyroxDivision = (typeof HYROX_DIVISIONS)[number];
export const HYROX_DIVISION_LABELS: Record<HyroxDivision, string> = { open: "Open", pro: "Pro", doubles: "Doubles", doublesPro: "Doubles Pro", relay: "Relay" };

export const HYROX_CATEGORIES = ["men", "women", "mixed"] as const;
export type HyroxCategory = (typeof HYROX_CATEGORIES)[number];
export const HYROX_CATEGORY_LABELS: Record<HyroxCategory, string> = { men: "Men", women: "Women", mixed: "Mixed" };

/** Divisions that race as a team, where a mixed category exists. Singles are men or women. */
export const teamDivision = (d: HyroxDivision) => d === "doubles" || d === "doublesPro" || d === "relay";

export interface HyroxStation {
  /** Short id, stable: stored splits use it. */
  id: string;
  name: string;
  /** The lift logger's name for it (lifts.ts EXERCISES). */
  lift: string;
  /** Metres, or reps for wall balls. */
  amount: number;
  unit: "m" | "reps";
  /** Weights for each load level (see `loadLevel`), as shown; null when nothing is carried. */
  weights: [string, string, string] | null;
  /** About how long it takes, as a share of all station time in a typical race. */
  share: number;
}

/** The stations in race order. Weights: [Open women, Open men / Pro women, Pro men]. */
export const HYROX_STATIONS: HyroxStation[] = [
  { id: "ski", name: "SkiErg", lift: "Ski erg", amount: 1000, unit: "m", weights: null, share: 0.137 },
  { id: "push", name: "Sled push", lift: "Sled push", amount: 50, unit: "m", weights: ["102 kg", "152 kg", "202 kg"], share: 0.101 },
  { id: "pull", name: "Sled pull", lift: "Sled pull", amount: 50, unit: "m", weights: ["78 kg", "103 kg", "153 kg"], share: 0.137 },
  { id: "bbj", name: "Burpee broad jumps", lift: "Burpee broad jump", amount: 80, unit: "m", weights: null, share: 0.13 },
  { id: "row", name: "Row", lift: "Rowing machine", amount: 1000, unit: "m", weights: null, share: 0.14 },
  { id: "farmers", name: "Farmer's carry", lift: "Farmer's carry", amount: 200, unit: "m", weights: ["2 × 16 kg", "2 × 24 kg", "2 × 32 kg"], share: 0.053 },
  { id: "lunges", name: "Sandbag lunges", lift: "Sandbag lunge", amount: 100, unit: "m", weights: ["10 kg", "20 kg", "30 kg"], share: 0.13 },
  { id: "wallballs", name: "Wall balls", lift: "Wall ball", amount: 100, unit: "reps", weights: ["4 kg", "6 kg", "9 kg"], share: 0.172 },
];

/**
 * Which column of weights a division and category carry: 0 Open women, 1 Open men or Pro women,
 * 2 Pro men. Doubles and relays use the Open (or Pro) weights of their category; mixed teams carry
 * the men's Open weights, except a mixed relay, where each athlete carries their own ([0, 1]).
 */
export function loadLevels(division: HyroxDivision, category: HyroxCategory): number[] {
  const pro = division === "pro" || division === "doublesPro";
  if (category === "mixed") return division === "relay" ? [0, 1] : [pro ? 2 : 1];
  if (category === "women") return [pro ? 1 : 0];
  return [pro ? 2 : 1];
}

/** A station's load for a division and category, as shown: "152 kg", or "102 / 152 kg" for a mixed relay. */
export function stationLoad(station: HyroxStation, division: HyroxDivision, category: HyroxCategory): string | null {
  if (!station.weights) return null;
  const levels = loadLevels(division, category);
  if (levels.length === 1) return station.weights[levels[0]];
  return `${levels.map((l) => station.weights![l].replace(/ kg$/, "")).join(" / ")} kg`;
}

/** What a station asks: "1000 m", "50 m · 152 kg", "100 × 6 kg". */
export function stationLine(station: HyroxStation, division: HyroxDivision, category: HyroxCategory): string {
  const load = stationLoad(station, division, category);
  if (station.unit === "reps") return load ? `${station.amount} × ${load}` : `${station.amount} reps`;
  return load ? `${station.amount} m · ${load}` : `${station.amount} m`;
}

/** In a typical race, about half the time is running, 40% stations and 10% the Roxzone between them. */
const RUN_SHARE = 0.5;
const STATION_SHARE = 0.4;

export interface HyroxSplits {
  /** Each 1 km run, seconds. */
  runSeconds: number;
  /** Seconds per station, race order. */
  stations: { id: string; seconds: number }[];
  /** All stations together, seconds. */
  stationSeconds: number;
  /** Transitions (the Roxzone), seconds. */
  roxzoneSeconds: number;
}

/** The splits a goal finish time asks for, from how a typical race divides its time. */
export function goalSplits(goalSeconds: number): HyroxSplits {
  const runSeconds = Math.round((goalSeconds * RUN_SHARE) / 8);
  const stationSeconds = Math.round(goalSeconds * STATION_SHARE);
  const stations = HYROX_STATIONS.map((s) => ({ id: s.id, seconds: Math.round(stationSeconds * s.share) }));
  return { runSeconds, stations, stationSeconds, roxzoneSeconds: goalSeconds - runSeconds * 8 - stationSeconds };
}

/** Seconds from "1:25:00", "85:00" or "1:25" (hours and minutes when two parts and the first is under 4). */
export function parseHyroxTime(text: string): number | null {
  const parts = text.trim().split(":");
  if (parts.length < 2 || parts.length > 3 || parts.some((p) => !/^\d{1,3}$/.test(p))) return null;
  const n = parts.map(Number);
  let seconds: number;
  if (n.length === 3) {
    if (n[1] > 59 || n[2] > 59) return null;
    seconds = n[0] * 3600 + n[1] * 60 + n[2];
  } else if (n[0] < 4) {
    if (n[1] > 59) return null;
    seconds = n[0] * 3600 + n[1] * 60;
  } else {
    if (n[1] > 59) return null;
    seconds = n[0] * 60 + n[1];
  }
  return seconds >= 30 * 60 && seconds <= 4 * 3600 ? seconds : null;
}

/** "1:25:00" from seconds, or "4:58" under an hour. */
export function clock(seconds: number): string {
  const s = Math.round(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

export const isHyroxDivision = (v: unknown): v is HyroxDivision => (HYROX_DIVISIONS as readonly unknown[]).includes(v);
export const isHyroxCategory = (v: unknown): v is HyroxCategory => (HYROX_CATEGORIES as readonly unknown[]).includes(v);
