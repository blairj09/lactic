// Replays "FTP from rides" (web/lib/engine/ftp-rides.ts) over a Lactic database, read-only, to see how
// it would have done. Prints totals and per-check estimates, no ride names. From app/:
//   npx esbuild scripts/ftp-backtest.ts --bundle --platform=node --format=esm --outfile=/tmp/ftp-backtest.mjs
//   node /tmp/ftp-backtest.mjs <path to the .db>
//
// Two parts. "Replay" runs a check every 28 days at the FTP on record. "Held out" is the test that
// matters: from one all-out 20 minutes, carry FTP forward by heart rate alone to the next one at least
// five weeks later, and compare with what that effort says.

import { DatabaseSync } from "node:sqlite";
import { ftpOn, localDate, type FtpChange } from "../web/lib/engine/activity";
import { estimateFtp } from "../web/lib/engine/ftp";
import { allOutSign, heartRateSign, readFtp, steadyBlocks, type HardSession, type RideChannels } from "../web/lib/engine/ftp-rides";
import { addDays } from "../web/lib/engine/pmc";
import { mergeCurves, type PowerCurve } from "../web/lib/engine/power";

const db = new DatabaseSync(process.argv[2], { readOnly: true });
const all = (sql: string) => db.prepare(sql).all() as Record<string, unknown>[];
const json = <T>(v: unknown): T | null => (typeof v === "string" ? (JSON.parse(v) as T) : null);

const settings = all("SELECT ftp_watts, threshold_hr, timezone FROM athlete_settings")[0] as { ftp_watts: number; threshold_hr: number | null; timezone: string };
const history: FtpChange[] = all("SELECT effective_date, watts, method FROM ftp_history ORDER BY effective_date").map((h) => ({ effectiveDate: String(h.effective_date), watts: Number(h.watts), method: String(h.method) }));
const rides = all(
  `SELECT a.id, a.started_at, a.power_curve, s.step_seconds, s.watts, s.heart_rate, f.difficulty, f.rpe
   FROM activities a JOIN activity_streams s ON s.activity_id = a.id LEFT JOIN ride_feedback f ON f.activity_id = a.id
   WHERE a.sport = 'ride' AND a.duplicate_of IS NULL AND s.watts IS NOT NULL ORDER BY a.started_at`,
).map((r) => ({
  date: localDate(new Date(String(r.started_at)), settings.timezone),
  curve: json<PowerCurve>(r.power_curve),
  ride: { step: Number(r.step_seconds), watts: json<number[]>(r.watts), heartRate: json<number[]>(r.heart_rate) } satisfies RideChannels,
  session: { score: null, difficulty: r.difficulty ?? null, rpe: r.rpe === null ? null : Number(r.rpe) } as Omit<HardSession, "date">,
}));
const last = rides[rides.length - 1].date;
const w = (n: number | null | undefined) => (n === null || n === undefined ? "-" : String(Math.round(n)));
const within = (from: string, to: string) => rides.filter((r) => r.date >= from && r.date <= to);
const floorOf = (rs: typeof rides) => {
  const curves = rs.flatMap((r) => (r.curve ? [r.curve] : []));
  return curves.length ? (estimateFtp(mergeCurves(...curves))?.watts ?? null) : null;
};
console.log(`rides with power ${rides.length}, with heart rate ${rides.filter((r) => r.ride.heartRate).length}, ${rides[0].date} to ${last}; FTP ${settings.ftp_watts}, threshold HR ${settings.threshold_hr}`);
console.log("FTP history", JSON.stringify(history));

console.log("\nTODAY, with the history on record");
const base = readFtp({ today: last, ftp: settings.ftp_watts, history, thresholdHr: settings.threshold_hr, rides, sessions: rides.filter((r) => r.session.difficulty).map((r) => ({ date: r.date, ...r.session })), floor: floorOf(within(addDays(last, -28), last)), easing: false });
console.log(JSON.stringify(base, null, 1));

console.log("\nREPLAY every 28 days, as if FTP was last set 28 days before\ndate       ftp  status     watts  hr±err   bpm   allout  floor");
for (let day = last; day > addDays(rides[0].date, 60); day = addDays(day, -28)) {
  const ftp = ftpOn(day, history, settings.ftp_watts)!;
  const r = readFtp({ today: day, ftp, history: [{ effectiveDate: addDays(day, -28), watts: ftp }], thresholdHr: settings.threshold_hr, rides, sessions: [], floor: floorOf(within(addDays(day, -28), day)), easing: false });
  const h = r.signs.heartRate;
  console.log(`${day} ${ftp} ${(r.wait ?? r.status).padEnd(10)} ${w(r.watts).padStart(5)}  ${`${w(h?.watts)}±${w(h?.error)}`.padEnd(8)} ${h ? h.change.toFixed(1).padStart(5) : "    -"} ${w(r.signs.allOut?.watts).padStart(6)} ${w(r.signs.floor).padStart(6)}`);
}

console.log("\nHELD OUT: FTP carried by heart rate from one all-out 20 minutes to the next\nfrom       watts  to         actual  predicted  no change  days");
const efforts: { date: string; watts: number }[] = [];
for (let day = rides[0].date; day <= last; day = addDays(day, 28)) {
  const sign = allOutSign(within(day, addDays(day, 27)), settings.threshold_hr);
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
