import { PageHeader, Panel, Stat, StatStrip } from "@/components/ui";
import type { Athlete, StoredRide, StoredStream } from "@/lib/activities";
import { sessionEffort } from "@/lib/engine/sessions";
import { bests, newBests, setsByMuscle, volume, type LiftSet } from "@/lib/engine/lifts";
import { loadLiftHistory, loadSets } from "@/lib/lifts-data";
import { createClient } from "@/lib/supabase/server";
import { formatDay, formatDuration, sourceLabel } from "@/lib/format";
import RunChart from "./run-chart";

const EFFORT_FROM = { rated: "Your rating", watch: "Apple Watch estimate", logged: "Your rating", usual: "Usual for this kind" } as const;

/** A lift, core or yoga session's page: time, effort, load and heart rate. */
export default async function SessionDetail({ session, stream, athlete, actions }: { session: StoredRide; stream: StoredStream | null; athlete: Athlete; actions?: React.ReactNode }) {
  const when = new Intl.DateTimeFormat("en-US", { timeZone: athlete.timezone, hour: "numeric", minute: "2-digit" }).format(session.startedAt);
  const by = session.details?.recordedBy;
  const effort = sessionEffort(session.sport ?? "strength", session.details);
  const supabase = await createClient();
  const sets = (await loadSets(supabase, [session.id])).get(session.id) ?? [];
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
        <Stat label="Effort" value={effort.effort} unit="of 10" sub={EFFORT_FROM[effort.from]} />
        <Stat label="Training stress" value={session.trainingStress === null ? null : Math.round(session.trainingStress)} sub="Estimated from effort" />
        <Stat label="Heart rate" value={session.averageHr === null ? null : Math.round(session.averageHr)} unit="bpm" sub="Average" />
      </StatStrip>

      {sets.length > 0 && <SetsPanel sets={sets} before={bests(before)} />}

      {stream?.heartRate && (
        <Panel title="Heart rate">
          <RunChart stream={stream} />
        </Panel>
      )}
    </>
  );
}

const kg = (n: number) => (n === 0 ? "BW" : `${n}`);

/** What was lifted: each exercise's sets, volume, new bests and sets per muscle. */
function SetsPanel({ sets, before }: { sets: LiftSet[]; before: Map<string, number> }) {
  const won = newBests(sets, before);
  const muscles = setsByMuscle(sets);
  const exercises: { name: string; sets: LiftSet[] }[] = [];
  for (const s of sets) {
    const e = exercises.find((x) => x.name.toLowerCase() === s.exercise.toLowerCase());
    if (e) e.sets.push(s);
    else exercises.push({ name: s.exercise, sets: [s] });
  }
  return (
    <Panel title="Sets" meta={`${sets.length} sets · ${volume(sets).toLocaleString("en-US")} kg volume`}>
      <dl className="divide-y divide-line text-sm">
        {exercises.map((e) => (
          <div key={e.name} className="flex flex-wrap justify-between gap-x-4 py-2 first:pt-0">
            <dt>{e.name}</dt>
            <dd className="num text-muted">{e.sets.map((s) => `${kg(s.kg)} × ${s.reps}`).join(", ")}</dd>
          </div>
        ))}
        {won.length > 0 && (
          <div className="flex flex-wrap justify-between gap-x-4 py-2">
            <dt>New bests</dt>
            <dd className="num text-muted">{won.map((b) => `${b.exercise} ${kg(b.kg)} × ${b.reps} · e1RM ${Math.round(b.e1rm)} kg`).join("; ")}</dd>
          </div>
        )}
        {muscles.length > 0 && (
          <div className="flex flex-wrap justify-between gap-x-4 py-2 last:pb-0">
            <dt>Sets by muscle</dt>
            <dd className="num text-muted">{muscles.map((m) => `${m.muscle} ${m.sets}`).join(" · ")}</dd>
          </div>
        )}
      </dl>
    </Panel>
  );
}
