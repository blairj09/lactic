"use client";

import { useState } from "react";
import {
  HYROX_CATEGORIES,
  HYROX_CATEGORY_LABELS,
  HYROX_DIVISION_LABELS,
  HYROX_DIVISIONS,
  HYROX_STATIONS,
  clock,
  goalSplits,
  parseHyroxTime,
  stationLine,
  teamDivision,
  type HyroxCategory,
  type HyroxDivision,
} from "@/lib/engine/hyrox";
import type { Goal } from "@/lib/engine/plan";
import { input } from "@/components/ui";
import Select from "@/components/select";

/** A Hyrox event's division, category and goal time, with the stations it races at those weights. */
export default function HyroxFields({ goal, onMinutes }: { goal?: Goal; onMinutes: (minutes: number) => void }) {
  const [division, setDivision] = useState<HyroxDivision>(goal?.division ?? "open");
  const [category, setCategory] = useState<HyroxCategory>(goal?.category ?? "men");
  const [goalText, setGoalText] = useState(goal?.goalSeconds ? clock(goal.goalSeconds) : "");
  const categories = HYROX_CATEGORIES.filter((c) => c !== "mixed" || teamDivision(division));
  const shownCategory = categories.includes(category) ? category : "men";
  const seconds = parseHyroxTime(goalText);
  const splits = seconds ? goalSplits(seconds) : null;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <label className="grid gap-1">
          <span>Division</span>
          <Select name="division" className={input} value={division} onChange={(v) => setDivision(v as HyroxDivision)}>
            {HYROX_DIVISIONS.map((d) => (
              <option key={d} value={d}>
                {HYROX_DIVISION_LABELS[d]}
              </option>
            ))}
          </Select>
        </label>
        <label className="grid gap-1">
          <span>Category</span>
          <Select name="category" className={input} value={shownCategory} onChange={(v) => setCategory(v as HyroxCategory)}>
            {categories.map((c) => (
              <option key={c} value={c}>
                {HYROX_CATEGORY_LABELS[c]}
              </option>
            ))}
          </Select>
        </label>
        <label className="grid gap-1">
          <span>
            Goal time <span className="text-muted">(optional)</span>
          </span>
          <input
            name="goal_time"
            value={goalText}
            onChange={(e) => {
              setGoalText(e.target.value);
              const s = parseHyroxTime(e.target.value);
              if (s) onMinutes(Math.round(s / 60));
            }}
            placeholder="1:25:00"
            inputMode="numeric"
            aria-label="Goal finish time, hours, minutes and seconds"
            className={`${input} w-28 tabular-nums`}
          />
        </label>
      </div>
      {splits && (
        <p className="text-muted">
          Takes about {clock(splits.runSeconds)} per km and {clock(splits.stationSeconds)} on the stations.
        </p>
      )}
      <div>
        <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">8 × 1 km run, each followed by</p>
        <ol className="divide-y divide-rule">
          {HYROX_STATIONS.map((s, i) => (
            <li key={s.id} className="flex items-baseline gap-3 py-1.5">
              <span className="w-4 text-xs text-muted">{i + 1}</span>
              <span>{s.name}</span>
              <span className="ml-auto text-muted tabular-nums">{stationLine(s, division, shownCategory)}</span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
