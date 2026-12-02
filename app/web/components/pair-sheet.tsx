"use client";

import { useEffect, useRef, useState } from "react";
import type { DeviceKind } from "@/lib/ble/catalog";
import { button } from "./ui";
import { WatchHeartRateHelp } from "./watch-hr-help";

/**
 * The app's own screen before Chrome's device list: how to wake the device and what to pick.
 * `onFind` runs inside the click, so Chrome allows its picker. For heart rate with an Apple Watch
 * to offer (`onUseWatch`), it first asks where heart rate comes from.
 */
export default function PairSheet({
  kind,
  onFind,
  onClose,
  onUseWatch,
}: {
  kind: DeviceKind | null;
  onFind: (kind: DeviceKind) => void;
  onClose: () => void;
  /** An Apple Watch can be the heart rate here (src/ride/watch-heart.ts). */
  onUseWatch?: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const offerWatch = kind?.key === "heartRate" && !!onUseWatch;
  const [choice, setChoice] = useState<"watch" | "strap">("watch");
  useEffect(() => {
    if (kind) {
      setChoice(offerWatch ? "watch" : "strap");
      dialog.current?.showModal();
    } else dialog.current?.close();
  }, [kind, offerWatch]);

  const label = kind?.label.toLowerCase();
  const strap = !offerWatch || choice === "strap";
  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-lg border border-line bg-surface p-0 text-ink backdrop:bg-black/70"
    >
      {kind && (
        <div className="space-y-5 p-6">
          {offerWatch ? (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <h2 className="text-lg font-semibold tracking-tight">Heart rate from</h2>
                <p className="text-sm text-muted">Lactic remembers it and connects on its own next ride.</p>
              </div>
              <div role="radiogroup" aria-label="Heart rate from" className="space-y-2">
                <Choice selected={choice === "watch"} onSelect={() => setChoice("watch")} icon={<WatchIcon />} title="Apple Watch">
                  Through Lactic on your iPhone. The Watch starts a workout when your ride starts.
                </Choice>
                <Choice selected={choice === "strap"} onSelect={() => setChoice("strap")} icon={<BluetoothIcon />} title="Strap or sport watch">
                  Over Bluetooth. On a watch, turn on heart rate broadcast first.
                </Choice>
              </div>
            </div>
          ) : (
            <div className="space-y-1.5">
              <h2 className="text-lg font-semibold tracking-tight">Pair {label}</h2>
              <p className="text-sm text-muted">Once paired, Lactic reconnects it on its own, even if the signal drops mid-ride.</p>
            </div>
          )}
          {strap && (
            <>
              <ol className="space-y-3 text-sm">
                <li className="flex gap-3">
                  <span className="num flex size-6 flex-none items-center justify-center rounded-full bg-raised text-xs">1</span>
                  <span className="pt-0.5">{kind.wake}</span>
                </li>
                <li className="flex gap-3">
                  <span className="num flex size-6 flex-none items-center justify-center rounded-full bg-raised text-xs">2</span>
                  <span className="pt-0.5">A list of nearby devices appears. Choose {kind.pick}.</span>
                </li>
              </ol>
              {kind.key === "heartRate" && <WatchHeartRateHelp />}
            </>
          )}
          <div className="flex justify-end gap-2">
            <button className={button.secondary} onClick={onClose}>
              Not now
            </button>
            {strap ? (
              <button
                className={button.primary}
                autoFocus
                onClick={() => {
                  onClose();
                  onFind(kind);
                }}
              >
                Find {label}
              </button>
            ) : (
              <button
                className={button.primary}
                autoFocus
                onClick={() => {
                  onClose();
                  onUseWatch?.();
                }}
              >
                Use Apple Watch
              </button>
            )}
          </div>
        </div>
      )}
    </dialog>
  );
}

function Choice({ selected, onSelect, icon, title, children }: { selected: boolean; onSelect: () => void; icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={`flex w-full items-start gap-3 rounded-lg border px-3.5 py-3 text-left transition-colors ${selected ? "border-accent ring-1 ring-accent ring-inset" : "border-line hover:bg-raised"}`}
    >
      <span aria-hidden className="flex size-8 flex-none items-center justify-center rounded-md bg-raised">
        {icon}
      </span>
      <span className="space-y-0.5">
        <span className="block text-[15px] font-medium">{title}</span>
        <span className="block text-sm text-muted">{children}</span>
      </span>
    </button>
  );
}

function WatchIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="6" y="5" width="12" height="14" rx="4" />
      <path d="M9 5V2h6v3M9 19v3h6v-3" />
    </svg>
  );
}

function BluetoothIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m7 7 10 10-5 5V2l5 5L7 17" />
    </svg>
  );
}
