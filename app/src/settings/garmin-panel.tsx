// Settings → Connections → Garmin Connect: sign in once on Garmin's page, and rides recorded here
// upload to Garmin Connect with their workout's name, optionally as a Garmin device.

import { useEffect, useState } from "react";
import { button, Result } from "@/components/ui";
import { Section } from "@/app/settings/settings-form";
import { isDesktop, openExternal } from "~/platform/native";
import {
  connectGarmin,
  disconnectGarmin,
  garminActivityUrl,
  garminUploader,
  loadGarmin,
  recentGarminUploads,
  setGarminOptions,
  type GarminConnection,
  type GarminUpload,
} from "~/integrations/garmin";
import { syncNow } from "~/integrations/background";
import { getFitExportSettings, saveFitExportSettings, type FitExportSettings } from "~/data/fit-export-settings";
import { GarminDeviceFields } from "./fit-export-panel";

const STATUS: Record<GarminUpload["status"], string> = {
  pending: "Waiting to go",
  sending: "Sending",
  processing: "Garmin is processing it",
  sent: "Uploaded",
  skipped: "Skipped",
  failed: "Couldn't upload",
};

export function GarminSection() {
  return (
    <Section id="garmin" title="Garmin Connect" description="Uploads rides you record here to your Garmin Connect, named after the workout.">
      <div className="sm:col-span-2">
        <GarminPanel />
      </div>
    </Section>
  );
}

