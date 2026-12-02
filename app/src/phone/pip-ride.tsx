// Android's floating ride window: Lactic itself shrunk into picture in picture (Kotlin turns on
// auto-enter while a ride is live), so the web view draws this compact ride in place of the page.
// The iPhone draws the same window natively (RidePip.swift). Shows only in a window that small.

import { useEffect, useState, useSyncExternalStore } from "react";
import type { LiveActivityState } from "@/lib/ride/live-activity";
import { os } from "~/platform/native";
import { shownRide, watchShownRide } from "./live-activity";

/** Small enough to be the floating window (a landscape phone is taller than this). */
const PIP_QUERY = "(max-height: 260px) and (max-width: 720px)";

function useTiny(): boolean {
  const [tiny, setTiny] = useState(() => typeof window !== "undefined" && window.matchMedia(PIP_QUERY).matches);
  useEffect(() => {
    const q = window.matchMedia(PIP_QUERY);
    const on = () => setTiny(q.matches);
    q.addEventListener("change", on);
    return () => q.removeEventListener("change", on);
  }, []);
  return tiny;
}

function clock(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  const mm = String(Math.floor((s % 3600) / 60)).padStart(s >= 3600 ? 2 : 1, "0");
  const ss = String(s % 60).padStart(2, "0");
  return s >= 3600 ? `${Math.floor(s / 3600)}:${mm}:${ss}` : `${mm}:${ss}`;
}

const TONE: Record<string, { color: string; arrow: string }> = {
  under: { color: "#E5A93B", arrow: "▲" },
  over: { color: "#FF8A80", arrow: "▼" },
  on: { color: "#7EE0A0", arrow: "✓" },
};
const zone = (step: number | null) => (step ? `var(--zone-${Math.min(7, Math.max(1, step))})` : "#737373");

export function PipRide() {
  const tiny = useTiny();
  const ride = useSyncExternalStore(watchShownRide, shownRide, () => null);
  const [now, setNow] = useState(() => Date.now());
  const show = tiny && os() === "android" && ride !== null;
  useEffect(() => {
    if (!show) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [show]);
  if (!show || !ride) return null;
  return <PipView ride={ride} now={now} />;
}

/** The window itself, sized to the viewport (exported for screenshots). */
export function PipView({ ride, now }: { ride: LiveActivityState; now: number }) {
  const nowS = now / 1000;
  const riding = ride.phase === "riding";
  const free = ride.interval === null && ride.counter === null;
  const tone = ride.tone ? TONE[ride.tone] : undefined;
  const dim = "rgba(255,255,255,0.62)";
  const big = free ? (ride.target ?? clock(riding && ride.started !== null ? nowS - ride.started : ride.elapsed)) : riding && ride.intervalEnd !== null ? clock(ride.intervalEnd - nowS) : clock(ride.intervalLeft);
  const left = riding && ride.rideEnd !== null ? ride.rideEnd - nowS : ride.rideLeft;
  // The last seconds before a change: the edge lights up and Next stands out.
  const soon = riding && !free && ride.next !== null && ride.intervalEnd !== null && ride.intervalEnd - nowS <= 10;
  return (
    <div
      className="fixed inset-0 z-[1000] flex flex-col justify-between overflow-hidden"
      style={{ background: "#0f0f10", color: "#fff", padding: "6vh 5vw", fontVariantNumeric: "tabular-nums", lineHeight: 1.1, boxShadow: soon ? "inset 0 0 0 1.6vh #E5A93B" : undefined }}
    >
      <div className="flex items-center justify-between" style={{ fontSize: "9.5vh", fontWeight: 600 }}>
        <span className="flex min-w-0 items-center" style={{ gap: "2vw" }}>
          <span style={{ width: "6vh", height: "6vh", borderRadius: "1.2vh", background: zone(ride.step), flex: "none" }} />
          <span className="truncate">{ride.interval ?? ride.title}</span>
        </span>
        <span style={{ color: dim, fontWeight: 400 }}>{ride.counter?.replace("Interval ", "") ?? ride.place ?? ""}</span>
      </div>
      {ride.phase === "ready" || ride.phase === "done" ? (
        <div>
          <div style={{ fontSize: "17vh", fontWeight: 700 }}>{ride.phase === "done" ? "Workout done" : "Pedal to start"}</div>
          {ride.note && <div style={{ fontSize: "8vh", color: dim }}>{ride.note}</div>}
        </div>
      ) : (
        <div className="flex items-end justify-between">
          <div>
            <div style={{ fontSize: "27vh", fontWeight: 700 }}>{big}</div>
            <div style={{ fontSize: "7.5vh", color: ride.phase === "paused" ? "#E5A93B" : dim }}>{ride.phase === "paused" ? "Paused" : free ? (ride.target ? "target" : "ride time") : "left in interval"}</div>
          </div>
          <div className="text-right">
            {riding && ride.power !== null && (
              <div style={{ fontSize: "20vh", fontWeight: 700, color: tone?.color ?? "#fff" }}>
                {ride.power}
                {tone && <span style={{ fontSize: "12vh" }}> {tone.arrow}</span>}
              </div>
            )}
            {!free && ride.target && <div style={{ fontSize: "7.5vh", color: dim }}>{ride.target.endsWith("W") ? `target ${ride.target}` : ride.target}</div>}
          </div>
        </div>
      )}
      {ride.phase !== "ready" && ride.phase !== "done" && (
        <div>
          {ride.bar.length > 0 && (
            <div className="relative flex" style={{ height: "3.8vh", gap: "0.6vw", marginBottom: "3vh" }}>
              {ride.bar.map((b, i) => (
                <span key={i} style={{ flex: b.share, background: b.step ? zone(b.step) : "#737373" }} />
              ))}
              <span className="absolute" style={{ left: `${ride.at * 100}%`, top: "-1.2vh", bottom: "-1.2vh", width: "0.7vw", background: "#fff" }} />
            </div>
          )}
          <div className="flex justify-between" style={{ fontSize: "7.5vh", color: "rgba(255,255,255,0.85)" }}>
            <span className="truncate" style={soon ? { color: "#fff", fontWeight: 600 } : undefined}>{ride.next ? `Next: ${ride.next}` : free ? "" : "Last interval"}</span>
            {!free && <span style={{ color: dim, marginLeft: "3vw" }}>{clock(left)}</span>}
          </div>
        </div>
      )}
    </div>
  );
}
