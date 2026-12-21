import { PageHeader, Panel, Stat, StatStrip } from "@/components/ui";
import type { Athlete, StoredRide, StoredStream } from "@/lib/activities";
import { sessionEffort } from "@/lib/engine/sessions";
import { formatDay, formatDuration, sourceLabel } from "@/lib/format";
import RunChart from "./run-chart";

const EFFORT_FROM = { rated: "Your rating", watch: "Apple Watch estimate", logged: "Your rating", usual: "Usual for this kind" } as const;

/** A lift, core or yoga session's page: time, effort, load and heart rate. */
export default function SessionDetail({ session, stream, athlete, actions }: { session: StoredRide; stream: StoredStream | null; athlete: Athlete; actions?: React.ReactNode }) {
  const when = new Intl.DateTimeFormat("en-US", { timeZone: athlete.timezone, hour: "numeric", minute: "2-digit" }).format(session.startedAt);
  const by = session.details?.recordedBy;
  const effort = sessionEffort(session.sport ?? "strength", session.details);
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

      {stream?.heartRate && (
        <Panel title="Heart rate">
          <RunChart stream={stream} />
        </Panel>
      )}
    </>
  );
}
