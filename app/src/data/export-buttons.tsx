// Export buttons: one ride's FIT file on its page, everything in Settings → Your data.

import { useEffect, useState } from "react";
import Link from "next/link";
import { button, Result } from "@/components/ui";
import { exportEverything, rideFitWithDefaults, saveBytes } from "./export";
import { GARMIN_MODELS, getFitExportSettings, type FitExportSettings } from "./fit-export-settings";

type Outcome = { ok: boolean; message: string } | null;
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function ExportRideButton({ id }: { id: string }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Outcome>(null);
  const [settings, setSettings] = useState<FitExportSettings | null>(null);
  useEffect(() => { void getFitExportSettings().then(setSettings); }, []);
  async function go() {
    setBusy(true);
    setResult(null);
    try {
      const file = await rideFitWithDefaults(id);
      if (!file) return setResult({ ok: false, message: "This ride has no recorded samples to export." });
      const to = await saveBytes(file.name, file.bytes, { name: "FIT file", extensions: ["fit"] });
      if (to) setResult({ ok: true, message: "Saved." });
    } catch (e) {
      setResult({ ok: false, message: message(e) });
    } finally {
      setBusy(false);
    }
  }
  const deviceLabel = `Using Garmin ${GARMIN_MODELS.find((m) => m.product === settings?.product)?.name ?? "device"} for FIT exports. Change in settings.`;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {result && <Result ok={result.ok}>{result.message}</Result>}
      <button type="button" className={button.small} disabled={busy} onClick={() => void go()} title="A FIT file for Garmin Connect, Strava, TrainingPeaks and other apps">
        {busy ? "Saving…" : "Export FIT"}
      </button>
      {settings?.enabled && <Link href="/settings#fit-export" title={deviceLabel} aria-label={deviceLabel} className="inline-flex h-8 w-8 items-center justify-center text-muted hover:text-ink">
          <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="3" y="2" width="18" height="20" rx="3" />
            <circle cx="7.5" cy="14.5" r="2" /><circle cx="16.5" cy="14.5" r="2" />
            <path d="m7.5 14.5 3-5 2.5 5H7.5m5.5 0 3.5-5h-2M10 8h2M9 19h6" />
          </svg>
        </Link>}
    </div>
  );
}

export function ExportEverythingButton() {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Outcome>(null);
  async function go() {
    setBusy(true);
    setResult(null);
    try {
      const zip = await exportEverything();
      const to = await saveBytes(`Lactic export ${new Date().toISOString().slice(0, 10)}.zip`, zip, { name: "Zip archive", extensions: ["zip"] });
      if (to) setResult({ ok: true, message: `Saved to ${to}.` });
    } catch (e) {
      setResult({ ok: false, message: message(e) });
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button type="button" className={button.small} disabled={busy} onClick={() => void go()}>
        {busy ? "Exporting…" : "Export everything…"}
      </button>
      {result && <Result ok={result.ok}>{result.message}</Result>}
    </>
  );
}
