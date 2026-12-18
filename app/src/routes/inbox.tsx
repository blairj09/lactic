// A course file (GPX, TCX or FIT) shared into the phone app: "Open in Lactic" or the share sheet on
// an iPhone, Share or Open with on Android. The core holds it (src-tauri/src/route_inbox.rs) until
// this takes it, keeps it as one of the rider's routes (synced to the computer like the rest) and
// opens Ride on the Virtual route tab with it picked. Mid-ride it's only kept; Ride lists it after.

import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { saveRouteFile } from "@/app/ride/actions";
import { experiments } from "@/lib/experiments";
import { isRiding } from "@/lib/live-ride";
import { saveExperiments } from "~/settings/experiments";
import { invoke, isDesktop, isPhone, listen } from "~/platform/native";

interface RouteFile {
  name: string;
  /** base64 */
  data: string;
}

export function RouteInbox() {
  const navigate = useNavigate();
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (!isDesktop || !isPhone()) return;
    let busy = false;
    const check = async () => {
      if (busy) return;
      busy = true;
      try {
        const file = await invoke<RouteFile | null>("route_file_take").catch(() => null);
        if (!file) return;
        const result = await saveRouteFile(file.name, file.data);
        if (!result.ok) return setProblem(result.message);
        setProblem(null);
        // Sharing a course in is asking to ride it, so the Virtual route tab comes on with it.
        const on = experiments();
        if (!on.virtual_routes) await saveExperiments({ ...on, virtual_routes: true });
        if (!isRiding()) navigate(`/ride?route=${result.id}`);
      } finally {
        busy = false;
      }
    };
    void check();
    const onVisible = () => document.visibilityState === "visible" && void check();
    document.addEventListener("visibilitychange", onVisible);
    const stop = listen("lactic:route-file", () => void check());
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      void stop.then((s) => s());
    };
  }, [navigate]);

  if (!problem) return null;
  return (
    <div role="alert" className="fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+5rem)] z-50 flex items-start gap-3 rounded-lg bg-ink px-4 py-3 text-sm text-[var(--ground)] shadow-lg">
      <span className="flex-1">{problem}</span>
      <button type="button" className="font-medium" onClick={() => setProblem(null)}>
        OK
      </button>
    </div>
  );
}
