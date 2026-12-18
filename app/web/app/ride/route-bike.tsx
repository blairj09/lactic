"use client";

// The rider's bike for virtual routes (how much of the grade the trainer feels, bike weight,
// position, tires, wind), kept on this device. Settings → Trainer and devices → Virtual route
// changes it; the ride screen reads it and changes Trainer feel mid-ride.

import { useSyncExternalStore } from "react";
import { Section } from "@/app/settings/settings-form";
import { Segmented, button } from "@/components/ui";
import { DEFAULT_ROUTE_BIKE, FEEL_MAX, FEEL_MIN, parseRouteBike, type Position, type RouteBike, type Tires, type Wind } from "@/lib/engine/course/route-plan";
import { useExperiments } from "@/lib/use-experiments";
import { readUnits, weightIn, weightUnit } from "@/lib/units";

const KEY = "ride.routeBike";
const EVENT = "lactic:route-bike";

let cached: { raw: string | null; bike: RouteBike } = { raw: null, bike: DEFAULT_ROUTE_BIKE };

export function readRouteBike(): RouteBike {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(KEY);
  } catch {}
  if (raw !== cached.raw) {
    let parsed: unknown = null;
    try {
      parsed = raw ? JSON.parse(raw) : null;
    } catch {}
    cached = { raw, bike: parseRouteBike(parsed) };
  }
  return cached.bike;
}

export function saveRouteBike(bike: RouteBike) {
  try {
    localStorage.setItem(KEY, JSON.stringify(parseRouteBike(bike)));
  } catch {}
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(onChange: () => void) {
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/** The saved bike, following changes. */
export function useRouteBike(): RouteBike {
  return useSyncExternalStore(subscribe, readRouteBike, () => DEFAULT_ROUTE_BIKE);
}

export const feelLabel = (feel: number) => `${Math.round(feel * 100)}%`;

/** Settings' Virtual route block; shows only with the experiment on. */
export function RouteBikeSetting() {
  const on = useExperiments().virtual_routes;
  const bike = useRouteBike();
  if (!on) return null;
  const set = (patch: Partial<RouteBike>) => saveRouteBike({ ...bike, ...patch });
  const units = readUnits();
  const row = "grid grid-cols-[7rem_minmax(0,1fr)] items-center gap-3 sm:col-span-2";
  return (
    <Section id="virtual-route" title="Virtual route" description="How the road feels on the trainer, and the bike that sets your speed.">
      <label className={row}>
        <span className="text-sm text-muted">Trainer feel</span>
        <span className="flex items-center gap-3">
          <input
            type="range"
            aria-label="Trainer feel"
            min={FEEL_MIN * 100}
            max={FEEL_MAX * 100}
            step={5}
            value={Math.round(bike.feel * 100)}
            onChange={(e) => set({ feel: Number(e.target.value) / 100 })}
            className="w-full max-w-64 accent-[var(--accent)]"
          />
          <span className="num w-10 text-sm">{feelLabel(bike.feel)}</span>
        </span>
      </label>
      <div className={row}>
        <span className="text-sm text-muted">Bike</span>
        <span className="inline-flex items-center gap-1">
          <button type="button" className={button.ghost} aria-label="Lighter bike" onClick={() => set({ bikeKg: Math.max(3, bike.bikeKg - 0.5) })}>
            −
          </button>
          <span className="num w-16 text-center text-sm">
            {weightIn(bike.bikeKg, units).toFixed(1)} {weightUnit(units)}
          </span>
          <button type="button" className={button.ghost} aria-label="Heavier bike" onClick={() => set({ bikeKg: Math.min(30, bike.bikeKg + 0.5) })}>
            +
          </button>
        </span>
      </div>
      <div className={row}>
        <span className="text-sm text-muted">Position</span>
        <Segmented<Position>
          label="Position"
          options={[
            { value: "upright", label: "Upright" },
            { value: "hoods", label: "Hoods" },
            { value: "drops", label: "Drops" },
            { value: "aero", label: "Aero" },
          ]}
          value={bike.position}
          onChange={(position) => set({ position })}
        />
      </div>
      <div className={row}>
        <span className="text-sm text-muted">Tires</span>
        <Segmented<Tires>
          label="Tires"
          options={[
            { value: "road", label: "Road" },
            { value: "gravel", label: "Gravel" },
            { value: "mtb", label: "MTB" },
          ]}
          value={bike.tires}
          onChange={(tires) => set({ tires })}
        />
      </div>
      <div className={row}>
        <span className="text-sm text-muted">Wind</span>
        <Segmented<Wind>
          label="Wind"
          options={[
            { value: "calm", label: "Calm" },
            { value: "headwind", label: "Headwind" },
            { value: "tailwind", label: "Tailwind" },
          ]}
          value={bike.wind}
          onChange={(wind) => set({ wind })}
        />
      </div>
      <p className="text-sm text-muted sm:col-span-2">Your weight comes from your profile.</p>
    </Section>
  );
}
