"use client";

// Logging a strength session set by set: last time's numbers beside each set, a rest timer after each
// ticked set, a PR mark on a new best, then how hard it was. Kept on the device until Finish, so
// leaving the screen loses nothing.

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  EXERCISES,
  MEASURES,
  bestSetIndexes,
  bests,
  holdBestIndexes,
  holdText,
  isKnownExercise,
  measureOf,
  previousSets,
  readHold,
  readSet,
  setMeasure,
  type LiftSet,
  type Measure,
  type PastLift,
} from "@/lib/engine/lifts";
import { LIFT_DRAFT_EVENT, newDraft, storeDraft, storedDraft, type DraftExercise, type DraftSet, type LiftDraft as Draft } from "@/lib/lift-draft";
import { PageHeader, Result, button, input } from "@/components/ui";
import { endLiftOnWatch, pushDraftToWatch, startLiftOnWatch } from "~/phone/watch-lift";
import { useUnits } from "@/lib/use-units";
import { liftKgFromText, liftWeightText, weightUnit, type UnitSystem } from "@/lib/units";
import { finishLift } from "./actions";
import type { LiftRoutine } from "@/lib/engine/lift-routines";

/** The draft to carry on with, or a new one (`fresh`) when there's none for this planned session. */
function loadDraft(planned: Planned | null, routine: LiftRoutine | null, history: PastLift[]): { draft: Draft; fresh: boolean } {
  const saved = storedDraft();
  if (saved && (!planned || saved.extraId === planned.id)) return { draft: saved, fresh: false };
  return { draft: newDraft(planned, planned?.routine ?? routine, history), fresh: true };
}

type Planned = { id: string; name: string; minutes: number; routine?: LiftRoutine | null };

