// "Unfinished ride": a ride Lactic closed during (a crash, a force quit, a flat battery) or that
// ended without the rider choosing Save or Discard. The ride screen keeps a copy every 15 s
// (checkpoint-store.ts); the next open offers it here. A dialog on a computer, a sheet on a phone.
// A ride kept for an update's restart (resume-store.ts) isn't offered: Ride reopens on it instead.

import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { Result, button } from "@/components/ui";
import { formatTime } from "@/lib/format";
import { summarizeCheckpoint, type RideCheckpoint } from "@/lib/ride/checkpoint";
import { saveAppRide } from "@/app/actions";
import { saveRideFeedback } from "@/app/ride-feedback";
import RideSurvey, { feltLine, skipRide, type SurveyAnswers } from "@/app/ride-survey";
import KeepOrDiscard, { RideNumbers } from "@/app/ride/keep-or-discard";
import { isPhone } from "~/platform/native";
import { checkpointFor, clearCheckpoint, unsavedRides } from "./checkpoint-store";
import { takeResume } from "./resume-store";

export function RecoverRide() {
  const [rides, setRides] = useState<RideCheckpoint[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The ride just saved here: its page's id and how it felt, until Done. */
  const [saved, setSaved] = useState<{ rideId: string | null; felt: SurveyAnswers | null } | null>(null);
  const navigate = useNavigate();
  /** How it felt, answered in the prompt: saved with the ride. */
  const answers = useRef<SurveyAnswers | null>(null);
  const onAnswers = useMemo(() => (a: SurveyAnswers | null) => void (answers.current = a), []);

  // Once, as Lactic opens: nothing is riding yet, so every copy is from an earlier run.
  useEffect(() => {
    void (async () => {
      // Restarted into an update mid-ride: back onto the ride, paused where it was.
      const marker = await takeResume().catch(() => null);
      const kept = marker && (await checkpointFor(marker.startedAt).catch(() => null));
      const resuming = marker && kept?.resume ? marker.startedAt : null;
      if (resuming) navigate(`/ride?resume=${encodeURIComponent(resuming)}`, { replace: true });
      const rides = await unsavedRides();
      setRides(rides.filter((r) => r.startedAt !== resuming));
    })().catch((e: unknown) => console.error("Couldn't read unfinished rides:", e));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, as Lactic opens
  }, []);

  const ride = rides[0];
  if (!ride) return null;
  const next = () => {
    setError(null);
    setSaved(null);
    answers.current = null;
    setRides((r) => r.slice(1));
  };
  const save = async () => {
    setSaving(true);
    setError(null);
    const result = await saveAppRide(ride).catch((e: unknown) => ({ ok: false as const, message: e instanceof Error ? e.message : String(e), rideId: undefined }));
    setSaving(false);
    if (!result.ok) return setError(result.message);
    // The ride is saved either way; a failed answer only means the survey asks again on its page.
    if (answers.current) await saveRideFeedback({ appStartedAt: ride.startedAt, ...answers.current }).catch(() => undefined);
    await clearCheckpoint(ride.startedAt);
    // Asked once: not again on Today.
    if (!answers.current && result.rideId) skipRide(result.rideId);
    setSaved({ rideId: result.rideId ?? null, felt: answers.current });
  };
  const discard = async () => {
    await clearCheckpoint(ride.startedAt);
    next();
  };

  const phone = isPhone();
  return (
    <div className={`fixed inset-0 z-50 flex bg-black/50 ${phone ? "items-end" : "items-center justify-center px-6"}`}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="recover-title"
        className={`max-h-full w-full space-y-4 overflow-y-auto border border-line bg-surface shadow-2xl ${
          phone ? "rounded-t-2xl px-5 pt-5 pb-[max(env(safe-area-inset-bottom),20px)]" : "max-w-md rounded-xl p-6"
        }`}
      >
        <div className="space-y-1">
          <h2 id="recover-title" className="text-xl font-semibold tracking-tight">
            {saved ? "Ride saved" : "Unfinished ride"}
          </h2>
          <p className="text-muted">{saved ? [`From ${when(ride.startedAt)}`, saved.felt && feltLine(saved.felt)].filter(Boolean).join(" · ") : `Lactic closed before you saved this ride from ${when(ride.startedAt)}.`}</p>
        </div>
        <RideShape ride={ride} />
        <Numbers ride={ride} />
        {saved ? (
          <div className="flex flex-wrap items-center gap-2.5">
            <button type="button" className={`${button.primary} ${phone ? "w-full" : ""}`} onClick={next}>
              Done
            </button>
            {saved.rideId && (
              <button
                type="button"
                className={`${button.secondary} ${phone ? "w-full" : ""}`}
                onClick={() => {
                  next();
                  navigate(`/rides/${saved.rideId}`);
                }}
              >
                See the ride
              </button>
            )}
          </div>
        ) : (
          <>
        <RideSurvey key={ride.startedAt} ride={{ appStartedAt: ride.startedAt }} name={ride.name} question="How did it feel?" onAnswers={onAnswers} narrow />
        {error && <Result ok={false}>{error}</Result>}
        <KeepOrDiscard saving={saving} onSave={() => void save()} onDiscard={() => void discard()} stacked={phone} />
          </>
        )}
      </div>
    </div>
  );
}

function Numbers({ ride }: { ride: RideCheckpoint }) {
  const s = summarizeCheckpoint(ride);
  return (
    <RideNumbers
      items={[
        { label: "Time", value: formatTime(s.seconds) },
        { label: "Avg power", value: s.power === null ? null : String(s.power), unit: "W" },
        { label: "Ride", value: ride.name },
      ]}
    />
  );
}

/** "Thu, Dec 11 at 6:42 PM", or "today at 6:42 PM". */
function when(iso: string): string {
  const d = new Date(iso);
  const time = d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  if (d.toDateString() === new Date().toDateString()) return `today at ${time}`;
  return `${d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })} at ${time}`;
}

/** What was asked (shaded) and the power ridden (a line), second by second. */
function RideShape({ ride }: { ride: RideCheckpoint }) {
  const { target, power, top, n } = useMemo(() => {
    const n = ride.watts.length;
    const step = Math.max(1, Math.round(n / 300));
    const pick = <T,>(values: T[]) => values.filter((_, i) => i % step === 0);
    // Power, averaged over each step so the line reads as effort, not noise.
    const power = pick(ride.watts).map((_, j) => {
      const slice = ride.watts.slice(j * step, j * step + step);
      return slice.reduce((a, b) => a + b, 0) / slice.length;
    });
    const target = pick(ride.target);
    const top = Math.max(100, ...power, ...target.map((t) => t ?? 0)) * 1.1;
    return { target, power, top, n: power.length };
  }, [ride]);
  const x = (i: number) => (i / Math.max(n - 1, 1)) * 100;
  const y = (w: number) => 100 - (w / top) * 100;
  const area = target.some((t) => t !== null)
    ? `M0,100 ${target.map((t, i) => `L${x(i).toFixed(2)},${y(t ?? 0).toFixed(2)}`).join(" ")} L100,100 Z`
    : null;
  return (
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="h-24 w-full text-ink" aria-hidden>
      {area && <path d={area} className="fill-accent-soft" />}
      <polyline points={power.map((w, i) => `${x(i).toFixed(2)},${y(w).toFixed(2)}`).join(" ")} fill="none" stroke="currentColor" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
