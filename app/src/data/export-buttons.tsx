// Export buttons: one ride's FIT file on its page, everything in Settings → Your data.

import { useEffect, useState } from "react";
import Link from "next/link";
import { button, Result } from "@/components/ui";
import { exportEverything, rideFitWithDefaults, saveBytes } from "./export";
import { GARMIN_MODELS, getFitExportSettings, type FitExportSettings } from "./fit-export-settings";

/* Lucide watch icon, ISC License, Copyright (c) 2026 Lucide Icons and Contributors.
 * Permission to use, copy, modify, and/or distribute this software for any purpose with or without
 * fee is hereby granted, provided that the above copyright notice and this permission notice appear
 * in all copies. THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH
 * REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO
 * EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR
 * ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF
 * CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR
 * PERFORMANCE OF THIS SOFTWARE. */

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
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 10v2.2l1.6 1" />
            <path d="m16.13 7.66-.81-4.05a2 2 0 0 0-2-1.61h-2.68a2 2 0 0 0-2 1.61l-.78 4.05" />
            <path d="m7.88 16.36.8 4a2 2 0 0 0 2 1.61h2.72a2 2 0 0 0 2-1.61l.81-4.05" />
            <circle cx="12" cy="12" r="6" />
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
