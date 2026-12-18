// The Garmin Connect link in a ride page's line under the title: "Upload to Garmin" sends an
// earlier ride recorded here (or one that didn't go), "View on Garmin Connect" opens it once it's
// there. Only with Garmin Connect connected.

import { useEffect, useState } from "react";
import { openExternal } from "~/platform/native";
import { garminActivityUrl, garminUploadFor, loadGarmin, uploadRideToGarmin, type GarminUpload } from "~/integrations/garmin";

const LINK = "underline decoration-rule underline-offset-2 hover:text-ink disabled:no-underline disabled:hover:text-inherit";

export function GarminRideLink({ rideId }: { rideId: string }) {
  const [connected, setConnected] = useState(false);
  const [upload, setUpload] = useState<GarminUpload | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    const read = async () => {
      const [c, u] = await Promise.all([loadGarmin(), garminUploadFor(rideId)]);
      if (!live) return;
      setConnected(!!c && !c.needsReconnect);
      setUpload(u);
    };
    void read();
    // Follow it while it's on its way.
    const timer = setInterval(() => void read(), 15_000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [rideId]);

  if (!connected) return null;

  if (upload?.status === "sent" && upload.garminId) {
    const url = garminActivityUrl(upload.garminId);
    return (
      <>
        {" · "}
        <a href={url} target="_blank" rel="noreferrer" className={LINK} onClick={(e) => (e.preventDefault(), void openExternal(url))}>
          View on Garmin Connect
        </a>
      </>
    );
  }
  const going = !!upload && ["pending", "sending", "processing"].includes(upload.status);
  const label = going ? "Uploading to Garmin…" : upload?.status === "failed" ? "Try Garmin again" : "Upload to Garmin";

  return (
    <>
      {" · "}
      <button
        type="button"
        className={LINK}
        disabled={busy || going}
        title={upload?.status === "failed" ? (upload.error ?? undefined) : undefined}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            await uploadRideToGarmin(rideId);
            setUpload(await garminUploadFor(rideId));
          } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        {label}
      </button>
      {error && <span className="text-negative"> ({error})</span>}
    </>
  );
}
