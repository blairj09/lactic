// First-run "Your heart rate" for runners who don't ride, on a phone: Apple Health (on an iPhone,
// which brings runs and heart rate in and lets planned runs go to Apple Watch), and a heart rate strap.

import { useEffect, useState } from "react";
import { button, Pill, Result } from "@/components/ui";
import { GearSetup } from "./gear";
import { connectHealth } from "~/phone/health";
import { phoneStatus, type PhoneStatus } from "~/phone/plugin";
import { canSendRuns } from "~/phone/runs";

export function HeartSetup() {
  const [status, setStatus] = useState<PhoneStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const refresh = () => void phoneStatus().then(setStatus).catch(() => {});
  useEffect(refresh, []);

  async function connect() {
    setBusy(true);
    setError(null);
    try {
      await connectHealth();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      refresh();
    }
  }

  return (
    <div className="space-y-5">
      {canSendRuns() && status?.healthAvailable && (
        <div className="space-y-3 rounded-lg border border-line p-4">
          <div className="flex items-center justify-between gap-3">
            <p className="font-medium">Apple Watch</p>
            {status.healthAsked && <Pill tone="positive">Connected</Pill>}
          </div>
          <p className="text-sm text-muted">Your runs and heart rate come in through Apple Health.</p>
          {!status.healthAsked && (
            <button type="button" className={`${button.primary} h-11 w-full text-base`} disabled={busy} onClick={() => void connect()}>
              {busy ? "Connecting…" : "Connect Apple Health"}
            </button>
          )}
          {error && <Result ok={false}>{error}</Result>}
        </div>
      )}
      <GearSetup scale={false} power={false} only={["heartRate"]} />
    </div>
  );
}
