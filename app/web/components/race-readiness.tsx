// Today's race readiness checklist for the next A or B event (engine/race-readiness.ts).

import type { RaceReadiness } from "@/lib/engine/race-readiness";

export default function RaceReadinessCard({ readiness }: { readiness: RaceReadiness }) {
  const { goal, daysOut, rows } = readiness;
  return (
    <section className="rounded-lg border border-line bg-surface p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4">
        <h2 className="text-base font-medium">
          {goal.name} in {daysOut} day{daysOut === 1 ? "" : "s"}
        </h2>
        <span className="text-sm text-muted">{goal.priority} event</span>
      </div>
      <div className="divide-y divide-line">
        {rows.map((r) => (
          <div key={r.id} className="flex items-center justify-between gap-4 py-2.5 first:pt-0 last:pb-0">
            <div className="min-w-0">
              <div className="text-sm">{r.label}</div>
              <div className="text-xs text-muted">{r.note}</div>
            </div>
            <div className={`num shrink-0 text-sm font-medium ${r.check === "ok" ? "text-positive" : r.check === "watch" ? "text-warning" : ""}`}>{r.value}</div>
          </div>
        ))}
      </div>
    </section>
  );
}
