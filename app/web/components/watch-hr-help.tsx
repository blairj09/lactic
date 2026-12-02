"use client";

// How to get heart rate from a sport watch: many can send the standard Bluetooth heart rate signal,
// and then Lactic reads them like a strap. One chip per brand; picking one shows its steps.

import { useState } from "react";
import { SPORT_WATCHES } from "@/lib/ble/heart-source";

export function WatchHeartRateHelp() {
  const [open, setOpen] = useState<string | null>(null);
  const watch = SPORT_WATCHES.find((w) => w.name === open);
  return (
    <div className="space-y-2 text-sm">
      <p className="text-muted">Using a sport watch? Turn on heart rate broadcast, and it shows up like a strap.</p>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Sport watches">
        {SPORT_WATCHES.map((w) => (
          <button
            key={w.name}
            type="button"
            aria-pressed={open === w.name}
            onClick={() => setOpen(open === w.name ? null : w.name)}
            className={`rounded-md px-2 py-0.5 text-xs transition-colors ${open === w.name ? "bg-accent text-white" : "bg-raised text-muted hover:text-ink"}`}
          >
            {w.name}
          </button>
        ))}
      </div>
      {watch && <p className="text-muted">{watch.how}</p>}
      <p className="text-faint">Wrist readings lag a few seconds behind a chest strap, so short intervals look smoother than they were.</p>
    </div>
  );
}
