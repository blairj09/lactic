// Export buttons: one ride's FIT file on its page, everything in Settings → Your data.

import { useState } from "react";
import { button, input, Result } from "@/components/ui";
import { exportEverything, rideFit, saveBytes } from "./export";

type Outcome = { ok: boolean; message: string } | null;
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function ExportRideButton({ id }: { id: string }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Outcome>(null);
  const [model, setModel] = useState("3122");
  const [unitId, setUnitId] = useState("");
  async function go(emulate = false) {
    const unit = unitId.trim();
    if (emulate && unit && (!/^\d+$/.test(unit) || Number(unit) < 1 || Number(unit) > 0xffffffff)) {
      setResult({ ok: false, message: "Enter a unit ID between 1 and 4294967295." });
      return;
    }
    setBusy(true);
    setResult(null);
    try {
      const file = await rideFit(id, emulate ? { product: Number(model), unitId: unit ? Number(unit) : undefined } : undefined);
      if (!file) return setResult({ ok: false, message: "This ride has no recorded samples to export." });
      const to = await saveBytes(file.name, file.bytes, { name: "FIT file", extensions: ["fit"] });
      if (to) setResult({ ok: true, message: "Saved." });
    } catch (e) {
      setResult({ ok: false, message: message(e) });
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      {result && <Result ok={result.ok}>{result.message}</Result>}
      <button type="button" className={button.small} disabled={busy} onClick={() => void go()} title="A FIT file for Garmin Connect, Strava, TrainingPeaks and other apps">
        {busy ? "Saving…" : "Export FIT"}
      </button>
      <details className="text-sm">
        <summary className="cursor-pointer">Garmin device emulation</summary>
        <div className="flex flex-wrap items-end gap-2 py-2">
          <label>Garmin model <select className={input} value={model} onChange={(e) => setModel(e.target.value)}>
            <option value="3121">Edge 530</option><option value="3122">Edge 830</option>
            <option value="4061">Edge 540</option><option value="4062">Edge 840</option>
            <option value="2713">Edge 1030</option><option value="3570">Edge 1030 Plus</option>
            <option value="3843">Edge 1040</option><option value="4440">Edge 1050</option>
          </select></label>
          <label>Unit ID (optional) <input className={`${input} w-36`} type="text" inputMode="numeric" value={unitId} onChange={(e) => setUnitId(e.target.value)} /></label>
          <button type="button" className={button.small} disabled={busy} onClick={() => void go(true)}>Export with Garmin identity</button>
        </div>
        <p className="text-muted">Use the unit ID of a matching device you own. Garmin recognition, training metrics and challenge credit are not guaranteed.</p>
      </details>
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
