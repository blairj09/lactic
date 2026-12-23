// Lactic's starter workout library: fixed, named workouts written for Lactic (original, MIT like
// the rest of the app), covering every zone plus sprints and FTP tests. Each one is a Session the
// plan can schedule: its zone, a level worked out from its time in zone (the same scale as the
// engine's generated workouts in library.ts), length and planned stress. Targets are fractions of FTP.

import { openers, openerStyle, rampTest, ZONE_LABELS, MAX_LEVEL, MIN_LEVEL, type Session, type Zone } from "./library";
import { alignRamps, plannedStress, ramp, sprint, steady, withOpeners, workoutDuration, type Segment, type Workout } from "./workout";

/** How the library is browsed: the zones, with sprints and tests apart from the anaerobic and VO2 work they count as. */
export const LIBRARY_CATEGORIES = ["recovery", "endurance", "tempo", "sweetSpot", "threshold", "vo2max", "anaerobic", "sprints", "tests"] as const;
export type LibraryCategory = (typeof LIBRARY_CATEGORIES)[number];

export const LIBRARY_CATEGORY_LABELS: Record<LibraryCategory, string> = {
  ...ZONE_LABELS,
  sprints: "Sprints",
  tests: "FTP tests",
};

export interface LibraryWorkout {
  /** The starter workout's id, or the My workouts id when `custom` is set. */
  id: string;
  /** One of My workouts: zone and level worked out from its intervals (`customLibraryWorkout`). */
  custom?: true;
  category: LibraryCategory;
  /** The zone it trains, for levels and the plan. */
  zone: Zone;
  level: number;
  description: string;
  workout: Workout;
  /** Seconds. */
  duration: number;
  stress: number;
}

const min = (m: number) => Math.round(m * 60);
/** Minutes at a target. */
const at = (minutes: number, target: number) => steady(min(minutes), target);
/** Seconds at a target. */
const sec = (seconds: number, target: number) => steady(seconds, target);
const warmup = (minutes = 10): Segment => ramp(min(minutes), 0.45, 0.7);
const cooldown = (minutes = 5): Segment => ramp(min(minutes), 0.65, 0.4);
const easy = (minutes: number) => at(minutes, 0.55);

/** `block` `n` times with `between` after each but the last. */
function reps(n: number, block: Segment[], between: Segment[] = []): Segment[] {
  const out: Segment[] = [];
  for (let i = 0; i < n; i++) out.push(...block, ...(i < n - 1 ? between : []));
  return out;
}

/** `minutes` at `target` with a `burst` of seconds at `peak` closing every `every` seconds. */
function withBursts(minutes: number, target: number, every: number, burst: number, peak: number): Segment[] {
  return reps(Math.round(min(minutes) / every), [sec(every - burst, target), sec(burst, peak)]);
}

/** Target where a zone's work starts, for counting time in zone. */
const ZONE_FLOOR: Partial<Record<Zone, number>> = { tempo: 0.76, sweetSpot: 0.86, threshold: 0.95, vo2max: 1.06, anaerobic: 1.2 };

/** Minutes of work at each level, per zone: the totals the engine's generated workouts hold (templates.ts). */
const WORK_MINUTES: Partial<Record<Zone, (level: number) => number>> = {
  tempo: (l) => 20 + 7 * l,
  sweetSpot: (l) => 16 + 6 * l,
  threshold: (l) => 12 + 4 * l,
  vo2max: (l) => 8 + 1.6 * l,
  anaerobic: (l) => 3 + 0.6 * l,
};

/** Seconds of a workout at or above a target; ramps count at their average. */
function secondsFrom(workout: Workout, floor: number): number {
  return workout.segments.reduce((total, s) => {
    // Openers are warm-up, not work.
    const target = s.kind === "steady" ? (s.opener ? 0 : s.target) : s.kind === "ramp" ? (s.from + s.to) / 2 : 0;
    return target >= floor - 1e-9 ? total + s.duration : total;
  }, 0);
}

/**
 * Level of an interval workout from its time in zone, on the generated workouts' scale: the level
 * whose main set holds that much work, to the nearest half, 1 to 10.
 */
export function levelFor(zone: Zone, workout: Workout): number | null {
  const floor = ZONE_FLOOR[zone];
  const work = WORK_MINUTES[zone];
  if (floor === undefined || !work) return null;
  const minutes = secondsFrom(workout, floor) / 60;
  const base = work(0);
  const perLevel = work(1) - base;
  const level = Math.round(((minutes - base) / perLevel) * 2) / 2;
  return Math.min(MAX_LEVEL, Math.max(MIN_LEVEL, level));
}

/** The 20-minute test's name, so a ride of it can set FTP (`twentyMinuteTestFtp`). */
export const TWENTY_MINUTE_TEST_NAME = "20-minute FTP test";

interface Entry {
  id: string;
  category: LibraryCategory;
  zone?: Zone;
  name: string;
  description: string;
  segments: Segment[];
  /** Set for steady rides, sprints and workouts whose difficulty the time in zone doesn't show (short on-off efforts). */
  level?: number;
}

