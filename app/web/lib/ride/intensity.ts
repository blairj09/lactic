// Intensity changes mid-workout: what each part of the workout was ridden at. Pure, so it tests in Node.
//
// Moving intensity changes the targets from that moment on. The chart keeps what was ridden at the
// intensity in effect then, and shows what's ahead at the intensity now.

import type { Segment, Workout } from "../engine/workout";

/** The intensity (percent) in effect from a workout position (seconds) on. */
export interface IntensityChange {
  at: number;
  percent: number;
}

/** Changes closer together than this are one change, so tapping + five times leaves one step. */
const MERGE_SECONDS = 3;

/**
 * Adds a change at workout position `at`. Anything recorded at or after `at` (after a jump back) is
 * replaced, since from `at` on the workout is ridden at `percent`. Before the ride starts (`at` 0)
 * it just sets the opening intensity.
 */
export function addIntensityChange(changes: IntensityChange[], at: number, percent: number): IntensityChange[] {
  const kept = changes.filter((c) => c.at < at);
  const last = kept[kept.length - 1];
  if (!last || at <= 0) return [{ at: 0, percent }];
  if (last.percent === percent) return kept;
  if (at - last.at < MERGE_SECONDS) {
    const rest = kept.slice(0, -1);
    // Back to where it was before: drop the step altogether.
    if (rest.length && rest[rest.length - 1].percent === percent) return rest;
    return [...rest, { at: last.at, percent }];
  }
  return [...kept, { at, percent }];
}

/**
 * The intensity a workout position is shown at: as ridden before `position`, and `current` from
 * `position` on. Before the first change it's the first change's (100 with none).
 */
export function intensityAt(changes: IntensityChange[], t: number, position: number, current: number): number {
  if (t >= position) return current;
  let percent = changes[0]?.percent ?? 100;
  for (const c of changes) {
    if (c.at > t) break;
    percent = c.percent;
  }
  return percent;
}

/** Part of a segment, from `from` to `to` seconds into it, scaled by `factor`. */
function piece(segment: Segment, from: number, to: number, factor: number): Segment {
  const duration = to - from;
  switch (segment.kind) {
    case "steady":
      return { ...segment, duration, target: segment.target * factor };
    case "ramp": {
      const at = (s: number) => (segment.duration > 0 ? segment.from + ((segment.to - segment.from) * s) / segment.duration : segment.to);
      return { ...segment, duration, from: at(from) * factor, to: at(to) * factor };
    }
    case "freeRide":
      return { ...segment, duration };
  }
}

/**
 * The workout (at 100% intensity) as the chart draws it: the part before `position` at the intensity
 * each moment was ridden at, cut where intensity changed, and the rest at `current`. Only for
 * drawing: segments are split, so its interval numbers aren't the workout's.
 */
export function riddenProfile(workout: Workout, changes: IntensityChange[], position: number, current: number): Workout {
  // Where the shown intensity can change: each change before the playhead, and the playhead.
  const cuts = [...changes.map((c) => c.at).filter((at) => at > 0 && at < position), position];
  const segments: Segment[] = [];
  let start = 0;
  for (const segment of workout.segments) {
    const end = start + segment.duration;
    const bounds = [start, ...cuts.filter((c) => c > start && c < end), end];
    // One piece per stretch at one intensity: a cut where it stays the same joins its neighbours.
    let from = start;
    for (let i = 1; i < bounds.length; i++) {
      const percent = intensityAt(changes, bounds[i - 1], position, current);
      if (i < bounds.length - 1 && intensityAt(changes, bounds[i], position, current) === percent) continue;
      segments.push(piece(segment, from - start, bounds[i] - start, percent / 100));
      from = bounds[i];
    }
    start = end;
  }
  return { ...workout, segments };
}

/**
 * The workout (at 100% intensity) as ridden, segment for segment, to save with the ride: each segment
 * at the intensity it was ridden at (by time, where it changed partway), and what wasn't reached by
 * `position` at `current`. Interval numbers stay the workout's.
 */
export function riddenWorkout(workout: Workout, changes: IntensityChange[], position: number, current: number): Workout {
  let start = 0;
  return {
    ...workout,
    segments: workout.segments.map((segment) => {
      const end = start + segment.duration;
      const cuts = [start, ...changes.map((c) => c.at).filter((at) => at > start && at < Math.min(end, position)), ...(position > start && position < end ? [position] : []), end];
      let weighted = 0;
      for (let i = 0; i < cuts.length - 1; i++) weighted += (cuts[i + 1] - cuts[i]) * intensityAt(changes, cuts[i], position, current);
      const percent = segment.duration > 0 ? weighted / segment.duration : intensityAt(changes, start, position, current);
      start = end;
      return piece(segment, 0, segment.duration, percent / 100);
    }),
  };
}