export function GarminPanel() {
  const [connection, setConnection] = useState<GarminConnection | null | undefined>(undefined);
  const [uploader, setUploader] = useState<Awaited<ReturnType<typeof garminUploader>> | null>(null);
  const [uploads, setUploads] = useState<GarminUpload[]>([]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  const reload = async () => {
    const c = await loadGarmin();
    setConnection(c);
    setUploads(c ? await recentGarminUploads() : []);
  };

  useEffect(() => {
    void reload();
    void garminUploader().then(setUploader);
  }, []);

  async function connect() {
    setBusy(true);
    setResult({ ok: true, message: "Sign in to Garmin in the window that opened." });
    try {
      const c = await connectGarmin();
      setConnection(c);
      setResult({ ok: true, message: `Connected${c.name ? ` as ${c.name}` : ""}. Your next ride goes to Garmin Connect when you save it.` });
    } catch (e) {
      setResult({ ok: false, message: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  }

  async function disconnect() {
    setBusy(true);
    try {
      await disconnectGarmin();
      setResult({ ok: true, message: "Disconnected. Rides already on Garmin Connect stay there." });
      await reload();
    } catch (e) {
      setResult({ ok: false, message: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  }

  async function retry() {
    setBusy(true);
    const r = await syncNow("garmin");
    if (r) setResult(r);
    await reload();
    setBusy(false);
  }

  if (!isDesktop) return <p className="text-sm text-muted">Garmin Connect connects in the desktop app.</p>;
  if (connection === undefined || uploader === null) return null;
  if (uploader === "nowhere") return <p className="text-sm text-muted">Garmin Connect connects in Lactic on your computer.</p>;
  const viaComputer = uploader === "computer";

  const caveat = (
    <p className="text-muted">
      Garmin doesn&apos;t offer apps a way to add rides, so Lactic signs in the way Garmin Connect&apos;s own app does. Garmin can change that at any time, and uploads stop until Lactic catches up.
    </p>
  );

  if (!connection)
    return (
      <div className="space-y-3 text-sm">
        {caveat}
        {!viaComputer && (
          <button type="button" className={button.primary} onClick={() => void connect()} disabled={busy}>
            Connect Garmin Connect
          </button>
        )}
        {result && <Result ok={result.ok}>{result.message}</Result>}
      </div>
    );

  return (
    <div className="space-y-4 text-sm">
      <p>
        Connected{connection.name ? ` as ${connection.name}` : ""}.
        {viaComputer && <span className="text-muted"> Your computer uploads this phone&apos;s rides once they sync.</span>}
      </p>
      {connection.needsReconnect && (
        <div role="alert" className="space-y-2 rounded-lg border border-line bg-raised p-3">
          <p className="font-medium">Garmin Connect signed Lactic out.</p>
          <p className="text-muted">Connect again and the rides waiting will go.</p>
          {!viaComputer && (
            <button type="button" className={button.primary} onClick={() => void connect()} disabled={busy}>
              Connect Garmin Connect
            </button>
          )}
        </div>
      )}
      <label className="flex items-start gap-3">
        <input
          type="checkbox"
          className="mt-0.5"
          checked={connection.uploadRides}
          onChange={async (e) => {
            const on = e.target.checked;
            setConnection({ ...connection, uploadRides: on });
            await setGarminOptions({ uploadRides: on });
          }}
        />
        <span>
          <span className="block font-medium">Upload rides recorded here</span>
          <span className="text-muted">If Zwift or another app also uploads your rides to Garmin Connect, turn its upload off, or each ride shows up twice.</span>
        </span>
      </label>
      {connection.uploadRides && <DeviceIdentity connection={connection} onChange={setConnection} />}
      {uploads.length > 0 && (
        <div className="space-y-1.5">
          <p className="font-medium">Recent rides</p>
          <ul className="space-y-1">
            {uploads.map((u) => (
              <li key={u.activityId} className="flex flex-wrap items-baseline justify-between gap-x-4">
                <span className="truncate">{u.name ?? "Ride"}</span>
                <span className="text-muted">
                  {u.garminId && u.status === "sent" ? (
                    <a className="underline underline-offset-4 hover:text-ink" href={garminActivityUrl(u.garminId)} onClick={(e) => (e.preventDefault(), void openExternal(garminActivityUrl(u.garminId!)))}>
                      {STATUS[u.status]} · View on Garmin Connect
                    </a>
                  ) : (
                    <>
                      {STATUS[u.status]}
                      {u.error && u.status !== "sent" ? `: ${u.error}` : ""}
                    </>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {caveat}
      <div className="flex flex-wrap gap-2">
        {!viaComputer && uploads.some((u) => u.status === "pending" || u.status === "processing") && (
          <button type="button" className={button.secondary} onClick={() => void retry()} disabled={busy}>
            Send now
          </button>
        )}
        <button type="button" className={button.ghost} onClick={() => void disconnect()} disabled={busy}>
          Disconnect Garmin Connect
        </button>
      </div>
      {result && <Result ok={result.ok}>{result.message}</Result>}
    </div>
  );
}

/** Upload as a Garmin device: the model and unit ID are the ones FIT export uses. */
function DeviceIdentity({ connection, onChange }: { connection: GarminConnection; onChange: (c: GarminConnection) => void }) {
  const [device, setDevice] = useState<FitExportSettings | null>(null);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  useEffect(() => void getFitExportSettings().then(setDevice), []);

  async function save() {
    try {
      await saveFitExportSettings(device!);
      setResult({ ok: true, message: "Saved." });
    } catch (e) {
      setResult({ ok: false, message: e instanceof Error ? e.message : String(e) });
    }
  }

  return (
    <div className="space-y-3">
      <label className="flex items-start gap-3">
        <input
          type="checkbox"
          className="mt-0.5"
          checked={connection.useDevice}
          onChange={async (e) => {
            const on = e.target.checked;
            onChange({ ...connection, useDevice: on });
            await setGarminOptions({ useDevice: on });
          }}
        />
        <span>
          <span className="block font-medium">Upload as a Garmin device</span>
          <span className="text-muted">Garmin Connect may then work out Training Effect and training load. That isn&apos;t guaranteed.</span>
        </span>
      </label>
      {connection.useDevice && device && (
        <div className="space-y-3 pl-7">
          <GarminDeviceFields settings={device} onChange={(next) => (setDevice(next), setResult(null))} />
          <p className="text-muted">FIT export uses this model and unit ID too.</p>
          <div className="flex items-center gap-3">
            <button type="button" className={button.small} onClick={() => void save()}>
              Save
            </button>
            {result && <Result ok={result.ok}>{result.message}</Result>}
          </div>
        </div>
      )}
    </div>
  );
}