const ENTRIES: Entry[] = [
  // Recovery: easy spinning, level 1.
  { id: "recovery-30", category: "recovery", name: "Easy spin 30", description: "Half an hour of easy pedaling to loosen the legs.", segments: [ramp(min(5), 0.4, 0.5), at(22, 0.5), ramp(min(3), 0.5, 0.4)] },
  {
    id: "recovery-openers-45",
    category: "recovery",
    name: "Easy spin with leg openers",
    description: "Easy spinning with five one-minute pickups to wake the legs without tiring them.",
    segments: [ramp(min(5), 0.4, 0.5), at(10, 0.5), ...reps(5, [at(1, 0.62), at(1, 0.5)]), at(15, 0.5), cooldown()],
  },
  { id: "recovery-60", category: "recovery", name: "Recovery hour", description: "A full hour, all of it easy. For the day after a hard one.", segments: [ramp(min(5), 0.4, 0.52), at(50, 0.52), cooldown()] },

  { id: "recovery-20", category: "recovery", name: "Short spin 20", description: "Twenty easy minutes. Enough to move the legs without adding any load.", segments: [ramp(min(5), 0.4, 0.5), at(12, 0.5), ramp(min(3), 0.5, 0.4)] },
  { id: "recovery-25", category: "recovery", name: "Easy spin 25", description: "A short, easy spin for a busy rest day.", segments: [ramp(min(4), 0.4, 0.5), at(18, 0.5), ramp(min(3), 0.5, 0.4)] },
  { id: "recovery-very-easy-30", category: "recovery", name: "Very easy 30", description: "Half an hour barely above freewheeling, for when you're tired, sore or getting over a cold.", segments: [ramp(min(5), 0.35, 0.45), at(22, 0.45), ramp(min(3), 0.45, 0.35)] },
  {
    id: "recovery-openers-30",
    category: "recovery",
    name: "Short spin with openers",
    description: "Easy spinning with three 20-second pickups. A good ride the day before a hard workout.",
    segments: [ramp(min(5), 0.4, 0.5), at(8, 0.5), ...reps(3, [sec(20, 1), sec(100, 0.5)]), at(8, 0.5), ramp(min(3), 0.5, 0.4)],
  },
  {
    id: "recovery-spinups-35",
    category: "recovery",
    name: "Spin-ups",
    description: "Six one-minute spin-ups: pedal quickly with a light touch, then settle back to easy.",
    segments: [ramp(min(5), 0.4, 0.5), ...reps(6, [at(1, 0.55), at(3, 0.48)]), at(3, 0.5), ramp(min(3), 0.5, 0.4)],
  },
  { id: "recovery-35", category: "recovery", name: "Easy spin 35", description: "Thirty-five minutes of easy pedaling.", segments: [ramp(min(5), 0.4, 0.52), at(27, 0.52), ramp(min(3), 0.52, 0.4)] },
  {
    id: "recovery-flush-40",
    category: "recovery",
    name: "Flush ride",
    description: "Easy riding with four 30-second pickups to get blood moving through tired legs.",
    segments: [ramp(min(5), 0.4, 0.5), at(10, 0.5), ...reps(4, [sec(30, 0.7), sec(150, 0.5)]), at(10, 0.5), ramp(min(3), 0.5, 0.4)],
  },
  { id: "recovery-40", category: "recovery", name: "Easy spin 40", description: "Forty minutes, all of it easy.", segments: [ramp(min(5), 0.4, 0.5), at(32, 0.5), ramp(min(3), 0.5, 0.4)] },
  {
    id: "recovery-steps-40",
    category: "recovery",
    name: "Easy steps",
    description: "Three 10-minute steps from very easy to easy, then spin down.",
    segments: [ramp(min(5), 0.4, 0.45), at(10, 0.45), at(10, 0.5), at(10, 0.55), ramp(min(5), 0.5, 0.4)],
  },
  {
    id: "recovery-smooth-40",
    category: "recovery",
    name: "Smooth pedaling drills",
    description: "Five 2-minute blocks focused on round, quiet pedal strokes, with easy spinning between.",
    segments: [ramp(min(5), 0.4, 0.5), ...reps(5, [at(2, 0.55), at(4, 0.48)]), ramp(min(5), 0.5, 0.4)],
  },
  {
    id: "recovery-fade-45",
    category: "recovery",
    name: "Easy fade",
    description: "Starts at the top of easy and drifts gently down for half an hour.",
    segments: [ramp(min(5), 0.4, 0.55), ramp(min(35), 0.55, 0.42), ramp(min(5), 0.42, 0.35)],
  },
  { id: "recovery-45", category: "recovery", name: "Easy spin 45", description: "Forty-five minutes of easy spinning.", segments: [ramp(min(5), 0.4, 0.52), at(37, 0.52), ramp(min(3), 0.52, 0.4)] },
  {
    id: "recovery-waves-45",
    category: "recovery",
    name: "Easy waves",
    description: "Three minutes very easy, three minutes easy, six times. Keeps the mind busy on a rest day.",
    segments: [ramp(min(5), 0.4, 0.45), ...reps(6, [at(3, 0.45), at(3, 0.55)]), at(1, 0.5), ramp(min(3), 0.5, 0.4)],
  },
  { id: "recovery-50", category: "recovery", name: "Easy spin 50", description: "Fifty easy minutes.", segments: [ramp(min(5), 0.4, 0.5), at(42, 0.5), ramp(min(3), 0.5, 0.4)] },
  {
    id: "recovery-surges-50",
    category: "recovery",
    name: "Easy spin with surges",
    description: "Easy riding with three 15-second surges to keep some snap in the legs.",
    segments: [ramp(min(5), 0.4, 0.5), at(10, 0.5), ...reps(3, [sec(15, 0.9), sec(285, 0.5)]), at(17, 0.5), ramp(min(3), 0.5, 0.4)],
  },
  { id: "recovery-55", category: "recovery", name: "Easy spin 55", description: "Just under an hour of easy riding.", segments: [ramp(min(5), 0.4, 0.52), at(45, 0.52), cooldown()] },
  { id: "recovery-very-easy-60", category: "recovery", name: "Very easy hour", description: "An hour at the lightest touch. Time on the bike with almost no strain.", segments: [ramp(min(5), 0.35, 0.45), at(50, 0.45), ramp(min(5), 0.45, 0.35)] },
  {
    id: "recovery-gentle-finish-60",
    category: "recovery",
    name: "Recovery hour, gentle finish",
    description: "Half an hour very easy, then a little firmer, still easy, to finish.",
    segments: [ramp(min(5), 0.4, 0.48), at(25, 0.48), at(25, 0.55), ramp(min(5), 0.55, 0.4)],
  },
  {
    id: "recovery-waves-60",
    category: "recovery",
    name: "Long easy waves",
    description: "Five minutes very easy, five minutes easy, five times.",
    segments: [ramp(min(5), 0.4, 0.45), ...reps(5, [at(5, 0.45), at(5, 0.55)]), ramp(min(5), 0.5, 0.4)],
  },
  { id: "recovery-70", category: "recovery", name: "Easy spin 70", description: "Seventy minutes, all easy.", segments: [ramp(min(5), 0.4, 0.5), at(60, 0.5), ramp(min(5), 0.5, 0.4)] },
  { id: "recovery-75", category: "recovery", name: "Long easy spin", description: "An hour and a quarter at an easy pace, for a rest day with time to spare.", segments: [ramp(min(5), 0.4, 0.52), at(65, 0.52), ramp(min(5), 0.52, 0.4)] },
  { id: "recovery-90", category: "recovery", name: "Easy 90", description: "Ninety minutes easy, for long rest days when you want time on the bike but no strain.", segments: [ramp(min(5), 0.4, 0.5), at(80, 0.5), ramp(min(5), 0.5, 0.4)] },

  // Endurance: steady aerobic riding; levels set by length and pace.
  { id: "endurance-60", category: "endurance", name: "Steady endurance 60", description: "An hour at a pace you could hold all day.", segments: [warmup(), at(45, 0.65), cooldown()], level: 3 },
  { id: "endurance-surges-60", category: "endurance", name: "Endurance with surges", description: "Steady riding with a one-minute tempo surge every nine minutes.", segments: [warmup(), ...reps(5, [at(8, 0.65), at(1, 0.85)]), cooldown()], level: 3.5 },
  { id: "endurance-rolling-75", category: "endurance", name: "Rolling endurance", description: "Like a rolling road: seven minutes easy, three minutes steadier, six times.", segments: [warmup(), ...reps(6, [at(7, 0.62), at(3, 0.74)]), cooldown()], level: 4 },
  { id: "endurance-90", category: "endurance", name: "Steady endurance 90", description: "Ninety minutes of aerobic base.", segments: [warmup(), at(75, 0.67), cooldown()], level: 4.5 },
  { id: "endurance-build-90", category: "endurance", name: "Endurance build", description: "Three 25-minute steps, each a little firmer than the last.", segments: [warmup(), at(25, 0.62), at(25, 0.67), at(25, 0.72), cooldown()], level: 5 },
  { id: "endurance-120", category: "endurance", name: "Long endurance 2 h", description: "Two hours of steady riding. Eat and drink as you go.", segments: [warmup(), at(105, 0.66), cooldown()], level: 5.5 },
  {
    id: "endurance-tempo-150",
    category: "endurance",
    name: "Long ride with tempo",
    description: "Two and a half hours, with two 15-minute tempo blocks in the second half.",
    segments: [warmup(), at(70, 0.65), at(15, 0.8), at(15, 0.65), at(15, 0.8), at(20, 0.63), cooldown()],
    level: 6.5,
  },
  { id: "endurance-180", category: "endurance", name: "Long endurance 3 h", description: "Three hours of steady riding for big base weeks.", segments: [warmup(), at(165, 0.64), cooldown()], level: 7 },

  { id: "endurance-30", category: "endurance", name: "Short endurance 30", description: "Half an hour at a steady aerobic pace.", segments: [ramp(min(5), 0.45, 0.65), at(22, 0.65), ramp(min(3), 0.65, 0.45)], level: 2 },
  { id: "endurance-45", category: "endurance", name: "Steady endurance 45", description: "Forty-five minutes at an all-day pace.", segments: [warmup(), at(30, 0.65), cooldown()], level: 2.5 },
  {
    id: "endurance-steps-60",
    category: "endurance",
    name: "Short endurance build",
    description: "Three 15-minute steps, each a little firmer than the last.",
    segments: [warmup(), at(15, 0.6), at(15, 0.66), at(15, 0.72), cooldown()],
    level: 3.5,
  },
  {
    id: "endurance-sprints-60",
    category: "endurance",
    name: "Endurance with sprints",
    description: "Steady riding with a 10-second sprint every five minutes. Keeps the snap in your legs during base weeks.",
    segments: [warmup(), at(10, 0.65), ...reps(6, [sprint(10, 1.8), sec(290, 0.62)]), at(5, 0.65), cooldown()],
    level: 3.5,
  },
  { id: "endurance-75", category: "endurance", name: "Steady endurance 75", description: "An hour and a quarter of steady aerobic riding.", segments: [warmup(), at(60, 0.66), cooldown()], level: 4 },
  { id: "endurance-upper-75", category: "endurance", name: "Upper endurance 75", description: "Steady riding at the top of endurance: brisk, but you could still chat.", segments: [warmup(), at(60, 0.72), cooldown()], level: 4.5 },
  {
    id: "endurance-fartlek-80",
    category: "endurance",
    name: "Endurance fartlek",
    description: "Five rounds of easy, steady and a firm minute, like riding with friends on rolling roads.",
    segments: [warmup(), ...reps(5, [at(9, 0.63), at(3, 0.73), at(1, 0.9)]), cooldown()],
    level: 4,
  },
  {
    id: "endurance-hard-minutes-90",
    category: "endurance",
    name: "Endurance with hard minutes",
    description: "Steady riding with one minute just above FTP every quarter hour.",
    segments: [warmup(), ...reps(5, [at(14, 0.65), at(1, 1.05)]), cooldown()],
    level: 4.5,
  },
  {
    id: "endurance-tempo-finish-90",
    category: "endurance",
    name: "Endurance with tempo finish",
    description: "An hour of steady riding, then 12 minutes of tempo while you're a little tired.",
    segments: [warmup(), at(63, 0.66), at(12, 0.8), cooldown()],
    level: 4.5,
  },
  {
    id: "endurance-negative-split-100",
    category: "endurance",
    name: "Negative-split endurance",
    description: "Forty minutes easy, then forty-five a notch firmer. Finish stronger than you started.",
    segments: [warmup(), at(40, 0.62), at(45, 0.7), cooldown()],
    level: 4.5,
  },
  { id: "endurance-105", category: "endurance", name: "Steady endurance 105", description: "An hour and three quarters of aerobic base.", segments: [warmup(), at(90, 0.66), cooldown()], level: 5 },
  {
    id: "endurance-stairs-120",
    category: "endurance",
    name: "Endurance stairs",
    description: "Two hours of steady riding: 20 minutes easy, 15 minutes at the top of endurance, three times.",
    segments: [warmup(), ...reps(3, [at(20, 0.62), at(15, 0.73)]), cooldown()],
    level: 5.5,
  },
  {
    id: "endurance-sprints-120",
    category: "endurance",
    name: "Long ride with sprints",
    description: "Two hours of steady riding with a 10-second sprint every ten minutes.",
    segments: [warmup(), ...reps(10, [sec(590, 0.65), sprint(10, 1.8)]), at(5, 0.65), cooldown()],
    level: 5.5,
  },
  {
    id: "endurance-sweetspot-120",
    category: "endurance",
    name: "Long ride with sweet spot",
    description: "Two hours, with two 8-minute sweet spot efforts after the first hour.",
    segments: [warmup(), at(65, 0.65), at(8, 0.88), at(10, 0.65), at(8, 0.88), at(14, 0.63), cooldown()],
    level: 6,
  },
  { id: "endurance-150", category: "endurance", name: "Long endurance 2.5 h", description: "Two and a half hours of steady riding. Eat and drink as you go.", segments: [warmup(), at(135, 0.65), cooldown()], level: 6 },
  { id: "endurance-210", category: "endurance", name: "Long endurance 3.5 h", description: "Three and a half hours of steady riding for big base weeks.", segments: [warmup(), at(195, 0.63), cooldown()], level: 8 },
  { id: "endurance-240", category: "endurance", name: "Long endurance 4 h", description: "Four hours of steady riding: a long-event rehearsal. Fuel early and often.", segments: [warmup(), at(225, 0.62), cooldown()], level: 9 },

  // Tempo.
  { id: "tempo-3x10", category: "tempo", name: "Tempo 3 × 10", description: "Three 10-minute tempo blocks: a first step above endurance.", segments: [warmup(), ...reps(3, [at(10, 0.82)], [easy(5)]), at(5, 0.6), cooldown()] },
  {
    id: "tempo-bursts-60",
    category: "tempo",
    name: "Tempo with bursts",
    description: "Forty minutes of tempo with a 20-second push every two minutes, as when holding a wheel.",
    segments: [warmup(), ...withBursts(20, 0.8, 120, 20, 1.1), easy(5), ...withBursts(20, 0.8, 120, 20, 1.1), cooldown()],
  },
  { id: "tempo-45", category: "tempo", name: "Tempo 45", description: "Forty-five unbroken minutes of tempo. Settle in and hold it.", segments: [warmup(), at(45, 0.8), cooldown()] },
  { id: "tempo-2x20", category: "tempo", name: "Tempo 2 × 20", description: "Two 20-minute tempo blocks.", segments: [warmup(), ...reps(2, [at(20, 0.83)], [easy(5)]), at(10, 0.62), cooldown()] },
  { id: "tempo-2x30", category: "tempo", name: "Tempo 2 × 30", description: "Two half-hour tempo blocks for muscular endurance.", segments: [warmup(), ...reps(2, [at(30, 0.82)], [easy(5)]), cooldown()] },
  { id: "tempo-3x20", category: "tempo", name: "Tempo 3 × 20", description: "An hour of tempo in three blocks.", segments: [warmup(), ...reps(3, [at(20, 0.84)], [easy(5)]), cooldown()] },
  { id: "tempo-4x20", category: "tempo", name: "Tempo 4 × 20", description: "Eighty minutes of tempo. A big day for long-event riders.", segments: [warmup(), ...reps(4, [at(20, 0.84)], [easy(5)]), cooldown()] },

  { id: "tempo-20", category: "tempo", name: "Tempo 20", description: "Twenty unbroken minutes of tempo. A short ride with some work in it.", segments: [warmup(), at(20, 0.8), cooldown()] },
  { id: "tempo-30", category: "tempo", name: "Tempo 30", description: "Thirty unbroken minutes of tempo.", segments: [warmup(), at(30, 0.82), cooldown()] },
  { id: "tempo-2x15", category: "tempo", name: "Tempo 2 × 15", description: "Two 15-minute tempo blocks.", segments: [warmup(), ...reps(2, [at(15, 0.82)], [easy(5)]), cooldown()] },
  {
    id: "tempo-steps-55",
    category: "tempo",
    name: "Short tempo steps",
    description: "Three 12-minute steps through tempo, from its bottom to its top.",
    segments: [warmup(), at(12, 0.77), at(12, 0.81), at(12, 0.85), at(4, 0.6), cooldown()],
  },
  {
    id: "tempo-into-sweetspot",
    category: "tempo",
    name: "Tempo into sweet spot",
    description: "Thirty minutes of tempo, a short break, then 10 minutes of sweet spot.",
    segments: [warmup(), at(30, 0.8), easy(5), at(10, 0.9), cooldown()],
  },
  {
    id: "tempo-4x10",
    category: "tempo",
    name: "Tempo 4 × 10",
    description: "Four 10-minute tempo blocks with short breaks.",
    segments: [warmup(), ...reps(4, [at(10, 0.83)], [easy(4)]), at(3, 0.6), cooldown()],
  },
  {
    id: "tempo-sprints",
    category: "tempo",
    name: "Tempo with sprints",
    description: "Three 12-minute tempo blocks, each finished with a 10-second sprint.",
    segments: [warmup(), ...reps(3, [at(12, 0.82), sprint(10, 1.9), sec(290, 0.55)]), at(4, 0.6), cooldown()],
  },
  {
    id: "tempo-sandwich",
    category: "tempo",
    name: "Tempo with a sweet spot middle",
    description: "Fifty unbroken minutes: 20 of tempo, 10 of sweet spot, 20 more of tempo.",
    segments: [warmup(), at(20, 0.8), at(10, 0.88), at(20, 0.8), cooldown()],
  },
  {
    id: "tempo-floats",
    category: "tempo",
    name: "Tempo floats",
    description: "Two 25-minute blocks of tempo with a firmer minute every five.",
    segments: [warmup(), ...reps(2, reps(5, [at(4, 0.78), at(1, 0.9)]), [easy(5)]), cooldown()],
  },
  { id: "tempo-3x15", category: "tempo", name: "Tempo 3 × 15", description: "Three 15-minute tempo blocks.", segments: [warmup(), ...reps(3, [at(15, 0.82)], [easy(5)]), cooldown()] },
  {
    id: "tempo-ladder",
    category: "tempo",
    name: "Tempo ladder",
    description: "Up and back down: 5, 10, 15, 10 and 5 minutes of tempo.",
    segments: [warmup(), ...[5, 10, 15, 10, 5].flatMap((m, i, all) => [at(m, 0.82), ...(i < all.length - 1 ? [easy(3)] : [])]), at(3, 0.6), cooldown()],
  },
  {
    id: "tempo-6x8",
    category: "tempo",
    name: "Tempo 6 × 8",
    description: "Six 8-minute tempo blocks with two minutes easy between.",
    segments: [warmup(), ...reps(6, [at(8, 0.83)], [easy(2)]), at(2, 0.6), cooldown()],
  },
  {
    id: "tempo-progressive-60",
    category: "tempo",
    name: "Progressive tempo hour",
    description: "An unbroken hour that climbs through tempo in three 20-minute steps.",
    segments: [warmup(), at(20, 0.77), at(20, 0.81), at(20, 0.85), cooldown()],
  },
  {
    id: "tempo-5x12",
    category: "tempo",
    name: "Tempo 5 × 12",
    description: "An hour of tempo in five 12-minute blocks.",
    segments: [warmup(), ...reps(5, [at(12, 0.83)], [easy(3)]), at(3, 0.6), cooldown()],
  },
  { id: "tempo-75", category: "tempo", name: "Tempo 75", description: "An hour and a quarter of unbroken tempo. Settle in, fuel, and hold it.", segments: [warmup(), at(75, 0.78), cooldown()] },
  { id: "tempo-3x25", category: "tempo", name: "Tempo 3 × 25", description: "Seventy-five minutes of tempo in three blocks.", segments: [warmup(), ...reps(3, [at(25, 0.82)], [easy(5)]), cooldown()] },
  {
    id: "tempo-long-intervals-120",
    category: "tempo",
    name: "Long tempo intervals",
    description: "Two hours with four 15-minute tempo blocks inside steady riding.",
    segments: [warmup(), ...reps(4, [at(15, 0.82)], [at(10, 0.65)]), at(15, 0.63), cooldown()],
  },
  { id: "tempo-2x45", category: "tempo", name: "Tempo 2 × 45", description: "Two 45-minute tempo blocks. A big day for long-event riders.", segments: [warmup(), ...reps(2, [at(45, 0.8)], [easy(10)]), at(5, 0.6), cooldown()] },

  // Sweet spot.
  { id: "sweetspot-3x10", category: "sweetSpot", name: "Sweet spot 3 × 10", description: "Three 10-minute sweet spot efforts: a good first sweet spot workout.", segments: [warmup(), ...reps(3, [at(10, 0.89)], [easy(5)]), at(5, 0.6), cooldown()] },
  { id: "sweetspot-2x8", category: "sweetSpot", name: "Sweet spot 2 × 8", description: "Two 8-minute efforts just under FTP. Half an hour, start to finish.", segments: [warmup(8), ...reps(2, [at(8, 0.89)], [easy(4)]), cooldown(2)] },
  {
    id: "sweetspot-overunder",
    category: "sweetSpot",
    name: "Sweet spot over-unders",
    description: "Three 12-minute blocks that swing between sweet spot and just under threshold.",
    segments: [warmup(), ...reps(3, reps(4, [at(2, 0.88), at(1, 0.97)]), [easy(5)]), at(9, 0.6), cooldown()],
  },
  { id: "sweetspot-2x20", category: "sweetSpot", name: "Sweet spot 2 × 20", description: "Two 20-minute sweet spot intervals.", segments: [warmup(), ...reps(2, [at(20, 0.9)], [easy(5)]), cooldown()] },
  {
    id: "sweetspot-surges",
    category: "sweetSpot",
    name: "Sweet spot with surges",
    description: "Two 20-minute sweet spot efforts with a 15-second surge every two minutes.",
    segments: [warmup(), ...withBursts(20, 0.89, 120, 15, 1.3), easy(5), ...withBursts(20, 0.89, 120, 15, 1.3), cooldown()],
  },
  { id: "sweetspot-3x15", category: "sweetSpot", name: "Sweet spot 3 × 15", description: "Three 15-minute sweet spot intervals.", segments: [warmup(), ...reps(3, [at(15, 0.9)], [easy(5)]), cooldown()] },
  {
    id: "sweetspot-ladder",
    category: "sweetSpot",
    name: "Sweet spot ladder",
    description: "Up and back down a ladder: 5, 10, 15, 10 and 5 minutes of sweet spot.",
    segments: [warmup(), ...[5, 10, 15, 10, 5].flatMap((m, i, all) => [at(m, 0.9), ...(i < all.length - 1 ? [easy(3)] : [])]), at(3, 0.6), cooldown()],
  },
  { id: "sweetspot-3x20", category: "sweetSpot", name: "Sweet spot 3 × 20", description: "An hour of sweet spot in three blocks.", segments: [warmup(), ...reps(3, [at(20, 0.9)], [easy(5)]), cooldown()] },
  { id: "sweetspot-2x30", category: "sweetSpot", name: "Sweet spot 2 × 30", description: "Two half-hour sweet spot efforts. Long, steady and tough.", segments: [warmup(), ...reps(2, [at(30, 0.89)], [easy(5)]), cooldown()] },

  { id: "sweetspot-20", category: "sweetSpot", name: "Sweet spot 20", description: "Twenty unbroken minutes of sweet spot.", segments: [warmup(), at(20, 0.88), cooldown()] },
  { id: "sweetspot-2x12", category: "sweetSpot", name: "Sweet spot 2 × 12", description: "Two 12-minute sweet spot efforts in 45 minutes.", segments: [warmup(), ...reps(2, [at(12, 0.89)], [easy(5)]), at(1, 0.6), cooldown()] },
  { id: "sweetspot-30", category: "sweetSpot", name: "Sweet spot 30", description: "Thirty unbroken minutes of sweet spot.", segments: [warmup(), at(30, 0.88), cooldown()] },
  { id: "sweetspot-2x15", category: "sweetSpot", name: "Sweet spot 2 × 15", description: "Two 15-minute sweet spot efforts.", segments: [warmup(), ...reps(2, [at(15, 0.89)], [easy(5)]), at(5, 0.6), cooldown()] },
  { id: "sweetspot-5x6", category: "sweetSpot", name: "Sweet spot 5 × 6", description: "Five 6-minute efforts with short breaks: an easier way into sweet spot.", segments: [warmup(), ...reps(5, [at(6, 0.9)], [easy(2)]), at(2, 0.6), cooldown()] },
  { id: "sweetspot-4x8", category: "sweetSpot", name: "Sweet spot 4 × 8", description: "Four 8-minute sweet spot efforts.", segments: [warmup(), ...reps(4, [at(8, 0.9)], [easy(4)]), at(1, 0.6), cooldown()] },
  {
    id: "sweetspot-hardstarts",
    category: "sweetSpot",
    name: "Sweet spot hard starts",
    description: "Three 12-minute efforts that open with a minute above FTP, then settle into sweet spot.",
    segments: [warmup(), ...reps(3, [at(1, 1.1), at(11, 0.88)], [easy(5)]), at(4, 0.6), cooldown()],
  },
  {
    id: "sweetspot-builders",
    category: "sweetSpot",
    name: "Sweet spot builders",
    description: "Three 12-minute efforts that climb from the bottom of sweet spot to the top.",
    segments: [warmup(), ...reps(3, [at(4, 0.87), at(4, 0.9), at(4, 0.93)], [easy(5)]), at(4, 0.6), cooldown()],
  },
  { id: "sweetspot-4x10", category: "sweetSpot", name: "Sweet spot 4 × 10", description: "Four 10-minute sweet spot efforts.", segments: [warmup(), ...reps(4, [at(10, 0.9)], [easy(4)]), at(3, 0.6), cooldown()] },
  {
    id: "sweetspot-floats",
    category: "sweetSpot",
    name: "Sweet spot floats",
    description: "Three 15-minute sweet spot efforts with tempo, not easy riding, between them.",
    segments: [warmup(), ...reps(3, [at(15, 0.9)], [at(5, 0.75)]), cooldown()],
  },
  { id: "sweetspot-45", category: "sweetSpot", name: "Sweet spot 45", description: "Forty-five unbroken minutes of sweet spot.", segments: [warmup(), at(45, 0.88), cooldown()] },
  {
    id: "sweetspot-sprints",
    category: "sweetSpot",
    name: "Sweet spot and sprints",
    description: "Two 20-minute sweet spot efforts, then four short sprints on tired legs.",
    segments: [warmup(), ...reps(2, [at(20, 0.89)], [easy(5)]), easy(5), ...reps(4, [sprint(10, 1.9), sec(110, 0.55)]), at(2, 0.6), cooldown()],
  },
  { id: "sweetspot-2x25", category: "sweetSpot", name: "Sweet spot 2 × 25", description: "Two 25-minute sweet spot efforts.", segments: [warmup(), ...reps(2, [at(25, 0.89)], [easy(5)]), at(5, 0.6), cooldown()] },
  { id: "sweetspot-6x10", category: "sweetSpot", name: "Sweet spot 6 × 10", description: "An hour of sweet spot in six 10-minute pieces.", segments: [warmup(), ...reps(6, [at(10, 0.9)], [easy(3)]), cooldown()] },
  { id: "sweetspot-3x25", category: "sweetSpot", name: "Sweet spot 3 × 25", description: "Seventy-five minutes of sweet spot. For riders with a big base.", segments: [warmup(), ...reps(3, [at(25, 0.88)], [easy(5)]), cooldown()] },
  { id: "sweetspot-2x40", category: "sweetSpot", name: "Sweet spot 2 × 40", description: "Two 40-minute sweet spot efforts: long-event preparation.", segments: [warmup(), ...reps(2, [at(40, 0.87)], [easy(5)]), cooldown()] },

  // Threshold.
  { id: "threshold-3x8", category: "threshold", name: "Threshold 3 × 8", description: "Three 8-minute efforts at FTP with plenty of rest.", segments: [warmup(), ...reps(3, [at(8, 1)], [easy(4)]), at(13, 0.6), cooldown()] },
  { id: "threshold-3x5", category: "threshold", name: "Threshold 3 × 5", description: "Three 5-minute efforts at FTP in half an hour.", segments: [warmup(8), ...reps(3, [at(5, 1)], [easy(3)]), cooldown(1)] },
  {
    id: "threshold-overunder",
    category: "threshold",
    name: "Threshold over-unders",
    description: "Three 9-minute blocks: two minutes just under FTP, one minute over, three times.",
    segments: [warmup(), ...reps(3, reps(3, [at(2, 0.95), at(1, 1.08)]), [easy(5)]), at(8, 0.6), cooldown()],
  },
  { id: "threshold-2x15", category: "threshold", name: "Threshold 2 × 15", description: "Two 15-minute efforts at FTP.", segments: [warmup(), ...reps(2, [at(15, 0.98)], [easy(5)]), at(10, 0.6), cooldown()] },
  {
    id: "threshold-hardstarts",
    category: "threshold",
    name: "Threshold hard starts",
    description: "Four 8-minute efforts that open with 30 seconds hard, then settle at FTP.",
    segments: [warmup(), ...reps(4, [sec(30, 1.3), sec(450, 0.98)], [easy(4)]), at(6, 0.6), cooldown()],
  },
  { id: "threshold-3x12", category: "threshold", name: "Threshold 3 × 12", description: "Three 12-minute efforts at FTP.", segments: [warmup(), ...reps(3, [at(12, 0.98)], [easy(6)]), at(2, 0.6), cooldown()] },
  { id: "threshold-2x20", category: "threshold", name: "Threshold 2 × 20", description: "Two 20-minute efforts at FTP: the classic.", segments: [warmup(), ...reps(2, [at(20, 0.97)], [easy(10)]), at(5, 0.6), cooldown()] },
  { id: "threshold-3x15", category: "threshold", name: "Threshold 3 × 15", description: "Forty-five minutes at FTP in three blocks.", segments: [warmup(), ...reps(3, [at(15, 0.97)], [easy(5)]), cooldown()] },

  { id: "threshold-2x10", category: "threshold", name: "Threshold 2 × 10", description: "Two 10-minute efforts at FTP in 35 minutes.", segments: [warmup(), ...reps(2, [at(10, 0.98)], [easy(5)]), cooldown()] },
  { id: "threshold-20", category: "threshold", name: "Threshold 20", description: "Twenty unbroken minutes at FTP.", segments: [warmup(), at(20, 0.97), at(5, 0.6), cooldown()] },
  { id: "threshold-5x4", category: "threshold", name: "Threshold 5 × 4", description: "Five 4-minute efforts at FTP with short breaks.", segments: [warmup(), ...reps(5, [at(4, 1)], [easy(2)]), at(2, 0.6), cooldown()] },
  { id: "threshold-2x12", category: "threshold", name: "Threshold 2 × 12", description: "Two 12-minute efforts at FTP.", segments: [warmup(), ...reps(2, [at(12, 0.98)], [easy(6)]), cooldown()] },
  { id: "threshold-4x6", category: "threshold", name: "Threshold 4 × 6", description: "Four 6-minute efforts at FTP.", segments: [warmup(), ...reps(4, [at(6, 1)], [easy(3)]), at(2, 0.6), cooldown()] },
  { id: "threshold-30", category: "threshold", name: "Threshold 30", description: "Thirty unbroken minutes at FTP. Pace it evenly.", segments: [warmup(), at(30, 0.96), cooldown()] },
  { id: "threshold-6x5", category: "threshold", name: "Threshold 6 × 5", description: "Six 5-minute efforts at FTP with two minutes easy between.", segments: [warmup(), ...reps(6, [at(5, 1)], [easy(2)]), at(5, 0.6), cooldown()] },
  {
    id: "threshold-surges",
    category: "threshold",
    name: "Threshold with surges",
    description: "Three 10-minute efforts at FTP with a 10-second surge every two minutes.",
    segments: [warmup(), ...reps(3, withBursts(10, 0.97, 120, 10, 1.5), [easy(5)]), at(5, 0.6), cooldown()],
  },
  {
    id: "threshold-builders",
    category: "threshold",
    name: "Threshold builders",
    description: "Three 10-minute efforts that start at FTP and finish just above it.",
    segments: [warmup(), ...reps(3, [at(4, 0.95), at(3, 1), at(3, 1.05)], [easy(5)]), at(5, 0.6), cooldown()],
  },
  {
    id: "threshold-kickers",
    category: "threshold",
    name: "Threshold kickers",
    description: "Four 8-minute efforts at FTP that each finish with 30 seconds hard.",
    segments: [warmup(), ...reps(4, [sec(450, 0.97), sec(30, 1.25)], [easy(4)]), at(1, 0.6), cooldown()],
  },
  {
    id: "threshold-overunder-long",
    category: "threshold",
    name: "Long over-unders",
    description: "Two 18-minute blocks: two minutes just under FTP, one minute over, six times.",
    segments: [warmup(), ...reps(2, reps(6, [at(2, 0.95), at(1, 1.05)]), [easy(6)]), at(3, 0.6), cooldown()],
  },
  { id: "threshold-6x6", category: "threshold", name: "Threshold 6 × 6", description: "Six 6-minute efforts at FTP with three minutes easy between.", segments: [warmup(), ...reps(6, [at(6, 1)], [easy(3)]), at(4, 0.6), cooldown()] },
  {
    id: "threshold-then-sweetspot",
    category: "threshold",
    name: "Threshold then sweet spot",
    description: "Two 15-minute efforts at FTP, then 20 minutes of sweet spot to finish the job.",
    segments: [warmup(), at(15, 0.98), easy(5), at(15, 0.98), easy(5), at(20, 0.88), cooldown()],
  },
  { id: "threshold-4x10", category: "threshold", name: "Threshold 4 × 10", description: "Four 10-minute efforts at FTP.", segments: [warmup(), ...reps(4, [at(10, 0.98)], [easy(5)]), cooldown()] },
  { id: "threshold-40", category: "threshold", name: "Threshold 40", description: "Forty unbroken minutes at the bottom of threshold. Tough and steady.", segments: [warmup(), at(40, 0.95), cooldown()] },
  { id: "threshold-2x25", category: "threshold", name: "Threshold 2 × 25", description: "Two 25-minute efforts at FTP. For riders with a deep base.", segments: [warmup(), ...reps(2, [at(25, 0.96)], [easy(8)]), at(2, 0.6), cooldown()] },
  { id: "threshold-3x20", category: "threshold", name: "Threshold 3 × 20", description: "An hour at FTP in three blocks. One of the hardest workouts here.", segments: [warmup(), ...reps(3, [at(20, 0.96)], [easy(5)]), at(5, 0.6), cooldown()] },

  // VO2 max.
  { id: "vo2-6x2", category: "vo2max", name: "VO2 max 6 × 2", description: "Six 2-minute efforts well above FTP, with equal rest.", segments: [warmup(), ...reps(6, [at(2, 1.18)], [at(2, 0.5)]), at(8, 0.6), cooldown()] },
  { id: "vo2-6x1", category: "vo2max", name: "VO2 max 6 × 1", description: "Six hard minutes, each followed by one easy. Half an hour.", segments: [warmup(), ...reps(6, [at(1, 1.2), at(1, 0.5)]), cooldown(8)] },
  {
    id: "vo2-30-30",
    category: "vo2max",
    name: "30/30s",
    description: "Two sets of ten: 30 seconds hard, 30 seconds easy.",
    segments: [warmup(), ...reps(2, reps(10, [sec(30, 1.2), sec(30, 0.5)]), [easy(5)]), at(10, 0.6), cooldown()],
    level: 3,
  },
  { id: "vo2-5x3", category: "vo2max", name: "VO2 max 5 × 3", description: "Five 3-minute efforts with three minutes easy between.", segments: [warmup(), ...reps(5, [at(3, 1.15)], [at(3, 0.5)]), at(18, 0.6), cooldown()] },
  { id: "vo2-4x4", category: "vo2max", name: "VO2 max 4 × 4", description: "Four 4-minute efforts with four minutes easy between.", segments: [warmup(), ...reps(4, [at(4, 1.13)], [at(4, 0.5)]), at(17, 0.6), cooldown()] },
  {
    id: "vo2-40-20",
    category: "vo2max",
    name: "40/20s",
    description: "Three sets of eight: 40 seconds hard, 20 seconds easy.",
    segments: [warmup(), ...reps(3, reps(8, [sec(40, 1.2), sec(20, 0.5)]), [easy(5)]), at(11, 0.6), cooldown()],
    level: 5.5,
  },
  {
    id: "vo2-pyramid",
    category: "vo2max",
    name: "VO2 max pyramid",
    description: "1, 2, 3, 4, 3, 2 and 1 minutes hard, each followed by as long easy.",
    segments: [warmup(), ...[1, 2, 3, 4, 3, 2, 1].flatMap((m, i, all) => [at(m, 1.15), ...(i < all.length - 1 ? [at(m, 0.5)] : [])]), at(14, 0.6), cooldown()],
  },
  { id: "vo2-5x5", category: "vo2max", name: "VO2 max 5 × 5", description: "Five 5-minute efforts. Long VO2 work for experienced riders.", segments: [warmup(), ...reps(5, [at(5, 1.08)], [at(5, 0.5)]), cooldown()], level: 8.5 },
  { id: "openers-45", category: "vo2max", name: "Race openers", description: "A short ride with three hard minutes to wake the legs a day or two before a race.", segments: [] },

  { id: "vo2-3x3", category: "vo2max", name: "VO2 max 3 × 3", description: "Three 3-minute efforts in half an hour. A first taste of VO2 work.", segments: [warmup(), ...reps(3, [at(3, 1.15)], [at(3, 0.5)]), cooldown()] },
  { id: "vo2-2x5", category: "vo2max", name: "VO2 max 2 × 5", description: "Two 5-minute efforts above FTP with five minutes easy between.", segments: [warmup(), ...reps(2, [at(5, 1.1)], [at(5, 0.5)]), cooldown()], level: 3 },
  { id: "vo2-5x2", category: "vo2max", name: "VO2 max 5 × 2", description: "Five 2-minute efforts with two minutes easy between.", segments: [warmup(), ...reps(5, [at(2, 1.18)], [at(2, 0.5)]), at(2, 0.6), cooldown()] },
  { id: "vo2-4x3", category: "vo2max", name: "VO2 max 4 × 3", description: "Four 3-minute efforts with three minutes easy between.", segments: [warmup(), ...reps(4, [at(3, 1.15)], [at(3, 0.5)]), at(4, 0.6), cooldown()] },
  {
    id: "vo2-minute-on-off",
    category: "vo2max",
    name: "Minute on, minute off",
    description: "Two sets of eight: one minute hard, one minute easy.",
    segments: [warmup(), ...reps(2, reps(8, [at(1, 1.2), at(1, 0.5)]), [easy(3)]), cooldown()],
    level: 4.5,
  },
  {
    id: "vo2-ladder",
    category: "vo2max",
    name: "VO2 max ladder",
    description: "Down a ladder of 5, 4, 3, 2 and 1 minutes, a little harder as each gets shorter.",
    segments: [warmup(), at(5, 1.1), at(4, 0.5), at(4, 1.12), at(3, 0.5), at(3, 1.15), at(2, 0.5), at(2, 1.18), at(1, 0.5), at(1, 1.2), at(5, 0.6), cooldown()],
  },
  {
    id: "vo2-climbs",
    category: "vo2max",
    name: "VO2 max climbs",
    description: "Five 3-minute efforts that build from just above FTP to hard, like a short, steepening climb.",
    segments: [warmup(), ...reps(5, [ramp(min(3), 1.06, 1.22)], [at(3, 0.5)]), at(3, 0.6), cooldown()],
  },
  {
    id: "vo2-30-30-x3",
    category: "vo2max",
    name: "30/30s, three sets",
    description: "Three sets of ten: 30 seconds hard, 30 seconds easy.",
    segments: [warmup(), ...reps(3, reps(10, [sec(30, 1.2), sec(30, 0.5)]), [easy(5)]), at(5, 0.6), cooldown()],
    level: 4.5,
  },
  {
    id: "vo2-hardstarts",
    category: "vo2max",
    name: "VO2 max hard starts",
    description: "Four 4-minute efforts that open with 30 seconds very hard, then hold VO2 pace.",
    segments: [warmup(), ...reps(4, [sec(30, 1.4), sec(210, 1.1)], [at(3, 0.5)]), cooldown()],
  },
  { id: "vo2-8x2", category: "vo2max", name: "VO2 max 8 × 2", description: "Eight 2-minute efforts with two minutes easy between.", segments: [warmup(), ...reps(8, [at(2, 1.18)], [at(2, 0.5)]), cooldown()] },
  {
    id: "vo2-long-ride",
    category: "vo2max",
    name: "VO2 max on a long ride",
    description: "Five 3-minute VO2 efforts early, then steady endurance for the rest of the ride.",
    segments: [warmup(), ...reps(5, [at(3, 1.15)], [at(3, 0.5)]), at(3, 0.55), at(45, 0.65), cooldown()],
  },
  {
    id: "vo2-30-15",
    category: "vo2max",
    name: "30/15s",
    description: "Three sets of twelve: 30 seconds hard, 15 seconds easy. The short rests make it bite.",
    segments: [warmup(), ...reps(3, reps(12, [sec(30, 1.2), sec(15, 0.5)]), [easy(5)]), at(3, 0.6), cooldown()],
    level: 6.5,
  },
  { id: "vo2-6x3", category: "vo2max", name: "VO2 max 6 × 3", description: "Six 3-minute efforts with three minutes easy between.", segments: [warmup(), ...reps(6, [at(3, 1.15)], [at(3, 0.5)]), at(2, 0.6), cooldown()] },
  { id: "vo2-3x6", category: "vo2max", name: "VO2 max 3 × 6", description: "Three long 6-minute efforts at the bottom of VO2 max.", segments: [warmup(), ...reps(3, [at(6, 1.07)], [at(6, 0.5)]), cooldown()], level: 7 },
  { id: "vo2-4x5", category: "vo2max", name: "VO2 max 4 × 5", description: "Four 5-minute efforts with five minutes easy between.", segments: [warmup(), ...reps(4, [at(5, 1.1)], [at(5, 0.5)]), at(5, 0.6), cooldown()] },
  { id: "vo2-6x4", category: "vo2max", name: "VO2 max 6 × 4", description: "Six 4-minute efforts. A big VO2 day for experienced riders.", segments: [warmup(), ...reps(6, [at(4, 1.12)], [at(4, 0.5)]), at(1, 0.6), cooldown()] },

  // Anaerobic.
  {
    id: "anaerobic-attacks",
    category: "anaerobic",
    name: "Attacks on tempo",
    description: "Three 8-minute tempo blocks with a 20-second attack every two minutes.",
    segments: [warmup(), ...reps(3, withBursts(8, 0.85, 120, 20, 1.6), [easy(5)]), at(11, 0.6), cooldown()],
    level: 3.5,
  },
  {
    id: "anaerobic-microbursts",
    category: "anaerobic",
    name: "Micro-bursts",
    description: "Three sets of ten: 15 seconds hard, 15 seconds easy.",
    segments: [warmup(), ...reps(3, reps(10, [sec(15, 1.5), sec(15, 0.5)]), [easy(5)]), at(20, 0.6), cooldown()],
    level: 4,
  },
  { id: "anaerobic-6x1", category: "anaerobic", name: "Anaerobic 6 × 1", description: "Six one-minute efforts far above FTP, with three minutes easy between.", segments: [warmup(), ...reps(6, [at(1, 1.3)], [at(3, 0.5)]), at(24, 0.6), cooldown()] },
  {
    id: "anaerobic-10x40s",
    category: "anaerobic",
    name: "Anaerobic 10 × 40 s",
    description: "Ten 40-second efforts with plenty of rest, for punchy climbs and attacks.",
    segments: [warmup(), ...reps(10, [sec(40, 1.4), sec(140, 0.5)]), at(15, 0.6), cooldown()],
  },

  { id: "anaerobic-express", category: "anaerobic", name: "Anaerobic express", description: "Six 30-second efforts in half an hour.", segments: [warmup(), ...reps(6, [sec(30, 1.5), sec(150, 0.5)]), cooldown(2)], level: 1 },
  { id: "anaerobic-4x45s", category: "anaerobic", name: "Anaerobic 4 × 45 s", description: "Four 45-second efforts with plenty of rest. Short and sharp.", segments: [warmup(), ...reps(4, [sec(45, 1.4), sec(195, 0.5)]), at(4, 0.6), cooldown()], level: 1.5 },
  { id: "anaerobic-8x30s", category: "anaerobic", name: "Anaerobic 8 × 30 s", description: "Eight 30-second efforts with two and a half minutes easy between.", segments: [warmup(), ...reps(8, [sec(30, 1.5), sec(150, 0.5)]), at(6, 0.6), cooldown()], level: 2 },
  { id: "anaerobic-6x45s", category: "anaerobic", name: "Anaerobic 6 × 45 s", description: "Six 45-second efforts, like a series of short, steep hills.", segments: [warmup(), ...reps(6, [sec(45, 1.4), sec(195, 0.5)]), at(6, 0.6), cooldown()], level: 2.5 },
  {
    id: "anaerobic-pyramid",
    category: "anaerobic",
    name: "Anaerobic pyramid",
    description: "Efforts of 15, 30, 45, 60, 45, 30 and 15 seconds, each with three minutes easy after.",
    segments: [warmup(), ...[15, 30, 45, 60, 45, 30, 15].flatMap((s) => [sec(s, s <= 30 ? 1.5 : 1.4), sec(180, 0.5)]), sec(60, 0.6), at(4, 0.6), cooldown()],
    level: 3.5,
  },
  { id: "anaerobic-5x1", category: "anaerobic", name: "Anaerobic 5 × 1", description: "Five one-minute efforts far above FTP with four minutes easy between.", segments: [warmup(), ...reps(5, [at(1, 1.3), at(4, 0.5)]), at(5, 0.6), cooldown()] },
  {
    id: "anaerobic-20-40",
    category: "anaerobic",
    name: "20/40s",
    description: "Three sets of eight: 20 seconds hard, 40 seconds easy.",
    segments: [warmup(), ...reps(3, reps(8, [sec(20, 1.35), sec(40, 0.5)]), [easy(5)]), at(1, 0.6), cooldown()],
    level: 4.5,
  },
  {
    id: "anaerobic-20-10",
    category: "anaerobic",
    name: "20/10s",
    description: "Two sets of eight: 20 seconds very hard, 10 seconds easy. Short and brutal.",
    segments: [warmup(), ...reps(2, reps(8, [sec(20, 1.5), sec(10, 0.5)]), [easy(5)]), at(2, 0.6), cooldown()],
    level: 5,
  },
  { id: "anaerobic-4x90s", category: "anaerobic", name: "Anaerobic 4 × 90 s", description: "Four 90-second efforts with four minutes easy between.", segments: [warmup(), ...reps(4, [sec(90, 1.25), at(4, 0.5)]), at(3, 0.6), cooldown()] },
  {
    id: "anaerobic-2x3",
    category: "anaerobic",
    name: "Anaerobic 2 × 3",
    description: "Two 3-minute efforts well above VO2 pace, with a long rest between.",
    segments: [warmup(), at(3, 1.25), at(8, 0.5), at(3, 1.25), at(6, 0.6), cooldown()],
  },
  { id: "anaerobic-3x2", category: "anaerobic", name: "Anaerobic 3 × 2", description: "Three 2-minute efforts with six minutes easy between.", segments: [warmup(), ...reps(3, [at(2, 1.25), at(6, 0.5)]), at(6, 0.6), cooldown()] },
  {
    id: "anaerobic-12x30s",
    category: "anaerobic",
    name: "Anaerobic 12 × 30 s",
    description: "Two sets of six 30-second efforts with 90 seconds easy between.",
    segments: [warmup(), ...reps(2, reps(6, [sec(30, 1.5), sec(90, 0.5)]), [easy(5)]), at(1, 0.6), cooldown()],
  },
  { id: "anaerobic-8x45s", category: "anaerobic", name: "Anaerobic 8 × 45 s", description: "Eight 45-second efforts with a little over three minutes easy between.", segments: [warmup(), ...reps(8, [sec(45, 1.35), sec(195, 0.5)]), at(3, 0.6), cooldown()] },
  {
    id: "anaerobic-long-ride",
    category: "anaerobic",
    name: "Long ride with hard minutes",
    description: "Ninety minutes of steady riding with six one-minute efforts far above FTP.",
    segments: [warmup(), at(10, 0.65), ...reps(6, [at(1, 1.3), at(9, 0.65)]), at(5, 0.65), cooldown()],
  },
  {
    id: "anaerobic-ladder",
    category: "anaerobic",
    name: "Anaerobic ladder",
    description: "Three rounds of 30, 60 and 90 seconds hard, with easy riding after each.",
    segments: [warmup(), ...reps(3, [sec(30, 1.5), sec(90, 0.5), sec(60, 1.35), sec(120, 0.5), sec(90, 1.25), sec(150, 0.5)], [easy(3)]), at(2, 0.6), cooldown()],
    level: 6.5,
  },
  {
    id: "anaerobic-3x3x40s",
    category: "anaerobic",
    name: "Anaerobic 3 × 3 × 40 s",
    description: "Three sets of three 40-second efforts with 80 seconds easy between, and about four minutes between sets.",
    segments: [warmup(), ...reps(3, [...reps(3, [sec(40, 1.4)], [sec(80, 0.5)]), sec(80, 0.5)], [easy(3)]), at(6, 0.6), cooldown()],
    level: 6,
  },
  {
    id: "anaerobic-bridge",
    category: "anaerobic",
    name: "Bridge-the-gap efforts",
    description: "Six times: a hard minute to close a gap, then two minutes of tempo to hold the wheel.",
    segments: [warmup(), ...reps(6, [at(1, 1.3), at(2, 0.8), at(2, 0.5)]), at(5, 0.6), cooldown()],
    level: 5,
  },
  {
    id: "anaerobic-30s-sets",
    category: "anaerobic",
    name: "30-second sets",
    description: "Three sets of five: 30 seconds very hard, 30 seconds easy.",
    segments: [warmup(), ...reps(3, reps(5, [sec(30, 1.5), sec(30, 0.5)]), [easy(5)]), at(5, 0.6), cooldown()],
    level: 6.5,
  },
  { id: "anaerobic-8x1", category: "anaerobic", name: "Anaerobic 8 × 1", description: "Eight one-minute efforts with three minutes easy between.", segments: [warmup(), ...reps(8, [at(1, 1.3), at(3, 0.5)]), at(3, 0.6), cooldown()] },
  {
    id: "anaerobic-2x5x1",
    category: "anaerobic",
    name: "Anaerobic 2 × 5 × 1",
    description: "Two sets of five one-minute efforts with two minutes easy between. For experienced riders.",
    segments: [warmup(), ...reps(2, reps(5, [at(1, 1.25), at(2, 0.5)]), [easy(6)]), at(4, 0.6), cooldown()],
  },
  {
    id: "anaerobic-2x4x1",
    category: "anaerobic",
    name: "Anaerobic 2 × 4 × 1",
    description: "Two sets of four one-minute efforts with two minutes easy between.",
    segments: [warmup(), ...reps(2, reps(4, [at(1, 1.3), at(2, 0.5)]), [easy(6)]), at(5, 0.6), cooldown()],
  },

  // Sprints: ridden all out, with ERG let go.
  {
    id: "sprints-8x10s",
    category: "sprints",
    zone: "anaerobic",
    name: "Sprints 8 × 10 s",
    description: "Eight 10-second sprints with two minutes easy between. Half an hour.",
    segments: [warmup(8), ...reps(8, [sprint(10, 2), sec(110, 0.55)]), cooldown(6)],
    level: 1,
  },
  {
    id: "sprints-10x10s",
    category: "sprints",
    zone: "anaerobic",
    name: "Short sprints 10 × 10 s",
    description: "Ten 10-second sprints with nearly three minutes easy between. Quality over fatigue.",
    segments: [warmup(), at(5, 0.65), ...reps(10, [sprint(10, 2), sec(170, 0.55)]), at(10, 0.6), cooldown()],
    level: 1.5,
  },
  {
    id: "sprints-8x15s",
    category: "sprints",
    zone: "anaerobic",
    name: "Sprints 8 × 15 s",
    description: "Eight 15-second all-out sprints with nearly five minutes of easy riding between.",
    segments: [warmup(), ...reps(8, [sprint(15, 2), sec(285, 0.55)]), at(5, 0.6), cooldown()],
    level: 2,
  },
  {
    id: "sprints-6x20s",
    category: "sprints",
    zone: "anaerobic",
    name: "Sprints 6 × 20 s",
    description: "Six longer sprints, held to the line, with five minutes easy between.",
    segments: [warmup(), ...reps(6, [sprint(20, 1.9), sec(280, 0.55)]), at(10, 0.6), cooldown()],
    level: 3,
  },
  {
    id: "sprints-leadout",
    category: "sprints",
    zone: "anaerobic",
    name: "Lead-out sprints",
    description: "Five race finishes: 45 seconds winding up, then a 15-second sprint.",
    segments: [warmup(), ...reps(5, [sec(45, 1.1), sprint(15, 1.9)], [at(5, 0.55)]), at(10, 0.6), cooldown()],
    level: 4,
  },

  {
    id: "sprints-quick-25",
    category: "sprints",
    zone: "anaerobic",
    name: "Quick sprints",
    description: "Four 10-second sprints in 25 minutes.",
    segments: [warmup(8), ...reps(4, [sprint(10, 2), sec(110, 0.55)]), at(4, 0.6), cooldown()],
    level: 1,
  },
  {
    id: "sprints-primer-30",
    category: "sprints",
    zone: "anaerobic",
    name: "Sprint primer",
    description: "Three 10-second sprints with five minutes easy between: a small dose of top-end speed.",
    segments: [warmup(), ...reps(3, [sprint(10, 2), sec(290, 0.55)]), cooldown()],
    level: 1,
  },
  {
    id: "sprints-peak-5x8s",
    category: "sprints",
    zone: "anaerobic",
    name: "Peak power sprints",
    description: "Five 8-second sprints with eight minutes easy between, so every one is fresh.",
    segments: [warmup(), ...reps(5, [sprint(8, 2.2), sec(472, 0.55)]), cooldown()],
    level: 1.5,
  },
  {
    id: "sprints-jumps-10x6s",
    category: "sprints",
    zone: "anaerobic",
    name: "Sprint jumps",
    description: "Ten 6-second jumps: explode out of the saddle, then sit and spin easy.",
    segments: [warmup(), ...reps(10, [sprint(6, 2.2), sec(114, 0.55)]), cooldown()],
    level: 1.5,
  },
  {
    id: "sprints-spinouts",
    category: "sprints",
    zone: "anaerobic",
    name: "Spin-out sprints",
    description: "Eight 10-second sprints in an easy gear: chase the highest cadence you can hold smoothly.",
    segments: [warmup(), ...reps(8, [sprint(10, 1.3), sec(110, 0.55)]), at(4, 0.6), cooldown()],
    level: 1.5,
  },
  {
    id: "sprints-seated-8x12s",
    category: "sprints",
    zone: "anaerobic",
    name: "Seated sprints",
    description: "Eight 12-second sprints, staying in the saddle the whole way.",
    segments: [warmup(), ...reps(8, [sprint(12, 1.9), sec(228, 0.55)]), at(3, 0.6), cooldown()],
    level: 2,
  },
  {
    id: "sprints-standing-starts",
    category: "sprints",
    zone: "anaerobic",
    name: "Standing-start sprints",
    description: "Six 12-second sprints from a slow roll in a big gear. Big force, low cadence.",
    segments: [warmup(), ...reps(6, [sprint(12, 2.2), sec(288, 0.55)]), cooldown()],
    level: 2.5,
  },
  {
    id: "sprints-12x10s",
    category: "sprints",
    zone: "anaerobic",
    name: "Sprints 12 × 10 s",
    description: "Twelve 10-second sprints with nearly three minutes easy between.",
    segments: [warmup(), ...reps(12, [sprint(10, 2), sec(170, 0.55)]), at(4, 0.6), cooldown()],
    level: 2.5,
  },
  {
    id: "sprints-from-tempo",
    category: "sprints",
    zone: "anaerobic",
    name: "Sprints from tempo",
    description: "Six times: two minutes of tempo, then jump into a 10-second sprint.",
    segments: [warmup(), ...reps(6, [at(2, 0.85), sprint(10, 2), sec(170, 0.55)]), cooldown()],
    level: 3,
  },
  {
    id: "sprints-10x15s",
    category: "sprints",
    zone: "anaerobic",
    name: "Sprints 10 × 15 s",
    description: "Ten 15-second sprints with nearly four minutes easy between.",
    segments: [warmup(), ...reps(10, [sprint(15, 2), sec(225, 0.55)]), at(5, 0.6), cooldown()],
    level: 3,
  },
  {
    id: "sprints-6x25s",
    category: "sprints",
    zone: "anaerobic",
    name: "Sprints 6 × 25 s",
    description: "Six long sprints, held all the way to the line.",
    segments: [warmup(), ...reps(6, [sprint(25, 1.8), sec(275, 0.55)]), cooldown()],
    level: 3.5,
  },
  {
    id: "sprints-long-5x30s",
    category: "sprints",
    zone: "anaerobic",
    name: "Long sprints",
    description: "Five 30-second all-out sprints with five and a half minutes easy between.",
    segments: [warmup(), ...reps(5, [sprint(30, 1.7), sec(330, 0.55)]), cooldown()],
    level: 3.5,
  },
  {
    id: "sprints-ladder",
    category: "sprints",
    zone: "anaerobic",
    name: "Sprint ladder",
    description: "Sprints of 10, 15, 20, 25 and 30 seconds, with five minutes easy after each.",
    segments: [warmup(), ...[10, 15, 20, 25, 30].flatMap((s) => [sprint(s, 1.9), sec(300 - s, 0.55)]), at(5, 0.6), cooldown()],
    level: 3.5,
  },
  {
    id: "sprints-surge",
    category: "sprints",
    zone: "anaerobic",
    name: "Surge and sprint",
    description: "Five times: a 30-second surge, then straight into a 10-second sprint.",
    segments: [warmup(), ...reps(5, [sec(30, 1.2), sprint(10, 2), sec(260, 0.55)]), at(5, 0.6), cooldown()],
    level: 3.5,
  },
  {
    id: "sprints-double",
    category: "sprints",
    zone: "anaerobic",
    name: "Double sprints",
    description: "Four pairs of 10-second sprints 50 seconds apart, like a counter-attack.",
    segments: [warmup(), ...reps(4, [sprint(10, 2), sec(50, 0.55), sprint(10, 2), sec(290, 0.55)]), at(6, 0.6), cooldown()],
    level: 3.5,
  },
  {
    id: "sprints-sets-3x4",
    category: "sprints",
    zone: "anaerobic",
    name: "Sprint sets",
    description: "Three sets of four 10-second sprints, two minutes apart, with five minutes easy between sets.",
    segments: [warmup(), ...reps(3, reps(4, [sprint(10, 2), sec(110, 0.55)]), [easy(5)]), at(1, 0.6), cooldown()],
    level: 4,
  },
  {
    id: "sprints-long-windup",
    category: "sprints",
    zone: "anaerobic",
    name: "Long wind-up sprints",
    description: "Four race finishes: three minutes building speed, then a 15-second sprint.",
    segments: [warmup(), ...reps(4, [ramp(min(3), 0.85, 1.15), sprint(15, 1.9), sec(285, 0.55)]), at(3, 0.6), cooldown()],
    level: 4,
  },
  {
    id: "sprints-endurance-90",
    category: "sprints",
    zone: "anaerobic",
    name: "Sprint endurance ride",
    description: "Ninety minutes of steady riding with a 12-second sprint every seven minutes.",
    segments: [warmup(), ...reps(10, [sprint(12, 1.9), sec(408, 0.62)]), at(5, 0.6), cooldown()],
    level: 4,
  },
  {
    id: "sprints-triples",
    category: "sprints",
    zone: "anaerobic",
    name: "Sprint triples",
    description: "Three sets of three 10-second sprints 30 seconds apart. Repeat sprints on little rest.",
    segments: [warmup(), ...reps(3, [sprint(10, 1.9), sec(30, 0.5), sprint(10, 1.9), sec(30, 0.5), sprint(10, 1.9), sec(330, 0.55)]), at(4, 0.6), cooldown()],
    level: 4.5,
  },
  {
    id: "sprints-when-tired",
    category: "sprints",
    zone: "anaerobic",
    name: "Sprints when tired",
    description: "Thirty minutes of brisk riding, then five sprints, as at the end of a race.",
    segments: [warmup(), at(30, 0.75), ...reps(5, [sprint(12, 1.9), sec(168, 0.55)]), cooldown()],
    level: 4.5,
  },

  // Tests.
  { id: "test-ramp", category: "tests", name: "Ramp test", description: "One-minute steps that get harder until you can't hold them. Sets FTP from your best minute.", segments: [] },
  {
    id: "test-20min",
    category: "tests",
    zone: "threshold",
    name: TWENTY_MINUTE_TEST_NAME,
    description: "Warm up, open the legs, then ride 20 minutes as hard as you can hold. Sets FTP to 95% of it.",
    segments: [
      warmup(),
      ...reps(3, [at(1, 1)], [at(1, 0.55)]),
      at(1, 0.55),
      at(5, 1.05),
      at(9, 0.5),
      { kind: "steady", duration: min(20), target: 1.05, allOut: true },
      ramp(min(10), 0.6, 0.4),
    ],
    level: 1,
  },
];

