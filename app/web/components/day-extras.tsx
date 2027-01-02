"use client";

// The sessions beside a day's ride (engine/extras.ts), runs among them: a short list in a Plan day, cards on Today with
// Log it and Do it in Fitness+, and the form that adds one. Numbers come from the engine.

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { EXTRA_KINDS, EXTRA_LABELS, EXTRA_WARNINGS, DEFAULT_EFFORT, type ExtraKind, type ExtraVia } from "@/lib/engine/extras";
import { HYROX_LIBRARY, hyroxById, hyroxMinutes, stationsOf } from "@/lib/engine/hyrox-workouts";
import HyroxSteps from "./hyrox-steps";
import { RUN_LIBRARY, runSeconds, runTargetLabel } from "@/lib/engine/run-workouts";
import type { DayExtra } from "@/lib/extras-data";
import { addExtra, logExtra, removeExtra } from "@/app/plan/extra-actions";
import type { ActionResult } from "@/app/actions";
import { Result, Segmented, button, input } from "./ui";
import Select from "./select";
import RunProfile from "./run-profile";
import WatchRunNote from "~/phone/watch-run-note";
import { RUNNING_OFFERED, trainsKind } from "@/lib/sports";
import { useSports } from "@/lib/use-sports";

const title = (e: Pick<DayExtra, "kind" | "minutes" | "via" | "run" | "hyrox" | "routine">) => e.run ? `${e.run.name} ${e.minutes} min` : e.hyrox ? `${e.hyrox.name} ${e.minutes} min` : e.routine ? `${e.routine.name} ${e.minutes} min` : `${e.via === "fitness_plus" ? "Fitness+ " : ""}${EXTRA_LABELS[e.kind]} ${e.minutes} min`;

/** The Fitness app on an iPhone; elsewhere there's nothing to open. */
const FITNESS_URL = "fitnessapp://";
const onIphone = () => typeof navigator !== "undefined" && /iPhone|iPad/.test(navigator.userAgent);

/** A Plan day's extras, one line each under its ride. */
export function ExtraLines({ extras, runThreshold, focus = "all" }: { extras: DayExtra[]; runThreshold: number | null; focus?: "all" | "rides" | "runs" | "lifts" }) {
  const ride = useSports().cycling;
  if (!extras.length) return null;
  // With one sport picked on the Plan calendar, the others fade.
  const faded = (e: DayExtra) => focus !== "all" && focus !== (e.kind === "run" || e.kind === "hyrox" ? "runs" : "lifts");
  return (
    <div className="space-y-0.5 text-xs">
      {extras.map((e) => (
        <div key={e.id} className={faded(e) ? "opacity-30" : undefined}>
          {e.kind === "run" ? (
        <div key={e.id} className="rounded-md bg-pill-positive px-2 py-1.5" title={e.warning ? EXTRA_WARNINGS[e.warning] : undefined}>
          <div className="font-medium">
            {e.run?.name ?? "Run"}
            {e.warning && <span className="text-warning"> · !</span>}
          </div>
          <div className="num text-muted">
            {e.minutes} min{e.run && ` · ${runTargetLabel(e.run, runThreshold)}`}
          </div>
          {e.done && <div className="font-medium text-positive">✓ Done</div>}
        </div>
      ) : e.kind === "hyrox" ? (
        <div key={e.id} className="rounded-md bg-pill-warning px-2 py-1.5" title={e.warning ? EXTRA_WARNINGS[e.warning] : undefined}>
          <div className="text-[10px] font-semibold uppercase tracking-wide text-warning">Hyrox</div>
          <div className="font-medium">{e.hyrox?.name ?? "Hyrox"}</div>
          <div className="num text-muted">
            {e.minutes} min{e.hyrox && ` · ${stationsOf(e.hyrox)}`}
          </div>
          {e.done && <div className="font-medium text-positive">✓ Done</div>}
        </div>
      ) : (
        <div key={e.id} className={e.done ? "text-muted line-through decoration-1" : ""} title={e.warning ? EXTRA_WARNINGS[e.warning] : undefined}>
          {ride && <span className="text-faint">{e.position === "before" ? "first " : "then "}</span>}
          <span className="font-medium">{title(e)}</span>
          {e.warning && <span className="text-warning"> · !</span>}
        </div>
      )}
        </div>
      ))}
    </div>
  );
}

