// Save ride or Discard, for a ride that's over: at the end of a ride, and for one Lactic closed
// during (RecoverRide). Discard asks once more, since a discarded ride can't come back, and
// neither tap counts until the screen has settled, so a second tap meant for End can't discard.

import { useCallback, useEffect, useRef, useState } from "react";
import { button } from "@/components/ui";

/** How long after Discard shows up (or asks again) before a tap on it counts. */
export const DISCARD_SETTLE_MS = 800;

/** Whether a tap at `now` counts, for a button that showed up at `shownAt` (null: not on screen yet). */
export function tapCounts(shownAt: number | null, now: number, settle = DISCARD_SETTLE_MS): boolean {
  return shownAt !== null && now - shownAt >= settle;
}

/**
 * Guards a Discard button: call `counts()` in its tap handler, and taps in the first moment after it
 * appears, or after `key` changes (the confirm step), are ignored, since they were aimed at what was
 * there before.
 */
export function useSettledTap(key: unknown) {
  const shownAt = useRef<number | null>(null);
  useEffect(() => {
    shownAt.current = Date.now();
  }, [key]);
  return useCallback(() => tapCounts(shownAt.current, Date.now()), []);
}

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
  const counts = useSettledTap(sure);
  const wide = stacked ? "w-full" : "";
  if (sure)
    return (
      <div className="space-y-3 border-t border-line pt-3">
        <p className="text-[15px]">Discard this ride? It can't be brought back.</p>
        {/* Keep it takes Save's place, so a stray second tap keeps the ride. */}
        <div className={stacked ? "flex flex-col gap-2" : "flex gap-2.5"}>
          <button type="button" className={`${button.secondary} ${wide}`} onClick={() => setSure(false)}>
            Keep it
          </button>
          <button
            type="button"
            className={`inline-flex h-9 items-center justify-center rounded-md bg-negative px-4 text-sm font-medium text-on-primary transition-opacity hover:opacity-85 ${wide}`}
            onClick={() => counts() && onDiscard()}
          >
            Discard ride
          </button>
        </div>
      </div>
    );
  return (
    // On a phone Discard is a quiet link well clear of Save, so a thumb can't slide from one to the other.
    <div className={stacked ? "flex flex-col items-center gap-5" : "flex items-center gap-4"}>
      <button type="button" className={`${button.primary} ${wide}`} disabled={saving} onClick={onSave}>
        {saving ? "Saving..." : "Save ride"}
      </button>
      <button
        type="button"
        className={stacked ? "px-3 py-2 text-[15px] text-muted underline decoration-rule underline-offset-4 disabled:opacity-40" : button.ghost}
        disabled={saving}
        onClick={() => counts() && setSure(true)}
      >
        {stacked ? "Discard ride" : "Discard"}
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