/** The library's 20-minute test, unedited. */
export const isTwentyMinuteTest = (workout: Workout) => workout.name === TWENTY_MINUTE_TEST_NAME;

function toLibrary(entry: Entry): LibraryWorkout {
  // The engine's own sessions where they exist, so the ramp test still sets FTP and openers match the plan's.
  const built = entry.id === "test-ramp" ? rampTest() : entry.id === "openers-45" ? openers(2700) : null;
  const zone: Zone = built ? built.zone : (entry.zone ?? (entry.category as Zone));
  // Tests keep their own warm-up; every other workout above endurance opens the legs in it.
  const style = entry.category === "tests" ? null : openerStyle(zone);
  const workout: Workout = built ? built.workout : { name: entry.name, segments: alignRamps(withOpeners(entry.segments, style)) };
  const level = built ? built.level : (entry.level ?? levelFor(zone, workout) ?? 1);
  // Worked out the first time it's read: building all 202 workouts' stress at startup held up the first screen.
  let stress: number | undefined;
  return {
    id: entry.id,
    category: entry.category,
    zone,
    level,
    description: entry.description,
    workout,
    duration: workoutDuration(workout),
    get stress() {
      return (stress ??= Math.round(plannedStress(workout) * 10) / 10);
    },
  };
}

export const WORKOUT_LIBRARY: LibraryWorkout[] = ENTRIES.map(toLibrary);

