// Strength, core and flexibility: each on or off with sessions a week, placed by the plan around your
// rides. In setup's Your week and goal, and in Settings → Add to your plan.

import { perWeek as currentPerWeek, PER_WEEK_CHOICES, SUPPLEMENTS, type PerWeek, type Sports, type Supplement } from "@/lib/sports";
import { useSports } from "@/lib/use-sports";
import { SwitchRow } from "@/components/switch";
import { Segmented } from "@/components/ui";
import { saveSupplements } from "~/settings/sports";

export type SupplementValues = Pick<Sports, Supplement> & { perWeek: PerWeek };

const LINES: Record<Supplement, { label: string; hint: string }> = {
  strength: { label: "Strength", hint: "Lifts on easy days, never before a key ride." },
  core: { label: "Core", hint: "Short sessions after rides." },
  flexibility: { label: "Flexibility", hint: "Yoga and stretching on rest days and after long rides." },
};

/** A switch per supplement, with its sessions a week beside it while it's on. */
export function SupplementRows({ values, onChange }: { values: SupplementValues; onChange: (next: SupplementValues) => void }) {
  return (
    <div className="space-y-4">
      {SUPPLEMENTS.map((s) => (
        <div key={s} className="flex flex-wrap items-start justify-between gap-3">
          <SwitchRow label={LINES[s].label} hint={LINES[s].hint} on={values[s]} onChange={(on) => onChange({ ...values, [s]: on })} />
          {values[s] && (
            <div className="flex items-center gap-2 text-sm text-muted">
              <Segmented
                label={`${LINES[s].label} sessions a week`}
                value={values.perWeek[s]}
                onChange={(n) => onChange({ ...values, perWeek: { ...values.perWeek, [s]: n } })}
                options={PER_WEEK_CHOICES[s].map((n) => ({ value: n, label: String(n) }))}
              />
              a week
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

/** The current choice, for a form to start from. */
export const currentSupplements = (s: Sports): SupplementValues => ({ strength: s.strength, core: s.core, flexibility: s.flexibility, perWeek: currentPerWeek() });

export const storeSupplements = (v: SupplementValues) => saveSupplements(v, v.perWeek);

/** Settings: the same rows, saved as soon as they change. */
export function SupplementSetting() {
  const values = currentSupplements(useSports());
  return (
    <div className="sm:col-span-2">
      <SupplementRows values={values} onChange={(next) => void storeSupplements(next)} />
    </div>
  );
}
