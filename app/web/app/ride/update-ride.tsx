// Update and keep riding, on the Ride screen: the pill in the sensor bar once a new version is
// downloaded, the card while it installs and restarts, and the card when Lactic reopens on the ride
// (src/updates/updates.ts, src/ride/resume-store.ts).

import { useState } from "react";
import { createPortal } from "react-dom";
import { button } from "@/components/ui";
import type { SensorState } from "@/lib/ble/sensor-hub";
import { dismissInstalled, installUpdate, justInstalled, updatesSupported, useUpdates } from "~/updates/updates";
import { WhatsNew } from "~/updates/prompt";
import { formatTime } from "./player";

/** In the sensor bar mid-ride: the downloaded update, ready to install without ending the ride. */
export function UpdatePill() {
  const update = useUpdates();
  if (!updatesSupported) return null;
  if (update.status === "available" && update.ready)
    return (
      <span className="flex items-center gap-3 rounded-full bg-accent-soft py-1 pr-1 pl-3.5">
        Lactic {update.version} ready
        <button type="button" className={`${button.smallPrimary} rounded-full`} onClick={() => void installUpdate()}>
          Update and keep riding
        </button>
      </span>
    );
  if (update.status === "installing" && !update.keepRiding) return <span className="text-muted">Getting Lactic {update.version} ready…</span>;
  if (update.status === "error" && update.version)
    return (
      <span className="flex items-center gap-3">
        <span className="text-negative">Update didn&apos;t install</span>
        <button type="button" className={button.small} onClick={() => void installUpdate()}>
          Try again
        </button>
      </span>
    );
  return null;
}

/** Over the ride, or whatever screen is open, while the update installs and Lactic restarts. */
export function UpdatingRide() {
  const update = useUpdates();
  const showing = (update.status === "installing" || update.status === "restarting") && update.keepRiding;
  if (!showing) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-6">
      <div role="alertdialog" aria-modal="true" aria-labelledby="updating-title" className="w-full max-w-sm space-y-3 rounded-xl border border-line bg-surface p-6 shadow-2xl">
        <h2 id="updating-title" className="text-lg font-semibold tracking-tight">
          Updating Lactic
        </h2>
        <p className="text-muted">Your ride is saved and picks up where you left off.</p>
        <div className="h-1.5 overflow-hidden rounded-full bg-raised" aria-hidden>
          <div className="h-full w-1/3 animate-pulse rounded-full bg-accent" />
        </div>
        <p className="text-sm text-muted">{update.status === "restarting" ? "Restarting…" : "Installing…"}</p>
      </div>
    </div>,
    document.body,
  );
}

/** After the restart: the ride's back, what's reconnecting, and Resume. Pedaling resumes it too. */
export function ResumedRide({ seconds, state, onResume, onClose }: { seconds: number; state: SensorState; onResume: () => void; onClose: () => void }) {
  useUpdates();
  const installed = justInstalled();
  const [notes, setNotes] = useState(false);
  const close = (then?: () => void) => {
    if (installed) void dismissInstalled();
    onClose();
    then?.();
  };
  const rows: { ok: boolean; text: string }[] = [{ ok: true, text: `Ride restored, ${formatTime(seconds)}` }];
  for (const [kind, label] of [
    ["trainer", "Trainer"],
    ["powerMeter", "Power meter"],
    ["heartRate", "Heart rate"],
  ] as const) {
    const link = state.links[kind];
    if (!link.name) continue;
    rows.push(link.status === "connected" ? { ok: true, text: `${link.name} connected` } : { ok: false, text: `${label} reconnecting` });
  }
  return (
    <aside aria-label="Ride picked up" className="fixed bottom-4 left-4 z-40 w-[min(24rem,calc(100vw-2rem))] space-y-3 rounded-lg border border-line bg-surface p-4 text-sm shadow-xl">
      <p className="font-semibold">{installed ? `Updated to Lactic ${installed.version}` : "Ride picked up"}</p>
      <ul className="space-y-1" aria-live="polite">
        {rows.map((r) => (
          <li key={r.text} className="flex items-center gap-2">
            <span aria-hidden className={r.ok ? "font-bold text-positive" : "text-muted"}>
              {r.ok ? "✓" : "…"}
            </span>
            <span className={r.ok ? undefined : "text-muted"}>{r.text}</span>
          </li>
        ))}
      </ul>
      {notes && installed && <WhatsNew version={installed.version} notes={installed.notes} />}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={button.smallPrimary} onClick={() => close(onResume)}>
          Resume
        </button>
        {installed && !notes && (
          <button type="button" className={button.small} onClick={() => setNotes(true)}>
            What&apos;s new
          </button>
        )}
      </div>
    </aside>
  );
}