export const libraryWorkout = (id: string | null | undefined): LibraryWorkout | null => (id ? (WORKOUT_LIBRARY.find((w) => w.id === id) ?? null) : null);

/** A library workout (or one of My workouts) as a session to ride or schedule. */
export function librarySession(entry: LibraryWorkout): Session {
  const base = { zone: entry.zone, level: entry.level, workout: entry.workout, duration: entry.duration, stress: entry.stress };
  return entry.custom ? { ...base, custom: entry.id } : { ...base, library: entry.id };
}

/** Where each zone's band of targets starts (fractions of FTP); recovery is everything below endurance. Anaerobic starts above 120% so 30/30s there read as VO2 max. */
const BANDS: [Zone, number][] = [
  ["anaerobic", 1.25],
  ["vo2max", 1.06],
  ["threshold", 0.95],
  ["sweetSpot", 0.86],
  ["tempo", 0.76],
  ["endurance", 0.55],
  ["recovery", 0],
];
/** Below this share of a mid-level workout's work, efforts don't make an interval workout of it. */
const MIN_WORK_SHARE = 0.25;

const bandOf = (target: number): Zone => BANDS.find(([, from]) => target >= from - 1e-9)![0];

/**
 * The zone a workout trains, from its work (time at tempo or above): the band its middle second of
 * work falls in (so short surges in a sweet spot workout, or the overs of over-unders, don't move it),
 * provided it holds at least a quarter of a mid-level workout's work in that zone (level 5 in
 * WORK_MINUTES); else endurance when at least half its time is at endurance pace or above, else
 * recovery. Free-ride time counts for nothing; a workout that's mostly free ride has no zone (null).
 */
