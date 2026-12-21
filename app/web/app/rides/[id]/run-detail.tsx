import { Dash, PageHeader, Panel, Stat, StatStrip } from "@/components/ui";
import type { Athlete, StoredRide, StoredStream } from "@/lib/activities";
import { paceOf, runThresholdHr, timeInHrZones, type RunDetails, type ZoneTime } from "@/lib/engine/runs";
import { formatDay, formatDuration, sourceLabel } from "@/lib/format";
import { formatDistance, formatPace, readUnits } from "@/lib/units";
import { readRun, timeInTarget } from "@/lib/engine/run-workouts";
import { createClient } from "@/lib/supabase/server";
import RunChart from "./run-chart";

/** A run's page: load, heart rate zones, the heart rate and pace charts, and what the watch measured of its form. */
export default async function RunDetail({ run, stream, athlete, actions }: { run: StoredRide; stream: StoredStream | null; athlete: Athlete; actions?: React.ReactNode }) {
  const units = readUnits();
  const threshold = runThresholdHr(athlete);
  const pace = paceOf(run.durationSeconds, run.distanceMeters);
  const zones = stream?.heartRate && threshold ? timeInHrZones(stream.heartRate, stream.step, threshold, athlete.maxHr) : null;
  const planned = await plannedRun(run);
  const inTarget = planned && stream?.heartRate && threshold ? timeInTarget(planned, stream.heartRate, stream.step, threshold) : null;
  const when = new Intl.DateTimeFormat("en-US", { timeZone: athlete.timezone, hour: "numeric", minute: "2-digit" }).format(run.startedAt);
  const by = run.details?.recordedBy;
  return (
    <>
      <PageHeader
        title={planned?.name ?? run.name ?? "Run"}
        line={
          <>
            {formatDay(run.startedAt, athlete.timezone)} at {when} · {sourceLabel(run.source)}
            {by && ` (${by})`}
            {run.duplicateOf && " · a copy, not counted"}
          </>
        }
        actions={actions}
      />
      <StatStrip cols={4} phone={2}>
        <Stat label="Time" value={formatDuration(run.durationSeconds)} />
        <Stat label="Distance" value={run.distanceMeters ? formatDistance(run.distanceMeters, units, 2) : null} sub={pace ? formatPace(pace, units) : undefined} />
        <Stat
          label="Training stress"
          value={run.trainingStress === null ? null : Math.round(run.trainingStress)}
          sub={run.trainingStress !== null ? "Estimated from heart rate" : run.averageHr === null ? "No heart rate recorded" : "Add a threshold heart rate in Settings"}
        />
        <Stat label="Heart rate" value={run.averageHr === null ? null : Math.round(run.averageHr)} unit="bpm" sub={inTarget === null ? "Average" : `Average · ${Math.round(inTarget * 100)}% of the time in target`} />
      </StatStrip>

      {zones && <ZonesPanel zones={zones} threshold={threshold!} guessed={!athlete.runThresholdHr} />}

      {stream && (stream.heartRate || stream.speed) && (
        <Panel title="Run overview">
          <RunChart stream={stream} />
        </Panel>
      )}

      {run.details && <FormPanel details={run.details} />}
    </>
  );
}

/** The planned run a watch says this was, with its targets. */
async function plannedRun(run: StoredRide) {
  if (!run.details?.planId) return null;
  const { data, error } = await (await createClient()).from("plan_extras").select("steps").eq("id", run.details.planId).maybeSingle();
  if (error) console.error(error);
  return readRun(data?.steps);
}

function ZonesPanel({ zones, threshold, guessed }: { zones: ZoneTime[]; threshold: number; guessed: boolean }) {
  const total = zones.reduce((t, z) => t + z.seconds, 0) || 1;
  return (
    <Panel title="Heart rate zones" meta={`Running threshold ${threshold} bpm${guessed ? ", a guess from cycling" : ""}`}>
      <ul className="space-y-2 text-sm">
        {zones.map((z) => (
          <li key={z.zone} className="grid grid-cols-[minmax(0,8rem)_1fr_3.5rem] items-center gap-3">
            <span className="truncate">
              <span className="num text-muted">Z{z.zone}</span> {z.name}
            </span>
            <span className="h-2 overflow-hidden rounded-full bg-raised">
              <span className="block h-full rounded-full" style={{ width: `${(z.seconds / total) * 100}%`, background: `var(--zone-${z.zone + 1})` }} />
            </span>
            <span className="num text-right text-muted">{z.seconds ? clock(z.seconds) : <Dash />}</span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function FormPanel({ details: d }: { details: RunDetails }) {
  const items: [string, string][] = [];
  if (d.cadence) items.push(["Cadence", `${d.cadence} steps/min`]);
  if (d.power) items.push(["Running power", `${d.power} W`]);
  if (d.strideMeters) items.push(["Stride", `${d.strideMeters.toFixed(2)} m`]);
  if (d.groundContactMs) items.push(["Ground contact", `${d.groundContactMs} ms`]);
  if (d.verticalOscillationCm) items.push(["Vertical oscillation", `${d.verticalOscillationCm.toFixed(1)} cm`]);
  if (!items.length) return null;
  return (
    <Panel title="Running form" meta="Averages from your watch">
      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-5">
        {items.map(([label, value]) => (
          <div key={label}>
            <dt className="text-muted">{label}</dt>
            <dd className="num font-medium">{value}</dd>
          </div>
        ))}
      </dl>
    </Panel>
  );
}

const clock = (seconds: number) => {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = String(Math.round(seconds % 60)).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
};
