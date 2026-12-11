// Save ride or Discard, for a ride that's over: at the end of a ride, and for one Lactic closed
// during (RecoverRide). Discard asks once more, since a discarded ride can't come back.

import { useState } from "react";
import { button } from "@/components/ui";

export default function KeepOrDiscard({
  saving,
  onSave,
  onDiscard,
  stacked,
}: {
  saving: boolean;
  onSave: () => void;
  onDiscard: () => void;
  /** Full-width buttons, one over the other (phones). */
  stacked?: boolean;
}) {
  const [sure, setSure] = useState(false);
  const wide = stacked ? "w-full" : "";
  if (sure)
    return (
      <div className="space-y-3 border-t border-line pt-3">
        <p className="text-[15px]">Discard this ride? It can't be brought back.</p>
        <div className={stacked ? "flex flex-col gap-2" : "flex gap-2.5"}>
          <button
            type="button"
            className={`inline-flex h-9 items-center justify-center rounded-md bg-negative px-4 text-sm font-medium text-on-primary transition-opacity hover:opacity-85 ${wide}`}
            onClick={onDiscard}
          >
            Discard ride
          </button>
          <button type="button" className={`${button.secondary} ${wide}`} onClick={() => setSure(false)}>
            Keep it
          </button>
        </div>
      </div>
    );
  return (
    <div className={stacked ? "flex flex-col items-stretch gap-1" : "flex items-center gap-4"}>
      <button type="button" className={`${button.primary} ${wide}`} disabled={saving} onClick={onSave}>
        {saving ? "Saving..." : "Save ride"}
      </button>
      <button type="button" className={`${button.ghost} ${stacked ? "justify-center" : ""}`} disabled={saving} onClick={() => setSure(true)}>
        Discard
      </button>
    </div>
  );
}

/** Time, average power, heart rate and stress in a row, for a ride that's over. */
export function RideNumbers({ items }: { items: { label: string; value: string | null; unit?: string }[] }) {
  return (
    <dl className="flex flex-wrap gap-x-7 gap-y-2">
      {items
        .filter((i) => i.value !== null)
        .map((i) => (
          <div key={i.label}>
            <dt className="text-[11px] font-semibold tracking-wider text-faint uppercase">{i.label}</dt>
            <dd className="num text-[22px] font-semibold">
              {i.value}
              {i.unit && <span className="ml-0.5 text-[13px] font-medium text-muted">{i.unit}</span>}
            </dd>
          </div>
        ))}
    </dl>
  );
}
