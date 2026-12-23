"use client";

// Doing a Hyrox session: each run and station timed as you tap Done, against what your goal time asks
// of it, then how hard it was. Kept on the device until Save, so leaving the screen loses nothing.

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { clock } from "@/lib/engine/hyrox";
import { stepLabel, stepSeconds, type HyroxWorkout } from "@/lib/engine/hyrox-workouts";
import { splitsOf, summarize } from "@/lib/engine/hyrox-session";
import { PageHeader, Result, button } from "@/components/ui";
import { finishHyrox } from "./actions";

const KEY = "lactic.hyrox.draft";

interface Draft {
  workout: HyroxWorkout;
  extraId: string | null;
  startedAt: string;
  /** Seconds each finished step took. */
  splits: number[];
  /** When the current step started (ms). */
  stepStart: number;
}

function stored(): Draft | null {
  try {
    const d = JSON.parse(localStorage.getItem(KEY) ?? "null") as Draft | null;
    return d && Array.isArray(d.splits) && d.workout?.steps ? d : null;
  } catch {
    return null;
  }
}
const store = (d: Draft | null) => (d ? localStorage.setItem(KEY, JSON.stringify(d)) : localStorage.removeItem(KEY));

const signed = (s: number) => `${s > 0 ? "+" : "-"}${clock(Math.abs(s))}`;