const clock = (seconds: number) => {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${r}` : `${m}:${r}`;
};

const fmtWeight = (kg: number, units: UnitSystem) => (kg === 0 ? "BW" : liftWeightText(kg, units));

/** A hold's time, typed as m:ss or seconds. The draft keeps seconds. */
function TimeInput({ seconds, label, onSeconds, onTyped }: { seconds: string; label: string; onSeconds: (s: string) => void; onTyped: () => void }) {
  const shown = Number(seconds) > 0 ? holdText(Number(seconds)) : "";
  const [typing, setTyping] = useState<string | null>(null);
  return (
    <input
      inputMode="numeric"
      aria-label={label}
      value={typing ?? shown}
      placeholder="0:30"
      onFocus={() => setTyping(shown)}
      onBlur={() => setTyping(null)}
      onChange={(e) => {
        setTyping(e.target.value);
        onSeconds(String(readHold(e.target.value) ?? ""));
        onTyped();
      }}
      className={`${input} num w-full text-center`}
    />
  );
}

const MEASURE_LABEL: Record<Measure, string> = { reps: "Reps", time: "Time", distance: "Distance" };

/** The set as the engine takes it, or null when something's missing. */
const toSet = (ex: DraftExercise, s: DraftSet, m: Measure) =>
  readSet({
    exercise: ex.name,
    kg: s.kg || 0,
    ...(m === "time" ? { seconds: Number(s.seconds) || -1 } : m === "distance" ? { metres: Number(s.metres) || -1 } : { reps: Number(s.reps) }),
  });

/** A set's weight in the rider's units. The draft keeps kg, so while typing, what was typed shows as is. */
function WeightInput({ kg, units, label, onKg }: { kg: string; units: UnitSystem; label: string; onKg: (kg: string) => void }) {
  const shown = kg.trim() === "" || units === "metric" ? kg : Number.isFinite(Number(kg)) ? liftWeightText(Number(kg), units) : kg;
  const [typing, setTyping] = useState<string | null>(null);
  return (
    <input
      inputMode="decimal"
      aria-label={label}
      value={typing ?? shown}
      placeholder="0"
      onFocus={() => setTyping(shown)}
      onBlur={() => setTyping(null)}
      onChange={(e) => {
        const text = e.target.value.replace(",", ".");
        setTyping(text);
        onKg(liftKgFromText(text, units));
      }}
      className={`${input} num w-full text-center`}
    />
  );
}

export default function Logger({ history, planned, routine = null }: { history: PastLift[]; planned: Planned | null; routine?: LiftRoutine | null }) {
  const router = useRouter();
  const units = useUnits();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [adding, setAdding] = useState("");
  const [finishing, setFinishing] = useState(false);
  const [effort, setEffort] = useState(7);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  // The hold being timed, and holds whose time was typed (they tick rather than start a timer).
  const [hold, setHold] = useState<{ ei: number; si: number; start: number } | null>(null);
  const [typed, setTyped] = useState<Set<string>>(() => new Set());

  // Set while taking the Watch's draft, so it isn't sent straight back.
  const fromWatch = useRef(false);
  useEffect(() => {
    const { draft: d, fresh } = loadDraft(planned, routine, history);
    setDraft(d);
    if (fresh) void startLiftOnWatch(d);
    // Once per planned session or routine; history only fills the first draft.
  }, [planned, routine]);
  useEffect(() => {
    if (!draft) return;
    storeDraft(draft);
    if (fromWatch.current) fromWatch.current = false;
    else pushDraftToWatch(draft);
  }, [draft]);
  // Changed or finished on the Watch.
  useEffect(() => {
    const on = (e: Event) => {
      const detail = (e as CustomEvent<{ savedId?: string; discarded?: boolean }>).detail;
      if (detail?.savedId) return router.push(`/rides/${detail.savedId}`);
      if (detail?.discarded) return router.push("/");
      const d = storedDraft();
      if (!d) return;
      fromWatch.current = true;
      setDraft(d);
    };
    window.addEventListener(LIFT_DRAFT_EVENT, on);
    return () => window.removeEventListener(LIFT_DRAFT_EVENT, on);
  }, [router]);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  // A buzz when the rest is up.
  const restLeft = draft?.restEnds ? (draft.restEnds - now) / 1000 : null;
  useEffect(() => {
    if (restLeft !== null && restLeft <= 0 && draft?.restEnds) {
      navigator.vibrate?.(300);
      setDraft((d) => (d ? { ...d, restEnds: null } : d));
    }
  }, [restLeft, draft?.restEnds]);

  // A buzz when a hold reaches its target.
  const holdTarget = hold ? Number(draft?.exercises[hold.ei]?.sets[hold.si]?.seconds) || 0 : 0;
  const held = hold ? (now - hold.start) / 1000 : 0;
  const buzzed = useRef(false);
  useEffect(() => {
    if (!hold) buzzed.current = false;
    else if (holdTarget > 0 && held >= holdTarget && !buzzed.current) {
      buzzed.current = true;
      navigator.vibrate?.([200, 100, 200]);
    }
  }, [hold, held, holdTarget]);

  const before = useMemo(() => bests(history), [history]);
  const known = useMemo(() => {
    const names = new Set(EXERCISES.map((e) => e.name));
    for (const s of history) for (const x of s.sets) names.add(x.exercise);
    return [...names].sort();
  }, [history]);

  if (!draft) return null;
  const update = (change: (d: Draft) => Draft) => setDraft((d) => (d ? { ...change(d), updatedAt: Date.now() } : d));
  const setSet = (ei: number, si: number, change: Partial<DraftSet>) =>
    update((d) => ({ ...d, exercises: d.exercises.map((e, i) => (i !== ei ? e : { ...e, sets: e.sets.map((s, j) => (j !== si ? s : { ...s, ...change })) })) }));

  const measure = (ex: DraftExercise): Measure => ex.measure ?? measureOf(ex.name, history);

  // Every ticked set in order, and which of them is a new best, for the PR marks.
  const ticked: { ei: number; si: number; set: LiftSet }[] = [];
  draft.exercises.forEach((e, ei) =>
    e.sets.forEach((s, si) => {
      const set = s.done ? toSet(e, s, measure(e)) : null;
      if (set) ticked.push({ ei, si, set });
    }),
  );
  const prs = bestSetIndexes(ticked.map((t) => t.set), before);
  const holdPrs = holdBestIndexes(ticked.map((t) => t.set), history);
  const isPr = (ei: number, si: number) => ticked.some((t, k) => t.ei === ei && t.si === si && (prs.has(k) || holdPrs.has(k)));

  const fromLast = (x: LiftSet): DraftSet => ({
    kg: String(x.kg),
    reps: x.reps ? String(x.reps) : "",
    ...(x.seconds ? { seconds: String(x.seconds) } : {}),
    ...(x.metres ? { metres: String(x.metres) } : {}),
    done: false,
  });
  const addExercise = (name: string) => {
    const n = name.trim();
    if (!n) return;
    const m = measureOf(n, history);
    const last = previousSets(history, n).filter((x) => setMeasure(x) === m);
    const sets = last.length ? last.map(fromLast) : [{ kg: "", reps: "", done: false }];
    update((d) => ({ ...d, exercises: [...d.exercises, { name: n, measure: m, sets }] }));
    setAdding("");
  };
  const startRest = () => update((d) => ({ ...d, restEnds: Date.now() + d.rest * 1000 }));
  const tick = (ei: number, si: number) => {
    const ex = draft.exercises[ei];
    const s = ex.sets[si];
    const done = !s.done;
    const m = measure(ex);
    if (done && !toSet(ex, s, m)) return setError(m === "time" ? "Add the time first" : m === "distance" ? "Add the metres first" : "Add the reps first");
    setError(null);
    setSet(ei, si, { done, kg: s.kg || "0" });
    if (done) startRest();
  };
  const stopHold = () => {
    if (!hold) return;
    const seconds = Math.max(1, Math.round((Date.now() - hold.start) / 1000));
    setSet(hold.ei, hold.si, { seconds: String(seconds), done: true, kg: draft.exercises[hold.ei]?.sets[hold.si]?.kg || "0" });
    setHold(null);
    setError(null);
    startRest();
  };
  const elapsed = (now - Date.parse(draft.startedAt)) / 1000;

  const save = () =>
    start(async () => {
      const r = await finishLift({ extraId: draft.extraId, name: draft.name, startedAt: draft.startedAt, seconds: Math.max(60, elapsed), effort, sets: ticked.map((t) => t.set) });
      if (!r.ok) return setError(r.message);
      storeDraft(null);
      endLiftOnWatch(draft, true, effort);
      router.push(`/rides/${r.id}`);
    });
  const discard = () => {
    storeDraft(null);
    endLiftOnWatch(draft, false, null);
    router.push("/");
  };

  return (
    <div className="space-y-5 pb-24">
      <PageHeader
        title={
          <input
            aria-label="Session name"
            value={draft.name}
            onChange={(e) => update((d) => ({ ...d, name: e.target.value }))}
            className="w-full bg-transparent text-2xl font-semibold tracking-tight outline-none"
          />
        }
        line={
          <span className="num">
            {clock(elapsed)} · {draft.exercises.length === 1 ? "1 exercise" : `${draft.exercises.length} exercises`}
            {planned ? ` · planned ${planned.minutes} min` : ""}
          </span>
        }
      />

      {draft.exercises.map((ex, ei) => {
        const m = measure(ex);
        const last = previousSets(history, ex.name).filter((x) => setMeasure(x) === m);
        const lastText = (x: LiftSet | undefined) =>
          !x ? "–" : m === "time" ? `${x.kg ? `${fmtWeight(x.kg, units)} · ` : ""}${holdText(x.seconds ?? 0)}` : m === "distance" ? `${fmtWeight(x.kg, units)} × ${x.metres} m` : `${fmtWeight(x.kg, units)} × ${x.reps}`;
        const cols = m === "time" ? "grid-cols-[2rem_1fr_4.5rem_4.5rem_2.5rem]" : "grid-cols-[2rem_1fr_5rem_4rem_2.5rem]";
        const canSwitch = !isKnownExercise(ex.name) && !ex.sets.some((s) => s.done);
        return (
          <section key={ei} className="space-y-2 rounded-lg border border-line bg-surface p-4">
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="text-base font-medium">{ex.name}</h2>
              <button type="button" className={button.ghost} onClick={() => {
                  setHold(null);
                  setTyped(new Set());
                  update((d) => ({ ...d, exercises: d.exercises.filter((_, i) => i !== ei) }));
                }}>
                Remove
              </button>
            </div>
            {canSwitch && (
              <div role="group" aria-label="Log by" className="inline-flex rounded-md bg-raised p-0.5 text-xs">
                {MEASURES.map((v) => (
                  <button
                    key={v}
                    type="button"
                    aria-pressed={m === v}
                    onClick={() => update((d) => ({ ...d, exercises: d.exercises.map((e, i) => (i !== ei ? e : { ...e, measure: v })) }))}
                    className="rounded px-2.5 py-1 text-muted aria-pressed:bg-surface aria-pressed:font-medium aria-pressed:text-ink aria-pressed:shadow-sm"
                  >
                    {MEASURE_LABEL[v]}
                  </button>
                ))}
              </div>
            )}
            <div className={`grid ${cols} items-center gap-2 text-xs text-muted`}>
              <span>Set</span>
              <span>Last time</span>
              <span>{weightUnit(units)}</span>
              <span>{m === "time" ? "Time" : m === "distance" ? "Metres" : "Reps"}</span>
              <span />
            </div>
            {ex.sets.map((s, si) => {
              const key = `${ei}-${si}`;
              if (hold && hold.ei === ei && hold.si === si) {
                const target = Number(s.seconds) || 0;
                const left = target - held;
                return (
                  <div key={si} className="flex items-center justify-between gap-3 rounded-lg bg-accent px-4 py-3 text-white">
                    <div className="min-w-0 flex-1">
                      <div className="text-xs opacity-85">
                        Set {si + 1}
                        {target ? ` · target ${holdText(target)}` : ""}
                      </div>
                      <div className="num text-3xl font-semibold">{target && left > 0 ? holdText(left) : holdText(held)}</div>
                      {target > 0 && (
                        <div className="mt-1.5 h-1 overflow-hidden rounded bg-white/30">
                          <div className="h-full bg-white" style={{ width: `${Math.min(100, (held / target) * 100)}%` }} />
                        </div>
                      )}
                    </div>
                    <button type="button" onClick={stopHold} className="rounded-md bg-white px-3 py-2 text-sm font-medium text-accent">
                      Stop
                    </button>
                  </div>
                );
              }
              const timed = m === "time" && !s.done && !typed.has(key);
              return (
                <div key={si} className={`grid ${cols} items-center gap-2 rounded-md ${s.done ? "bg-accent/10" : ""}`}>
                  <span className="num pl-1 text-sm">{si + 1}</span>
                  <span className="num truncate text-sm text-muted">{lastText(last[si])}</span>
                  <WeightInput kg={s.kg} units={units} label={`Set ${si + 1} ${weightUnit(units)}`} onKg={(kg) => setSet(ei, si, { kg })} />
                  <span className="relative">
                    {m === "time" ? (
                      <TimeInput seconds={s.seconds ?? ""} label={`Set ${si + 1} time`} onSeconds={(seconds) => setSet(ei, si, { seconds })} onTyped={() => setTyped((t) => new Set(t).add(key))} />
                    ) : m === "distance" ? (
                      <input inputMode="decimal" aria-label={`Set ${si + 1} metres`} value={s.metres ?? ""} onChange={(e) => setSet(ei, si, { metres: e.target.value.replace(",", ".").replace(/[^\d.]/g, "") })} className={`${input} num w-full text-center`} />
                    ) : (
                      <input inputMode="numeric" aria-label={`Set ${si + 1} reps`} value={s.reps} onChange={(e) => setSet(ei, si, { reps: e.target.value.replace(/\D/g, "") })} className={`${input} num w-full text-center`} />
                    )}
                    {isPr(ei, si) && <span className="absolute -top-2 right-0 rounded bg-accent px-1 text-[10px] font-medium text-white">PR</span>}
                  </span>
                  {timed ? (
                    <button
                      type="button"
                      aria-label={`Start set ${si + 1}`}
                      disabled={hold !== null}
                      onClick={() => {
                        setError(null);
                        setHold({ ei, si, start: Date.now() });
                        update((d) => ({ ...d, restEnds: null }));
                      }}
                      className="flex h-9 w-9 items-center justify-center rounded-md bg-accent text-sm text-white disabled:opacity-40"
                    >
                      ▶
                    </button>
                  ) : (
                    <button
                      type="button"
                      aria-label={`Set ${si + 1} done`}
                      aria-pressed={s.done}
                      onClick={() => tick(ei, si)}
                      className="h-9 w-9 rounded-md border border-control text-sm aria-pressed:border-accent aria-pressed:bg-accent aria-pressed:text-white"
                    >
                      {s.done ? "✓" : ""}
                    </button>
                  )}
                </div>
              );
            })}
            <button
              type="button"
              className={button.secondary}
              onClick={() =>
                update((d) => ({
                  ...d,
                  exercises: d.exercises.map((e, i) => {
                    if (i !== ei) return e;
                    const prev = e.sets.at(-1);
                    const next: DraftSet = { kg: prev?.kg ?? "", reps: prev?.reps ?? "", ...(prev?.seconds ? { seconds: prev.seconds } : {}), ...(prev?.metres ? { metres: prev.metres } : {}), done: false };
                    return { ...e, sets: [...e.sets, next] };
                  }),
                }))
              }
            >
              Add set
            </button>
          </section>
        );
      })}

      <section className="flex flex-wrap gap-2">
        <input list="lift-exercises" aria-label="Exercise" placeholder="Add an exercise" value={adding} onChange={(e) => setAdding(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addExercise(adding)} className={`${input} min-w-0 flex-1`} />
        <datalist id="lift-exercises">
          {known.map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
        <button type="button" className={button.secondary} disabled={!adding.trim()} onClick={() => addExercise(adding)}>
          Add
        </button>
      </section>

      {finishing ? (
        <section className="space-y-3 rounded-lg border border-line bg-surface p-4">
          <h2 className="text-base font-medium">How hard was the whole session?</h2>
          <div className="grid grid-cols-10 gap-1">
            {Array.from({ length: 10 }, (_, k) => k + 1).map((n) => (
              <button key={n} type="button" aria-pressed={effort === n} onClick={() => setEffort(n)} className="h-9 rounded-md bg-raised text-sm aria-pressed:bg-accent aria-pressed:font-medium aria-pressed:text-white">
                {n}
              </button>
            ))}
          </div>
          <div className="flex gap-2">
            <button type="button" className={button.primary} disabled={pending} onClick={save}>
              {pending ? "Saving…" : "Save"}
            </button>
            <button type="button" className={button.secondary} onClick={() => setFinishing(false)}>
              Back
            </button>
          </div>
        </section>
      ) : (
        <div className="flex gap-2">
          <button type="button" className={button.primary} disabled={!ticked.length} onClick={() => setFinishing(true)}>
            Finish
          </button>
          <button type="button" className={button.ghost} onClick={discard}>
            Discard
          </button>
        </div>
      )}
      {error && <Result ok={false}>{error}</Result>}

      {restLeft !== null && restLeft > 0 && (
        <div className="fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+4.5rem)] z-30 mx-auto flex max-w-xl items-center justify-between gap-3 rounded-lg border border-line bg-surface px-4 py-3 shadow-lg sm:bottom-6">
          <span className="text-sm">Rest</span>
          <span className="num text-2xl font-semibold">{clock(restLeft)}</span>
          <span className="flex gap-1">
            <button type="button" className={button.secondary} onClick={() => update((d) => ({ ...d, rest: Math.max(15, d.rest - 15), restEnds: (d.restEnds ?? Date.now()) - 15_000 }))}>
              −15 s
            </button>
            <button type="button" className={button.secondary} onClick={() => update((d) => ({ ...d, rest: d.rest + 15, restEnds: (d.restEnds ?? Date.now()) + 15_000 }))}>
              +15 s
            </button>
            <button type="button" className={button.ghost} onClick={() => update((d) => ({ ...d, restEnds: null }))}>
              Skip
            </button>
          </span>
        </div>
      )}
    </div>
  );
}
