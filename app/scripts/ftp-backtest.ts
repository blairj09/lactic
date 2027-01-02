// Replays "FTP from rides" (web/lib/engine/ftp-efforts.ts) over a Lactic database, read-only, to see how
// it would have done. Prints dates, watts and totals, no ride names. From app/:
//   npx esbuild scripts/ftp-backtest.ts --bundle --platform=node --format=esm --outfile=/tmp/ftp-backtest.mjs
//   node /tmp/ftp-backtest.mjs <path to the .db>
//
// "Held out" is the part that matters: each hard 20 minutes, against what the rides before it said.

import { DatabaseSync } from "node:sqlite";
import { ftpOn, localDate, type FtpChange } from "../web/lib/engine/activity";
import { effortRide, estimateFromEfforts, hardTwenties } from "../web/lib/engine/ftp-efforts";
import { addDays } from "../web/lib/engine/pmc";

const db = new DatabaseSync(process.argv[2], { readOnly: true });
const all = (sql: string) => db.prepare(sql).all() as Record<string, unknown>[];
const channel = (v: unknown) => (typeof v === "string" ? (JSON.parse(v) as (number | null)[] | null) : null);
const { timezone, ftp_watts: ftp } = all("SELECT timezone, ftp_watts FROM athlete_settings")[0] as { timezone: string; ftp_watts: number | null };
const history: FtpChange[] = all("SELECT effective_date, watts FROM ftp_history ORDER BY effective_date").map((h) => ({ effectiveDate: String(h.effective_date), watts: Number(h.watts) }));
const streams = all(
  `SELECT a.started_at, s.step_seconds, s.watts, s.heart_rate FROM activities a JOIN activity_streams s ON s.activity_id = a.id
   WHERE a.sport = 'ride' AND a.duplicate_of IS NULL AND s.watts IS NOT NULL ORDER BY a.started_at`,
);
const rides = streams.flatMap(
  (r) => effortRide(localDate(new Date(String(r.started_at)), timezone), { step: Number(r.step_seconds), watts: channel(r.watts), heartRate: channel(r.heart_rate) }) ?? [],
);
if (!rides.length) throw new Error("No rides with power and heart rate");
const last = rides[rides.length - 1].date;
const w = (n: number | null | undefined) => (n ? String(Math.round(n)) : "-").padStart(5);
const known = (day: string) => ftpOn(day, history, ftp);

console.log(`rides with power ${streams.length}, readable with heart rate ${rides.length}, ${rides[0].date} to ${last}; FTP ${ftp}; history ${JSON.stringify(history)}`);
console.log("\nTODAY\n" + JSON.stringify(estimateFromEfforts(rides, addDays(last, 1)), null, 1));

const hard = hardTwenties(rides);
console.log("\nHARD 20 MINUTES (heart rate 90% of top or more, near the best of its weeks)\ndate       20min   bpm  FTP by it");
for (const h of hard) console.log(`${h.date} ${w(h.best)} ${w(h.heartRate)} ${w(h.watts)}`);

console.log("\nHELD OUT: each hard 20 minutes against the rides before it\ndate       actual  estimate  range      no change  on record");
const errors: Record<"estimate" | "no change" | "on record", number[]> = { estimate: [], "no change": [], "on record": [] };
for (const h of hard) {
  const e = estimateFromEfforts(rides, h.date);
  if (e.wait !== null) {
    console.log(`${h.date} ${w(h.watts)}   ${e.wait}`);
    continue;
  }
  const record = known(h.date);
  console.log(`${h.date} ${w(h.watts)}   ${w(e.watts)}   ${e.low} to ${e.high}  ${w(e.reference.watts)}  ${w(record)}`);
  errors.estimate.push(Math.abs(e.watts / h.watts - 1));
  errors["no change"].push(Math.abs(e.reference.watts / h.watts - 1));
  if (record) errors["on record"].push(Math.abs(record / h.watts - 1));
}
for (const [name, xs] of Object.entries(errors)) console.log(`${name}: mean error ${xs.length ? ((100 * xs.reduce((a, b) => a + b, 0)) / xs.length).toFixed(1) : "-"}% over ${xs.length}`);

console.log("\nEVERY 28 DAYS\ndate       record  estimate  range       from (date, FTP by it)  best 20 min in 42 days");
for (let day = addDays(last, 1); day > addDays(rides[0].date, 60); day = addDays(day, -28)) {
  const e = estimateFromEfforts(rides, day);
  const best = Math.max(0, ...rides.filter((r) => r.date < day && r.date >= addDays(day, -42)).map((r) => r.best[5] ?? 0));
  console.log(`${day} ${w(known(day))}   ${e.wait ?? `${w(e.watts)}   ${e.low} to ${e.high}`}   ${e.reference ? `${e.reference.date} ${w(e.reference.watts)}` : "-"}   ${w(best)}`);
}
