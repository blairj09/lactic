import type { Muscle } from "@/lib/engine/lifts";
import { BACK, FIGURE_VIEWBOX, FRONT, SILHOUETTE } from "@/lib/muscle-figure";
import { Panel } from "./ui";

type Count = { muscle: Muscle; sets: number };

// Muscles nothing worked sit a shade darker than the body; worked ones mix toward the accent.
const BODY = "color-mix(in srgb, var(--ink) 5%, var(--surface))";
const IDLE = "color-mix(in srgb, var(--ink) 11%, var(--surface))";

/** How strongly a muscle shows: a single set is clearly lit, the most-worked muscle (or 4+ sets) is full accent. */
export function shadeFor(sets: number, most: number): string {
  if (!sets) return IDLE;
  const t = 0.4 + 0.6 * Math.min(1, sets / Math.max(4, most));
  return `color-mix(in srgb, var(--accent) ${Math.round(t * 100)}%, ${IDLE})`;
}

function Figure({ side, counts, most, label }: { side: Partial<Record<Muscle, string[]>>; counts: Map<Muscle, number>; most: number; label: string }) {
  return (
    <figure className="m-0 text-center">
      <svg viewBox={FIGURE_VIEWBOX} className="mx-auto block h-auto w-24 sm:w-28" role="img" aria-label={`${label} of the body`}>
        <g fill={BODY}>
          {SILHOUETTE.map((d) => (
            <path key={d} d={d} />
          ))}
        </g>
        {(Object.entries(side) as [Muscle, string[]][]).map(([muscle, paths]) => (
          <g key={muscle} fill={shadeFor(counts.get(muscle) ?? 0, most)}>
            <title>{counts.get(muscle) ? `${muscle}: ${counts.get(muscle)} sets` : muscle}</title>
            {paths.map((d) => (
              <path key={d} d={d} />
            ))}
          </g>
        ))}
      </svg>
      <figcaption className="mt-1 text-xs text-faint">{label}</figcaption>
    </figure>
  );
}

/** Front and back figure shaded by sets per muscle, with the counts as bars. */
export default function MusclesWorked({ muscles }: { muscles: Count[] }) {
  if (!muscles.length) return null;
  const counts = new Map(muscles.map((m) => [m.muscle, m.sets]));
  const most = Math.max(...muscles.map((m) => m.sets));
  return (
    <Panel title="Muscles worked" meta="Darker = more sets">
      <div className="grid items-center gap-6 sm:grid-cols-[auto_1fr]">
        <div className="flex justify-center gap-2">
          <Figure side={FRONT} counts={counts} most={most} label="Front" />
          <Figure side={BACK} counts={counts} most={most} label="Back" />
        </div>
        <ul className="m-0 list-none space-y-2.5 p-0 text-sm">
          {muscles.map((m) => (
            <li key={m.muscle} className="grid grid-cols-[6rem_1fr_3.5rem] items-center gap-3">
              <span>{m.muscle}</span>
              <span className="h-2 overflow-hidden rounded bg-raised">
                <span className="block h-full rounded bg-accent" style={{ width: `${(m.sets / most) * 100}%` }} />
              </span>
              <span className="num text-right text-muted">
                {m.sets} {m.sets === 1 ? "set" : "sets"}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </Panel>
  );
}
