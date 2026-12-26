// Replays "FTP from rides" (web/lib/engine/ftp-rides.ts) over a Lactic database, read-only, to see how
// it would have done. Prints totals and per-check estimates, no ride names. From app/:
//   npx esbuild scripts/ftp-backtest.ts --bundle --platform=node --format=esm --outfile=/tmp/ftp-backtest.mjs
//   node /tmp/ftp-backtest.mjs <path to the .db>
//
// Two parts. "Replay" runs a check every 28 days at the FTP on record. "Held out" is the test that
// matters: from one all-out 20 minutes, carry FTP forward by heart rate alone to the next one at least
// five weeks later, and compare with what that effort says.

import { DatabaseSync } from "node:sqlite";
import { scoreExecution } from "../web/lib/engine/execution";
import { ftpOn, localDate, type FtpChange } from "../web/lib/engine/activity";
import { estimateFtp } from "../web/lib/engine/ftp";
import { allOutSign, heartRateSign, isHardWorkout, readFtp, steadyBlocks, STEADY_RULE, type SteadyRule, type HardSession, type RideChannels } from "../web/lib/engine/ftp-rides";
import { addDays } from "../web/lib/engine/pmc";
import { mergeCurves, type PowerCurve } from "../web/lib/engine/power";
import type { RideInterval } from "../web/lib/engine/ride-detail";
import type { Workout } from "../web/lib/engine/workout";

const db = new DatabaseSync(process.argv[2], { readOnly: true });
const all = (sql: string) => db.prepare(sql).all() as Record<string, unknown>[];
const json = <T>(v: unknown): T | null => (typeof v === "string" ? (JSON.parse(v) as T) : null);

const settings = all("SELECT ftp_watts, threshold_hr, max_hr, timezone FROM athlete_settings")[0] as { ftp_watts: number; threshold_hr: number | null; max_hr: number | null; timezone: string };
// A threshold HR given after the file stands in for one that isn't set, so all-out efforts can be found.
const thresholdHr = settings.threshold_hr ?? (process.argv[3] ? Number(process.argv[3]) : null);
const history: FtpChange[] = all("SELECT effective_date, watts, method FROM ftp_history ORDER BY effective_date").map((h) => ({ effectiveDate: String(h.effective_date), watts: Number(h.watts), method: String(h.method) }));
const rides = all(
  `SELECT a.id, a.started_at, a.power_curve, a.source, s.workout, s.intervals, s.step_seconds, s.watts, s.heart_rate, f.difficulty, f.rpe
   FROM activities a JOIN activity_streams s ON s.activity_id = a.id LEFT JOIN ride_feedback f ON f.activity_id = a.id
   WHERE a.sport = 'ride' AND a.duplicate_of IS NULL AND s.watts IS NOT NULL ORDER BY a.started_at`,
).map((r) => ({
  date: localDate(new Date(String(r.started_at)), settings.timezone),
  curve: json<PowerCurve>(r.power_curve),
  ride: { step: Number(r.step_seconds), watts: json<number[]>(r.watts), heartRate: json<number[]>(r.heart_rate) } satisfies RideChannels,
  source: String(r.source),
  hard: r.workout ? isHardWorkout(json<Workout>(r.workout)!) : null,
  session: { score: r.workout && r.intervals ? (scoreExecution(json<Workout>(r.workout)!, json<RideInterval[]>(r.intervals)!)?.score ?? null) : null, difficulty: r.difficulty ?? null, rpe: r.rpe === null ? null : Number(r.rpe) } as Omit<HardSession, "date">,
}));
const last = rides[rides.length - 1].date;
/** Hard sessions as the app counts them: workouts ridden in Lactic, easy ones left out. */
const sessions = rides.filter((r) => r.hard).map((r) => ({ date: r.date, ...r.session }));
const w = (n: number | null | undefined) => (n === null || n === undefined ? "-" : String(Math.round(n)));
const within = (from: string, to: string) => rides.filter((r) => r.date >= from && r.date <= to);
const floorOf = (rs: typeof rides) => {
  const curves = rs.flatMap((r) => (r.curve ? [r.curve] : []));
  return curves.length ? (estimateFtp(mergeCurves(...curves))?.watts ?? null) : null;
};
console.log(`rides with power ${rides.length}, with heart rate ${rides.filter((r) => r.ride.heartRate).length}, ${rides[0].date} to ${last}; FTP ${settings.ftp_watts}, threshold HR ${settings.threshold_hr} (using ${thresholdHr}), max ${settings.max_hr}`);
console.log("FTP history", JSON.stringify(history));

