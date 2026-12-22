"use client";

// A lift's sets on its session page, in kg or lb as this device's Units setting says.

import { Panel } from "@/components/ui";
import { holdText, type LiftSet, type Muscle, type NewBest } from "@/lib/engine/lifts";
import { liftWeightText, weightUnit } from "@/lib/units";
import { useUnits } from "@/lib/use-units";

export default function LiftSets({
  exercises,
  count,
  volumeKg,
  won,
  holds,
  muscles,
}: {
  exercises: { name: string; sets: LiftSet[] }[];
  count: number;
  volumeKg: number;
  won: NewBest[];
  holds: LiftSet[];
  muscles: { muscle: Muscle; sets: number }[];
}) {
  const units = useUnits();
  const unit = weightUnit(units);
  const w = (kg: number) => (kg === 0 ? "BW" : liftWeightText(kg, units));
  // A hold reads as its time (with any added weight), a carry as weight × metres.
  const setText = (s: LiftSet) =>
    s.seconds ? `${s.kg ? `${w(s.kg)} ${unit} · ` : ""}${holdText(s.seconds)}` : s.metres ? `${w(s.kg)}${s.kg ? ` ${unit}` : ""} × ${s.metres} m` : `${w(s.kg)} × ${s.reps}`;
  const bestLines = [
    ...won.map((b) => `${b.exercise} ${w(b.kg)} × ${b.reps} · e1RM ${Math.round(Number(liftWeightText(b.e1rm, units)))} ${unit}`),
    ...holds.map((h) => `${h.exercise} ${setText(h)} hold`),
  ];
  const volume = Math.round(Number(liftWeightText(volumeKg, units)));
  return (
    <Panel title="Sets" meta={`${count} sets${volume > 0 ? ` · ${volume.toLocaleString("en-US")} ${unit} volume` : ""}`}>
      <dl className="divide-y divide-line text-sm">
        {exercises.map((e) => (
          <div key={e.name} className="flex flex-wrap justify-between gap-x-4 py-2 first:pt-0">
            <dt>{e.name}</dt>
            <dd className="num text-muted">{e.sets.map(setText).join(", ")}</dd>
          </div>
        ))}
        {bestLines.length > 0 && (
          <div className="flex flex-wrap justify-between gap-x-4 py-2">
            <dt>New bests</dt>
            <dd className="num text-muted">{bestLines.join("; ")}</dd>
          </div>
        )}
        {muscles.length > 0 && (
          <div className="flex flex-wrap justify-between gap-x-4 py-2 last:pb-0">
            <dt>Sets by muscle</dt>
            <dd className="num text-muted">{muscles.map((m) => `${m.muscle} ${m.sets}`).join(" · ")}</dd>
          </div>
        )}
      </dl>
    </Panel>
  );
}
