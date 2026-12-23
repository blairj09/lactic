// A Hyrox session's splits: each run and station, against the goal time's targets when there was one.

import { Panel } from "@/components/ui";
import { clock } from "@/lib/engine/hyrox";
import { summarize, type HyroxRecord } from "@/lib/engine/hyrox-session";

const signed = (s: number) => `${s > 0 ? "+" : "-"}${clock(Math.abs(s))}`;

export default function HyroxSplits({ record }: { record: HyroxRecord }) {
  const s = summarize(record);
  const timed = s.rows.filter((r) => r.kind === "run" || r.kind === "station");
  const longest = Math.max(1, ...timed.map((r) => r.seconds));
  return (
    <Panel title="Splits" meta={`Running ${clock(s.running)} · stations ${clock(s.stations)}${record.goalSeconds ? ` · goal ${clock(record.goalSeconds)}` : ""}`}>
      {s.slowest.length > 0 && <p className="mb-3 text-sm">Most time lost: {s.slowest.map((r) => `${r.label} ${signed(r.gap!)}`).join(", ")}</p>}
      <div className="space-y-1.5 text-sm">
        {timed.map((r, i) => (
          <div key={i} className="grid grid-cols-[9rem_1fr_3.5rem_3.5rem] items-center gap-3">
            <span className="truncate">{r.label}</span>
            <span className="h-3 rounded-sm" style={{ width: `${(r.seconds / longest) * 100}%`, background: r.kind === "run" ? "var(--positive)" : "var(--warning)", opacity: 0.6 }} />
            <span className="num text-right tabular-nums">{clock(r.seconds)}</span>
            <span className={`num text-right tabular-nums ${r.gap === null ? "" : r.gap > 0 ? "text-negative" : "text-positive"}`}>{r.gap === null ? "" : signed(r.gap)}</span>
          </div>
        ))}
      </div>
    </Panel>
  );
}
