"use client";

// Today, after a hard run (or hike, swim…) the plan didn't have: offers to swap today's key ride with an
// easier day later in the week, or to ride endurance today (engine/recorded-adapt.ts). Swap them or Keep my plan; either way it's
// not offered again for that workout.

import { useState, useTransition } from "react";
import { button } from "@/components/ui";
import type { AdaptSuggestion } from "@/lib/engine/recorded-adapt";
import { keepPlan, rideEasier, swapForRecorded } from "./plan-adjusted-actions";

const weekday = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
type Ride = AdaptSuggestion["from"]["session"];
const name = (r: Ride) => r?.workout.name ?? "Rest";
const minutes = (r: Ride) => (r ? `${Math.round(r.duration / 60)} min` : "");

export default function PlanAdjusted({ suggestion: s }: { suggestion: AdaptSuggestion }) {
  const [gone, setGone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (gone) return null;
  const to = s.to;
  const act = (work: () => Promise<{ ok: boolean; message: string }>) =>
    start(async () => {
      const r = await work();
      if (r.ok) setGone(true);
      else setError(r.message);
    });
  return (
    <section aria-label="Plan adjusted" className="space-y-3 rounded-lg border border-warning/40 bg-warning/5 p-4 sm:p-5">
      <div className="space-y-1">
        <div className="text-[11px] font-semibold tracking-wide text-warning uppercase">Plan adjusted</div>
        <div className="flex flex-wrap items-baseline justify-between gap-x-4">
          <h2 className="text-base font-medium">
            {s.yesterday ? "Yesterday's" : "This morning's"} {s.what} was hard
          </h2>
          <span className="num text-sm text-muted">{s.stress} TSS</span>
        </div>
        <p className="text-sm text-muted">
          {to
            ? `Swap today's ${name(s.from.session)} with ${weekday(to.date)}'s ${name(to.session).toLowerCase()}, so the hard ride gets fresh legs.`
            : `Ride endurance today instead of ${name(s.from.session)}.`}
        </p>
      </div>
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 text-sm">
        <div className="rounded-md border border-line bg-surface px-3 py-2">
          <span className="font-medium">Today</span> · {name(s.from.session)} · {minutes(s.from.session)}
        </div>
        <span className="text-muted" aria-hidden="true">
          {to ? "⇄" : "→"}
        </span>
        <div className="rounded-md border border-line bg-surface px-3 py-2">
          <span className="font-medium">{to ? weekday(to.date).slice(0, 3) : "Today"}</span> · {name(to ? to.session : s.easier)} · {minutes(to ? to.session : s.easier)}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={button.primary}
          disabled={pending}
          onClick={() => act(() => (to ? swapForRecorded(s.from.date, to.date, s.ids) : rideEasier(s.from.date, s.ids)))}
        >
          {to ? "Swap them" : "Ride it easy"}
        </button>
        <button type="button" className={button.secondary} disabled={pending} onClick={() => act(() => keepPlan(s.ids))}>
          Keep my plan
        </button>
      </div>
      {error && <p className="text-sm text-negative">{error}</p>}
    </section>
  );
}