/** Today's extras as cards: what to do, and Log it or Do it in Fitness+. */
export function ExtraCards({ extras, today, runThreshold }: { extras: DayExtra[]; today: string; runThreshold: number | null }) {
  return (
    <>
      {extras.map((e) => (
        <ExtraCard key={e.id} extra={e} today={today} runThreshold={runThreshold} />
      ))}
    </>
  );
}

function ExtraCard({ extra, today, runThreshold }: { extra: DayExtra; today: string; runThreshold: number | null }) {
  const router = useRouter();
  const [logging, setLogging] = useState(false);
  const [minutes, setMinutes] = useState(extra.minutes);
  const [effort, setEffort] = useState(extra.effort);
  const [pending, start] = useTransition();
  const [result, setResult] = useState<ActionResult | null>(null);
  const run = (action: () => Promise<ActionResult>) =>
    start(async () => {
      const r = await action();
      setResult(r.ok ? null : r);
      if (r.ok) {
        setLogging(false);
        router.refresh();
      }
    });
  return (
    <section className="space-y-3 rounded-lg border border-line bg-surface p-4 sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h2 className="text-base font-medium">
          {title(extra)}
        </h2>
        <span className="num text-sm text-muted">
          {extra.run ? runTargetLabel(extra.run, runThreshold) : `effort ${extra.effort}`} · ~{Math.round(extra.stress)} TSS
        </span>
      </div>
      {extra.run && (
        <>
          <p className="text-sm text-muted">{extra.run.about}</p>
          <RunProfile run={extra.run} thresholdHr={runThreshold} />
        </>
      )}
      {extra.hyrox && <HyroxSteps workout={extra.hyrox} />}
      {extra.done ? (
        <p className="text-sm text-positive">
          Done
          {extra.run && extra.activityId && (
            <>
              {" · "}
              <Link href={`/rides/${extra.activityId}`} className="text-ink underline underline-offset-4">
                See the run
              </Link>
            </>
          )}
        </p>
      ) : (
        <>
          {extra.warning && <p className="text-sm text-warning">{EXTRA_WARNINGS[extra.warning]}</p>}
          {RUNNING_OFFERED && extra.run && <WatchRunNote id={extra.id} hasThreshold={runThreshold !== null} />}
          {logging ? (
            <div className="space-y-3">
              <label className="flex items-center gap-2 text-sm">
                Minutes
                <input type="number" min={5} max={240} value={minutes} onChange={(ev) => setMinutes(Number(ev.target.value))} className={`${input} w-20`} />
              </label>
              <div className="space-y-1">
                <div className="text-sm">How hard was the whole session?</div>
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
                <button type="button" className={button.primary} disabled={pending} onClick={() => run(() => logExtra(extra.id, minutes, effort))}>
                  {pending ? "Saving…" : "Save"}
                </button>
                <button type="button" className={button.secondary} onClick={() => setLogging(false)}>
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {extra.date === today && extra.via === "lactic" && (extra.kind === "strength" || extra.kind === "core") && (
                <Link href={`/lift?extra=${extra.id}`} className={button.primary}>
                  Start
                </Link>
              )}
              {RUNNING_OFFERED && extra.date === today && extra.kind === "hyrox" && (
                <Link href={`/hyrox?extra=${extra.id}`} className={button.primary}>
                  Start
                </Link>
              )}
              {extra.date <= today && (
                <button type="button" className={button.secondary} onClick={() => setLogging(true)}>
                  Log it
                </button>
              )}
              {extra.via === "fitness_plus" && onIphone() && (
                <a href={FITNESS_URL} className={button.secondary}>
                  Open Fitness
                </a>
              )}
              <button type="button" className={button.ghost} disabled={pending} onClick={() => run(() => removeExtra(extra.id))}>
                Remove
              </button>
            </div>
          )}
          {extra.via === "fitness_plus" && <p className="text-xs text-muted">Pick any {EXTRA_LABELS[extra.kind].toLowerCase()} class about this long. It counts once Apple Health has it.</p>}
        </>
      )}
      {result && <Result ok={result.ok}>{result.message}</Result>}
    </section>
  );
}