console.log("\nTODAY, with the history on record");
const base = readFtp({ today: last, ftp: settings.ftp_watts, history, thresholdHr, rides, sessions, floor: floorOf(within(addDays(last, -28), last)), easing: false });
console.log(JSON.stringify(base, null, 1));

console.log("\nREPLAY every 28 days, as if FTP was last set 28 days before\ndate       ftp  status     watts  hr±err   bpm   workout allout  floor");
for (let day = last; day > addDays(rides[0].date, 60); day = addDays(day, -28)) {
  const ftp = ftpOn(day, history, settings.ftp_watts)!;
  const r = readFtp({ today: day, ftp, history: [{ effectiveDate: addDays(day, -28), watts: ftp }], thresholdHr, rides, sessions, floor: floorOf(within(addDays(day, -28), day)), easing: false });
  const h = r.signs.heartRate;
  console.log(`${day} ${ftp} ${(r.wait ?? r.status).padEnd(10)} ${w(r.watts).padStart(5)}  ${`${w(h?.watts)}±${w(h?.error)}`.padEnd(8)} ${h ? h.change.toFixed(1).padStart(5) : "    -"} ${w(r.signs.workouts?.watts).padStart(7)} ${w(r.signs.allOut?.watts).padStart(6)} ${w(r.signs.floor).padStart(6)}`);
}

console.log("\nHELD OUT: FTP carried by heart rate from one all-out 20 minutes to the next\nfrom       watts  to         actual  predicted  no change  days");
const efforts: { date: string; watts: number }[] = [];
for (let day = rides[0].date; day <= last; day = addDays(day, 28)) {
  const sign = allOutSign(within(day, addDays(day, 27)), thresholdHr);
  if (sign) efforts.push({ date: sign.date, watts: sign.watts });
}
const errors: number[] = [];
const still: number[] = [];
efforts.forEach((a, i) => {
  const b = efforts.slice(i + 1).find((e) => e.date >= addDays(a.date, 35));
  if (!b) return;
  const blocks = (date: string) => within(addDays(date, -14), addDays(date, 14)).flatMap((r) => steadyBlocks(r.date, r.ride, a.watts));
  const sign = heartRateSign(blocks(a.date), blocks(b.date), a.watts);
  console.log(`${a.date} ${w(a.watts).padStart(5)}  ${b.date} ${w(b.watts).padStart(6)}  ${w(sign?.watts).padStart(9)}  ${w(a.watts).padStart(9)}  ${sign ? sign.days.join("/") : "-"}`);
  if (sign) {
    errors.push(Math.abs(sign.watts / b.watts - 1));
    still.push(Math.abs(a.watts / b.watts - 1));
  }
});
const pct = (xs: number[]) => (xs.length ? `${((100 * xs.reduce((x, y) => x + y, 0)) / xs.length).toFixed(1)}%` : "-");
console.log(`pairs ${errors.length}; mean error predicted ${pct(errors)}, assuming no change ${pct(still)}`);

