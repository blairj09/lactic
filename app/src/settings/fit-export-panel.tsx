import { useEffect, useState } from "react";
import { button, Field, input, Result } from "@/components/ui";
import Select from "@/components/select";
import { GARMIN_MODELS, getFitExportSettings, saveFitExportSettings, type FitExportSettings } from "~/data/fit-export-settings";

export function FitExportPanel() {
  const [settings, setSettings] = useState<FitExportSettings | null>(null);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  useEffect(() => { void getFitExportSettings().then(setSettings); }, []);
  if (!settings) return null;
  async function save() {
    try {
      await saveFitExportSettings(settings!);
      setResult({ ok: true, message: "Saved." });
    } catch (error) {
      setResult({ ok: false, message: error instanceof Error ? error.message : String(error) });
    }
  }
  return (
    <div className="space-y-4 sm:col-span-2">
      <label className="flex items-start gap-3 text-sm">
        <input type="checkbox" className="mt-0.5" checked={settings.enabled} onChange={(e) => { setSettings({ ...settings, enabled: e.target.checked }); setResult(null); }} />
        <span><span className="block font-medium">Export rides with a Garmin device identity</span><span className="text-muted">Use this identity when exporting a ride as a FIT file.</span></span>
      </label>
      {settings.enabled && <GarminDeviceFields settings={settings} onChange={(next) => { setSettings(next); setResult(null); }} />}
      {settings.enabled && <p className="text-sm text-muted">Garmin upload, device recognition, training metrics and challenge credit are not guaranteed.</p>}
      <div className="flex items-center gap-3"><button type="button" className={button.small} onClick={() => void save()}>Save</button>{result && <Result ok={result.ok}>{result.message}</Result>}</div>
    </div>
  );
}

/** The Garmin model and unit ID, shared by FIT export and Garmin Connect uploads. */
export function GarminDeviceFields({ settings, onChange }: { settings: FitExportSettings; onChange: (next: FitExportSettings) => void }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Garmin model" className="min-w-0"><Select aria-label="Garmin model" className={`${input} w-full min-w-0`} value={settings.product} onChange={(value) => onChange({ ...settings, product: Number(value) })}>
        {GARMIN_MODELS.map((model) => <option key={model.product} value={model.product}>{model.name}</option>)}
      </Select></Field>
      <Field className="min-w-0" label="Unit ID (optional)" hint="Use the unit ID of a matching device you own."><input className={`${input} w-full min-w-0`} type="text" inputMode="numeric" value={settings.unitId} onChange={(e) => onChange({ ...settings, unitId: e.target.value })} /></Field>
    </div>
  );
}
