import { PageHeader, Panel, Stat, StatStrip } from "@/components/ui";
import { formatDistance, readUnits } from "@/lib/units";
import type { Athlete, StoredRide, StoredStream } from "@/lib/activities";
import { sessionEffort } from "@/lib/engine/sessions";
import { bests, newBests, newHoldBests, setsByMuscle, volume, type LiftSet, type PastLift } from "@/lib/engine/lifts";
import { loadLiftHistory, loadSets } from "@/lib/lifts-data";
import { createClient } from "@/lib/supabase/server";
import { formatDay, formatDuration, sourceLabel } from "@/lib/format";
import MusclesWorked from "@/components/muscle-map";
import RunChart from "./run-chart";
import LiftSets from "./lift-sets";
import HyroxSplits from "./hyrox-splits";
import { readHyroxRecord } from "@/lib/engine/hyrox-session";

const EFFORT_FROM = { rated: "Your rating", watch: "Apple Watch estimate", logged: "Your rating", usual: "Usual for this kind" } as const;

/** A lift, core, yoga, Hyrox or other workout's (hike, swim…) page: time, effort or distance, load and heart rate. */
export default async function SessionDetail({ session, stream, athlete, actions }: { session: StoredRide; stream: StoredStream | null; athlete: Athlete; actions?: React.ReactNode }) {
  const when = new Intl.DateTimeFormat("en-US", { timeZone: athlete.timezone, hour: "numeric", minute: "2-digit" }).format(session.startedAt);
  const by = session.details?.recordedBy;
  const effort = sessionEffort(session.sport ?? "strength", session.details);
  const supabase = await createClient();
  const sets = (await loadSets(supabase, [session.id])).get(session.id) ?? [];
  const hyrox = readHyroxRecord(session.details?.hyrox);
  const before = sets.length ? await loadLiftHistory(supabase, { since: new Date(session.startedAt.getTime() - 365 * 86_400_000), before: session.startedAt }) : [];
  return (
    <>
      <PageHeader
        title={session.name ?? "Session"}
        line={
          <>
            {formatDay(session.startedAt, athlete.timezone)} at {when} · {sourceLabel(session.source)}
            {by && ` (${by})`}
            {session.duplicateOf && " · a copy, not counted"}
          </>
        }
        actions={actions}
      />
      <StatStrip cols={4} phone={2}>
        <Stat label="Time" value={formatDuration(session.durationSeconds)} />
        {session.distanceMeters ? (
          <Stat label="Distance" value={formatDistance(session.distanceMeters, readUnits())} />
        ) : (
          <Stat label="Effort" value={effort.effort} unit="of 10" sub={EFFORT_FROM[effort.from]} />
        )}
        <Stat
          label="Training stress"
          value={session.trainingStress === null ? null : Math.round(session.trainingStress)}
          sub={session.stressMethod === "heartRate" ? "Estimated from heart rate" : "Estimated from effort"}
        />
        <Stat label="Heart rate" value={session.averageHr === null ? null : Math.round(session.averageHr)} unit="bpm" sub="Average" />
      </StatStrip>

      {hyrox && <HyroxSplits record={hyrox} />}
      {sets.length > 0 && <MusclesWorked muscles={setsByMuscle(sets)} />}
      {sets.length > 0 && <SetsPanel sets={sets} history={before} />}

      {stream?.heartRate && (
        <Panel title="Heart rate">
          <RunChart stream={stream} />
        </Panel>
      )}
    </>
  );
}

/** What was lifted: each exercise's sets, volume, and new bests. Shown in the rider's units on the device. */
function SetsPanel({ sets, history }: { sets: LiftSet[]; history: PastLift[] }) {
  const exercises: { name: string; sets: LiftSet[] }[] = [];
  for (const s of sets) {
    const e = exercises.find((x) => x.name.toLowerCase() === s.exercise.toLowerCase());
    if (e) e.sets.push(s);
    else exercises.push({ name: s.exercise, sets: [s] });
  }
  return <LiftSets exercises={exercises} count={sets.length} volumeKg={volume(sets)} won={newBests(sets, bests(history))} holds={newHoldBests(sets, history)} />;
}
