"use client";

// Under a planned run on the iPhone: whether it's on the Apple Watch, or a button to send it there.

import { useEffect, useState } from "react";
import { button } from "@/components/ui";
import { getSetting } from "~/settings/store";
import { canSendRuns, sendRunsToWatch, WATCH_RUNS } from "./runs";
import type { WatchRunsStatus } from "./plugin";

export default function WatchRunNote({ id, hasThreshold }: { id: string; hasThreshold: boolean }) {
  const [status, setStatus] = useState<WatchRunsStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!canSendRuns()) return;
    let on = true;
    void getSetting<WatchRunsStatus | null>(WATCH_RUNS, null).then((s) => on && setStatus((now) => now ?? s));
    void sendRunsToWatch()
      .then((s) => on && setStatus(s))
      .catch((e: unknown) => on && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      on = false;
    };
  }, [id]);

  const threshold = !hasThreshold && <p className="text-sm text-muted">Add a threshold heart rate in Settings to get heart rate targets.</p>;
  if (!canSendRuns() || !status || status.state === "unsupported") return threshold || null;
  if (status.state === "denied") return <p className="text-sm text-muted">To run it from Apple Watch, allow Lactic to schedule workouts in iPhone Settings → Apps → Lactic.</p>;
  if (status.scheduled.includes(id))
    return (
      <>
        <p className="text-sm">
          <span className="font-medium">On your Apple Watch.</span> <span className="text-muted">Open Workout and pick it. The finished run comes back on its own.</span>
        </p>
        {threshold}
      </>
    );
  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      setStatus(await sendRunsToWatch(true));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-2">
      <button type="button" className={button.primary} disabled={busy} onClick={() => void send()}>
        {busy ? "Sending…" : "Send runs to Apple Watch"}
      </button>
      {error && <p className="text-sm text-negative">{error}</p>}
      {threshold}
    </div>
  );
}