export function zoneFor(workout: Workout): Zone | null {
  const work: { target: number; duration: number }[] = [];
  let total = 0;
  let structured = 0;
  let aerobic = 0;
  for (const s of workout.segments) {
    total += s.duration;
    if (s.kind === "freeRide") continue;
    structured += s.duration;
    const target = s.kind === "steady" ? s.target : (s.from + s.to) / 2;
    if (target >= 0.55 - 1e-9) aerobic += s.duration;
    if (target >= 0.76 - 1e-9) work.push({ target, duration: s.duration });
  }
  if (total <= 0 || structured < total / 2) return null;
  const workSeconds = work.reduce((sum, w) => sum + w.duration, 0);
  if (workSeconds > 0) {
    work.sort((a, b) => a.target - b.target);
    let seen = 0;
    const middle = work.find((w) => (seen += w.duration) >= workSeconds / 2)!;
    const zone = bandOf(middle.target);
    const typical = WORK_MINUTES[zone]?.(5);
    if (typical && workSeconds >= MIN_WORK_SHARE * typical * 60) return zone;
  }
  return aerobic >= total / 2 ? "endurance" : "recovery";
}

/** Endurance levels go by length, as the starter library's do: about 3.5 for an hour, 5 for two, 7 for three. */
const enduranceLevel = (seconds: number) => Math.min(MAX_LEVEL, Math.max(MIN_LEVEL, Math.round((1.5 + seconds / 1920) * 2) / 2));