/** The day editor's list of extras with Remove, and the form to add one. */
export function ExtrasEditor({ date, extras, runThreshold }: { date: string; extras: DayExtra[]; runThreshold: number | null }) {
  const router = useRouter();
  // Only the kinds of sessions the rider trains (Settings → Add to your plan).
  const trains = useSports();
  const kinds = EXTRA_KINDS.filter((k) => trainsKind(trains, k));
  const [kind, setKind] = useState<ExtraKind>(kinds.includes("strength") ? "strength" : (kinds[0] ?? "strength"));
  const [minutes, setMinutes] = useState(40);
  const [runId, setRunId] = useState("easy-40");
  const [hyroxId, setHyroxId] = useState(RUNNING_OFFERED ? HYROX_LIBRARY[0].id : "");
  const hyroxPick = RUNNING_OFFERED && kind === "hyrox" ? hyroxById(hyroxId) : null;
  const selected = RUNNING_OFFERED && kind === "run" ? RUN_LIBRARY.find((r) => r.id === runId) : undefined;
  const [via, setVia] = useState<ExtraVia>("lactic");
  const [position, setPosition] = useState<"before" | "after">("after");
  const [pending, start] = useTransition();
  const [result, setResult] = useState<ActionResult | null>(null);
  const run = (action: () => Promise<ActionResult>) =>
    start(async () => {
      const r = await action();
      setResult(r);
      if (r.ok) router.refresh();
    });
  return (
    <div className="space-y-3 border-t border-rule pt-4">
      <h3 className="text-sm font-medium">More sessions this day</h3>
      {extras.map((e) => (
        <div key={e.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span>
            {trains.cycling && <span className="text-muted">{e.position === "before" ? "Before the ride: " : "After the ride: "}</span>}
            {title(e)}
            {e.warning && <span className="block text-xs text-warning">{EXTRA_WARNINGS[e.warning]}</span>}
          </span>
          {!e.done && (
            <button type="button" className={button.ghost} disabled={pending} onClick={() => run(() => removeExtra(e.id))}>
              Remove
            </button>
          )}
        </div>
      ))}
      {kinds.length > 0 && <>
      <div className="flex flex-wrap items-center gap-2">
        <Select aria-label="Session" value={kind} onChange={(v) => {
            setKind(v as ExtraKind);
            setMinutes(v === "core" ? 15 : v === "yoga" ? 20 : 40);
          }} className={`${input} h-8 px-2`}>
          {kinds.map((k) => (
            <option key={k} value={k}>
              {EXTRA_LABELS[k]}
            </option>
          ))}
        </Select>
        {RUNNING_OFFERED && kind === "run" ? (
          <Select aria-label="Run" value={runId} onChange={setRunId} className={`${input} h-8 px-2`}>
            {RUN_LIBRARY.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name} ({Math.round(runSeconds(r) / 60)} min)
              </option>
            ))}
          </Select>
        ) : RUNNING_OFFERED && kind === "hyrox" ? (
          <Select aria-label="Hyrox session" value={hyroxId} onChange={setHyroxId} className={`${input} h-8 px-2`}>
            {HYROX_LIBRARY.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name} ({hyroxMinutes(w)} min)
              </option>
            ))}
          </Select>
        ) : (
        <>
        <label className="flex items-center gap-1.5 text-sm">
          <input type="number" min={5} max={240} value={minutes} onChange={(ev) => setMinutes(Number(ev.target.value))} className={`${input} h-8 w-16 px-2`} aria-label="Minutes" />
          min
        </label>
        <Segmented label="Where" value={via} onChange={setVia} options={[{ value: "lactic", label: "Lactic" }, { value: "fitness_plus", label: "Fitness+" }]} />
        </>
        )}
        {trains.cycling && <Segmented label="When" value={position} onChange={setPosition} options={[{ value: "before", label: "Before ride" }, { value: "after", label: "After ride" }]} />}
        <button type="button" className={button.small} disabled={pending} onClick={() => run(() => addExtra({ date, kind, minutes, via, position, run: kind === "run" ? runId : kind === "hyrox" ? hyroxId : undefined }))}>
          Add
        </button>
      </div>
      {selected ? (
        <div className="space-y-2">
          <p className="text-sm text-muted">
            {selected.about} <span className="num">{runTargetLabel(selected, runThreshold)}</span>
          </p>
          <RunProfile run={selected} thresholdHr={runThreshold} />
        </div>
      ) : hyroxPick ? (
        <HyroxSteps workout={hyroxPick} />
      ) : (
        <p className="text-xs text-muted">Planned at effort {DEFAULT_EFFORT[kind]} of 10. Strength before a key {trains.cycling ? "ride" : "day"} or an A race gets a warning.</p>
      )}
      </>}
      {result && <Result ok={result.ok}>{result.message}</Result>}
    </div>
  );
}
