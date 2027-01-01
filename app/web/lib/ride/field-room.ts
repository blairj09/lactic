// The room a ride field keeps for its number, so a number gaining or losing a digit (95 W, 105 W,
// 1050 W in a sprint) never moves the fields and chart beside it. The widest text each field
// normally shows is measured invisibly behind the real one (Steady in app/ride/field-grid.tsx).
//
// Pure, so it runs anywhere and tests in Node.

import { intervals, isAllOut, type Workout } from "../engine/workout";
import { formatTime } from "../format";
import type { FieldRef } from "../sdk/layout";
import { LACTIC_METRICS, type MetricUnit } from "../sdk/metrics";

const RIDE_TIME = "0:00:00";

const BY_UNIT: Partial<Record<MetricUnit, string>> = { W: "000", "W/kg": "00.0", bpm: "000", rpm: "000", "%": "000", "km/h": "00.0", km: "00.0", kJ: "0000", tss: "000", s: RIDE_TIME };
/** Power as it happens passes 1,000 W in a sprint; averages over a ride or an interval don't. */
const BY_METRIC: Record<string, string> = { power: "0000", "power.3s": "0000", "power.zone": "Z0", "heart_rate.zone": "Z0", "route.grade": "-00.0", "route.gain_left": "0,000" };
const UNITS = new Map(LACTIC_METRICS.map((m) => [m.id, m.unit]));

export interface RoomRide {
  workout: Workout;
  /** Seconds in the whole workout. */
  duration: number;
  /** No workout: a free ride or a virtual route, whose clocks count up. */
  open: boolean;
}

/** The widest texts a field normally shows. Empty for fields Lactic knows nothing about (plugins). */
export function fieldRoom(ref: FieldRef, ride: RoomRide): string[] {
  if ("custom" in ref) {
    const c = ref.custom;
    if (c.as === "zone") return ["Z0"];
    if (c.as === "wkg") return ["00.0"];
    // Short windows catch a sprint, and so does "best".
    return [c.metric === "power" && !c.asPercentOf && (c.agg === "avg" || c.agg === "max") && c.window <= 30 ? "0000" : "000"];
  }
  if (ref.metric === "interval.left") return [ride.open ? RIDE_TIME : clockRoom(Math.max(0, ...intervals(ride.workout).map((i) => i.end - i.start)))];
  if (ref.metric === "workout.to_go") return [ride.open ? RIDE_TIME : clockRoom(ride.duration)];
  if (ref.metric === "power.target") {
    if (ride.open) return ["000"];
    const kinds = ride.workout.segments;
    return ["000", ...(kinds.some(isAllOut) ? ["All out"] : []), ...(kinds.some((s) => s.kind === "freeRide") ? ["Free"] : [])];
  }
  const room = BY_METRIC[ref.metric] ?? BY_UNIT[UNITS.get(ref.metric) ?? ""];
  return room ? [room] : [];
}

/** The widest a clock counting down from this many seconds gets. */
const clockRoom = (seconds: number) => formatTime(seconds).replace(/\d/g, "0");