/** One of My workouts as the plan and coach see it: its zone and level worked out from its intervals. Null when it has no zone. */
export function customLibraryWorkout(id: string, workout: Workout): LibraryWorkout | null {
  const zone = zoneFor(workout);
  if (!zone) return null;
  const duration = workoutDuration(workout);
  const level = zone === "recovery" ? 1 : zone === "endurance" ? enduranceLevel(duration) : (levelFor(zone, workout) ?? 1);
  return {
    id,
    custom: true,
    category: zone,
    zone,
    level,
    description: "One of your workouts.",
    workout,
    duration,
    stress: Math.round(plannedStress(workout) * 10) / 10,
  };
}

/** A workout from a favorite-style key (`library:<id>` or `custom:<id>`), with My workouts given. Null when it's gone. */
export function workoutByKey(key: string, customs: readonly { id: string; workout: Workout }[]): LibraryWorkout | null {
  if (key.startsWith("library:")) return libraryWorkout(key.slice(8));
  if (key.startsWith("custom:")) {
    const found = customs.find((c) => c.id === key.slice(7));
    return found ? customLibraryWorkout(found.id, found.workout) : null;
  }
  return null;
}

/** The key a library workout or one of My workouts is stored and named by. */
export const keyOf = (entry: Pick<LibraryWorkout, "id" | "custom">) => (entry.custom ? customKey(entry.id) : libraryKey(entry.id));