export default function Runner({ workout, extraId, goalSeconds, goalName }: { workout: HyroxWorkout; extraId: string | null; goalSeconds: number | null; goalName: string | null }) {
  const router = useRouter();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [effort, setEffort] = useState(workout.effort);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  // Carry on with the session in progress when it's this one.
  useEffect(() => {
    const d = stored();
    if (d && d.workout.id === workout.id && d.extraId === extraId) setDraft(d);
  }, [workout.id, extraId]);
  useEffect(() => store(draft), [draft]);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);

  const steps = draft?.workout.steps ?? workout.steps;
  const target = (i: number) => (goalSeconds && (steps[i].kind === "run" || steps[i].kind === "station") ? stepSeconds(steps[i], goalSeconds) : null);
  const at = draft ? draft.splits.length : -1;
  const done = draft !== null && at >= steps.length;
  const elapsed = draft && !done ? (now - draft.stepStart) / 1000 : 0;

  const begin = () => setDraft({ workout, extraId, startedAt: new Date().toISOString(), splits: [], stepStart: Date.now() });
  const next = () => {
    navigator.vibrate?.(80);
    setDraft((d) => (d ? { ...d, splits: [...d.splits, (Date.now() - d.stepStart) / 1000], stepStart: Date.now() } : d));
  };
  const undo = () => setDraft((d) => (d && d.splits.length ? { ...d, splits: d.splits.slice(0, -1), stepStart: d.stepStart - d.splits[d.splits.length - 1] * 1000 } : d));
  // Ends here: the step under way counts as done.
  const finishEarly = () => setDraft((d) => (d ? { ...d, workout: { ...d.workout, steps: d.workout.steps.slice(0, d.splits.length + 1) }, splits: [...d.splits, (Date.now() - d.stepStart) / 1000] } : d));
  const discard = () => {
    setDraft(null);
    router.push("/");
  };
  const save = () =>
    start(async () => {
      if (!draft) return;
      const record = { workout: draft.workout, splits: splitsOf(draft.workout, draft.splits), goalSeconds };
      const r = await finishHyrox({ extraId: draft.extraId, startedAt: draft.startedAt, effort, record });
      if (!r.ok) return setError(r.message);
      setDraft(null);
      store(null);
      router.push(`/rides/${r.id}`);
    });

  const totalSoFar = (draft?.splits.reduce((t, s) => t + s, 0) ?? 0) + elapsed;
  const current = draft && !done ? steps[at] : null;
  const currentTarget = current ? target(at) : null;
  const upNext = draft && at + 1 < steps.length ? stepLabel(steps[at + 1]) : null;

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <PageHeader
        title={draft?.workout.name ?? workout.name}
        line={goalSeconds && goalName ? `Targets from your ${clock(goalSeconds)} goal for ${goalName}.` : workout.about}
      />

      {!draft && (
        <button type="button" className={`${button.primary} w-full py-3 text-base`} onClick={begin}>
          Start
        </button>
      )}

      {current && (
        <section className="space-y-3 rounded-lg border border-line bg-surface p-5">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">
            Step {at + 1} of {steps.length} · {clock(totalSoFar)}
          </p>
          <div className="num text-5xl font-semibold tabular-nums">{clock(elapsed)}</div>
          <p className="text-base font-medium">
            {stepLabel(current)}
            {currentTarget !== null && <span className="num font-normal text-muted"> · target {clock(currentTarget)}</span>}
          </p>
          {current.kind !== "station" && current.cue && <p className="text-sm text-muted">{current.cue}</p>}
          <button type="button" className={`${button.primary} w-full py-3 text-base`} onClick={next}>
            {upNext ? `Done → ${upNext}` : "Done"}
          </button>
          <div className="flex gap-2">
            {at > 0 && (
              <button type="button" className={button.ghost} onClick={undo}>
                Undo last split
              </button>
            )}
            <button type="button" className={`${button.ghost} ml-auto`} onClick={finishEarly}>
              Finish now
            </button>
          </div>
        </section>
      )}

      {done && draft && <Finish draft={draft} goalSeconds={goalSeconds} effort={effort} setEffort={setEffort} save={save} discard={discard} pending={pending} />}
      {error && <Result ok={false}>{error}</Result>}

      <ol className="divide-y divide-rule text-sm">
        {steps.map((s, i) => {
          const took = draft?.splits[i];
          const t = target(i);
          return (
            <li key={i} className={`flex items-baseline gap-3 py-2 ${i === at ? "font-semibold" : took !== undefined ? "text-muted" : ""}`}>
              <span className={`inline-block h-2 w-2 shrink-0 rounded-full ${s.kind === "run" ? "bg-positive" : s.kind === "station" ? "bg-warning" : "bg-line"}`} />
              <span>{stepLabel(s)}</span>
              <span className="num ml-auto tabular-nums">
                {took !== undefined ? clock(took) : t !== null ? <span className="text-faint">{clock(t)}</span> : ""}
                {took !== undefined && t !== null && <span className={took - t > 0 ? " text-negative" : " text-positive"}> {signed(Math.round(took - t))}</span>}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function Finish({
  draft,
  goalSeconds,
  effort,
  setEffort,
  save,
  discard,
  pending,
}: {
  draft: Draft;
  goalSeconds: number | null;
  effort: number;
  setEffort: (n: number) => void;
  save: () => void;
  discard: () => void;
  pending: boolean;
}) {
  const s = summarize({ workout: draft.workout, splits: splitsOf(draft.workout, draft.splits), goalSeconds });
  return (
    <section className="space-y-4 rounded-lg border border-line bg-surface p-5">
      <div>
        <div className="num text-3xl font-semibold">{clock(s.total)}</div>
        <p className="num text-sm text-muted">
          Running {clock(s.running)} · stations {clock(s.stations)}
        </p>
      </div>
      {s.slowest.length > 0 && (
        <p className="text-sm">
          Most time lost: {s.slowest.map((r) => `${r.label} ${signed(r.gap!)}`).join(", ")}
        </p>
      )}
      <div className="space-y-1">
        <div className="text-sm">How hard was it?</div>
        <div className="grid grid-cols-10 gap-1">
          {Array.from({ length: 10 }, (_, k) => k + 1).map((n) => (
            <button
              key={n}
              type="button"
              aria-pressed={effort === n}
              onClick={() => setEffort(n)}
              className="h-9 rounded-md bg-raised text-sm aria-pressed:bg-accent aria-pressed:font-medium aria-pressed:text-white"
            >
              {n}
            </button>
          ))}
        </div>
      </div>
      <div className="flex gap-2">
        <button type="button" className={button.primary} disabled={pending} onClick={save}>
          {pending ? "Saving…" : "Save"}
        </button>
        <button type="button" className={button.ghost} disabled={pending} onClick={discard}>
          Discard
        </button>
      </div>
    </section>
  );
}
