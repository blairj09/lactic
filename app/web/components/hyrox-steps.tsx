// A Hyrox session's steps in order: runs and stations, each one split.

import { stepLabel, type HyroxWorkout } from "@/lib/engine/hyrox-workouts";

export default function HyroxSteps({ workout }: { workout: HyroxWorkout }) {
  const steps = workout.steps.filter((s) => s.kind === "run" || s.kind === "station" || s.kind === "rest");
  return (
    <div className="space-y-2 text-sm">
      <p className="text-muted">{workout.about}</p>
      <ol className="flex flex-wrap gap-1.5">
        {steps.map((s, i) => (
          <li key={i} className={`num rounded-md px-2 py-1 text-xs ${s.kind === "run" ? "bg-pill-positive" : s.kind === "station" ? "bg-pill-warning" : "bg-raised text-muted"}`}>
            {stepLabel(s)}
          </li>
        ))}
      </ol>
    </div>
  );
}