/** Favorite workouts the plan and coach can use: starter ones and My workouts, newest favorite first. */
export function favoriteWorkouts(keys: Iterable<string>, customs: readonly { id: string; workout: Workout }[]): LibraryWorkout[] {
  return [...keys].flatMap((k) => workoutByKey(k, customs) ?? []);
}

/** How close to its slot a library workout must run for the plan to use it: within this many seconds under, never over. */
const FIT_UNDER_SECONDS = 15 * 60;
/** And how far from the planned level. */
const FIT_LEVELS = 1;

/** Whether a library workout (or one of My workouts) can stand in for a session: see `libraryFits`. */
export const fitsSlot = (w: LibraryWorkout, zone: Zone, level: number, seconds: number) =>
  w.category !== "tests" &&
  !(w.id === "openers-45" && !w.custom) &&
  w.zone === zone &&
  w.duration <= seconds + 1e-9 &&
  w.duration >= seconds - FIT_UNDER_SECONDS &&
  Math.abs(w.level - level) <= FIT_LEVELS;

/**
 * Library workouts that could stand in for a session the plan built: same zone (tests and openers
 * never), no longer than the slot and at most 15 minutes shorter, within a level of it. `pool` is
 * starter ids or workouts (favorites, My workouts included); the whole starter library when left out.
 */
export function libraryFits(zone: Zone, level: number, seconds: number, pool?: Iterable<string | LibraryWorkout>): LibraryWorkout[] {
  const workouts = pool ? [...pool].flatMap((w) => (typeof w === "string" ? (libraryWorkout(w) ?? []) : w)) : WORKOUT_LIBRARY;
  return workouts.filter((w) => fitsSlot(w, zone, level, seconds));
}

/** Favorites are stored as keys: a library workout or one of My workouts. */
export const libraryKey = (id: string) => `library:${id}`;
export const customKey = (id: string) => `custom:${id}`;

/** Library ids among favorite keys. */
export const favoriteLibraryIds = (keys: Iterable<string>): string[] => [...keys].flatMap((k) => (k.startsWith("library:") && libraryWorkout(k.slice(8)) ? [k.slice(8)] : []));