// Why heart rate has no reading: how many rides and days each rule leaves, and how far a day's heart rate
// strays from the line (bpm). A looser rule is only better if it finds more days without straying further.
console.log("\nSTEADY BLOCKS by rule: rides with one, windows of the replay with a heart rate sign, spread");
const rules: Record<string, Partial<SteadyRule>> = {
  "as built": {}, "any start": { latest: 1e9 }, "8 min 10%": { share: 0.1 }, "8 min 15%": { share: 0.15 }, "8 min 25%": { share: 0.25 },
  "6 min 6%": { from: 180, to: 360 }, "6 min 10%": { from: 180, to: 360, share: 0.1 }, "6 min 15%": { from: 180, to: 360, share: 0.15 }, "5 min 10%": { from: 150, to: 300, share: 0.1 },
};
const windows: string[] = [];
for (let day = last; day > addDays(rides[0].date, 60); day = addDays(day, -28)) windows.push(day);
for (const [name, change] of Object.entries(rules)) {
  const rule = { ...STEADY_RULE, ...change };
  const found = new Map(rides.map((r) => [r, steadyBlocks(r.date, r.ride, settings.ftp_watts, rule)]));
  const pick = (from: string, to: string) => within(from, to).flatMap((r) => found.get(r)!);
  const reads = windows.map((day) => ({ day, before: pick(addDays(day, -49), addDays(day, -22)), now: pick(addDays(day, -21), day) }));
  const signs = reads.map((x) => heartRateSign(x.before, x.now, settings.ftp_watts));
  // Residual spread of a day's heart rate around a line of 85 bpm per FTP, inside each window.
  const strays = reads.flatMap(({ now }) => {
    const days = [...new Set(now.map((b) => b.date))].map((d) => now.filter((b) => b.date === d));
    if (days.length < 3) return [];
    const level = days.map((bs) => bs.reduce((t, b) => t + b.heartRate - (85 * b.power) / settings.ftp_watts, 0) / bs.length);
    const mean = level.reduce((a, b) => a + b, 0) / level.length;
    return level.map((l) => ((l - mean) ** 2 * level.length) / (level.length - 1));
  });
  const spread = strays.length ? Math.sqrt(strays.reduce((a, b) => a + b, 0) / strays.length).toFixed(1) : "-";
  const moves = signs.flatMap((s) => (s ? [Math.abs(s.watts / settings.ftp_watts - 1)] : []));
  console.log(`${name.padEnd(10)} rides ${String([...found.values()].filter((b) => b.length).length).padStart(3)}  signs ${String(moves.length).padStart(2)}/${windows.length}  spread ${spread}  mean move ${pct(moves)}`);
}

console.log("\nPER WINDOW: rides before/now, days with a block before/now, mean power of each (% FTP), hard workouts, rated");
for (const day of windows) {
  const part = (from: string, to: string) => {
    const rs = within(from, to);
    const blocks = rs.flatMap((r) => steadyBlocks(r.date, r.ride, settings.ftp_watts));
    return { rides: rs.length, days: new Set(blocks.map((b) => b.date)).size, power: blocks.length ? Math.round((100 * blocks.reduce((t, b) => t + b.power, 0)) / blocks.length / settings.ftp_watts) : null };
  };
  const a = part(addDays(day, -49), addDays(day, -22));
  const b = part(addDays(day, -21), day);
  const hard = sessions.filter((s) => s.date > addDays(day, -22) && s.date <= day);
  console.log(`${day}  rides ${a.rides}/${b.rides}  days ${a.days}/${b.days}  power ${a.power ?? "-"}/${b.power ?? "-"}  hard ${hard.length} rated ${hard.filter((s) => s.rpe !== null || s.difficulty).length}`);
}
const tally = (xs: string[]) => JSON.stringify(xs.reduce<Record<string, number>>((t, x) => ({ ...t, [x]: (t[x] ?? 0) + 1 }), {}));
console.log("sources", tally(rides.map((r) => r.source)), "| workouts", tally(rides.map((r) => (r.hard === null ? "none stored" : r.hard ? "hard" : "easy"))), "| first stored workout", rides.find((r) => r.hard !== null)?.date ?? "-");

// Each ride's longest stretch within 6% and 15%, and whether power or heart rate rules it out.
console.log("longest steady stretch, minutes, share of rides:", JSON.stringify(Object.fromEntries([0.06, 0.15].map((share) => {
  const longest = rides.map((r) => {
    const watts = r.ride.watts!;
    const n = Math.max(1, Math.round(30 / r.ride.step));
    const p = Array.from({ length: Math.floor(watts.length / n) }, (_, i) => watts.slice(i * n, i * n + n).reduce((a, b) => a + (b ?? 0), 0) / n);
    let best = 0;
    for (let i = 0; i < p.length; i++) {
      if (p[i] < 0.5 * settings.ftp_watts) continue;
      let k = i;
      while (k < p.length && Math.abs(p[k] - p[i]) <= share * p[i]) k++;
      best = Math.max(best, (k - i) / 2);
    }
    return best;
  });
  return [`${share * 100}%`, Object.fromEntries([3, 5, 8, 12].map((m) => [`${m}+`, `${Math.round((100 * longest.filter((l) => l >= m).length) / longest.length)}%`]))];
}))));
