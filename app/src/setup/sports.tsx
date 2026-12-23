// What the rider trains: the first step of setup (tiles, pick any) and Settings → What you train
// (a switch each, the last one on can't be turned off).

import { picked, SPORT_LABELS, SPORTS, type Sport, type Sports } from "@/lib/sports";
import { useSports } from "@/lib/use-sports";
import { SwitchRow } from "@/components/switch";
import { saveSports } from "~/settings/sports";

const LINES: Record<Sport, { line: string; hides: string }> = {
  cycling: { line: "Smart trainer workouts, rides outside", hides: "Ride tab, trainer, FTP, ride workouts" },
  running: { line: "Heart rate runs on your watch", hides: "Run workouts, Send to Apple Watch" },
  strength: { line: "Lifts, core and yoga", hides: "Lifts, core and yoga in your plan, the lift logger" },
};

function Icon({ sport }: { sport: Sport }) {
  const common = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, className: "size-7 flex-none text-accent", "aria-hidden": true };
  if (sport === "cycling")
    return (
      <svg {...common}>
        <circle cx="5.5" cy="17" r="3.5" />
        <circle cx="18.5" cy="17" r="3.5" />
        <path d="M5.5 17l4-8h6l3 8M9.5 9L12 17h-1M14 5h2.5l-1 4" />
      </svg>
    );
  if (sport === "running")
    return (
      <svg {...common}>
        <circle cx="14" cy="4.5" r="2" />
        <path d="M8 21l3-6 3 2v5M6 12l3-4h4l2 4 3 1M11 15l-1-4" />
      </svg>
    );
  return (
    <svg {...common}>
      <path d="M3 12h18M6 8v8M9 9v6M18 8v8M15 9v6" />
    </svg>
  );
}

/** Setup's tiles: a row of three on a computer, a list on a phone. */
export function SportChoice({ values, onChange }: { values: Sports; onChange: (next: Sports) => void }) {
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {SPORTS.map((s) => (
        <label
          key={s}
          className="relative flex cursor-pointer items-center gap-4 rounded-xl border border-line bg-surface p-4 transition-colors hover:border-control has-[:checked]:border-accent has-[:checked]:bg-accent-soft has-[:checked]:ring-1 has-[:checked]:ring-accent sm:flex-col sm:items-start sm:gap-3"
        >
          <Icon sport={s} />
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">{SPORT_LABELS[s]}</span>
            <span className="mt-0.5 block text-sm text-muted">{LINES[s].line}</span>
          </span>
          <input
            type="checkbox"
            className="size-5 flex-none accent-[var(--accent)] sm:absolute sm:top-3 sm:right-3"
            checked={values[s]}
            onChange={(e) => onChange({ ...values, [s]: e.target.checked })}
          />
        </label>
      ))}
    </div>
  );
}

/** Settings: the same choice, saved as soon as it changes. */
export function SportSetting() {
  const values = useSports();
  const only = picked(values).length === 1;
  return (
    <div className="space-y-4 sm:col-span-2">
      {SPORTS.map((s) => (
        <SwitchRow
          key={s}
          label={SPORT_LABELS[s]}
          hint={LINES[s].hides}
          on={values[s]}
          disabled={only && values[s]}
          onChange={(on) => void saveSports({ ...values, [s]: on })}
        />
      ))}
    </div>
  );
}
