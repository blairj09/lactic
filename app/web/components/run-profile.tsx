import { runSteps, stepBpm, stepZone, type RunWorkout } from "@/lib/engine/run-workouts";
import { formatTime } from "@/lib/format";

const KIND = { warmup: "Warm up", work: "Run", rest: "Recover", cooldown: "Cool down" } as const;

/** A run workout as blocks (width is time, height and color are effort), with its parts in words. */
/** `bare` draws the blocks alone, for a row in a list. */
export default function RunProfile({ run, thresholdHr, height = 48, bare = false }: { run: RunWorkout; thresholdHr: number | null; height?: number; bare?: boolean }) {
  const steps = runSteps(run);
  return (
    <div className="space-y-2">
      <div className="flex items-end gap-px" style={{ height }} aria-hidden>
        {steps.map((s, i) => (
          <span key={i} className="block min-w-px rounded-xs" style={{ flex: `${s.seconds} 1 0`, height: `${Math.min(100, ((s.effort - 0.4) / 0.65) * 100)}%`, background: `var(--zone-${stepZone(s) + 1})` }} />
        ))}
      </div>
      {!bare && <ul className="num space-y-0.5 text-xs text-muted">
        {run.blocks.map((b, i) => (
          <li key={i}>
            {b.repeat > 1 && `${b.repeat} × `}
            {b.steps
              .map((s) => {
                const bpm = stepBpm(s, thresholdHr);
                return `${s.cue ?? KIND[s.kind]} ${formatTime(s.seconds)}${bpm ? ` at ${bpm.low}–${bpm.high} bpm` : ""}`;
              })
              .join(", then ")}
          </li>
        ))}
      </ul>}
    </div>
  );
}
