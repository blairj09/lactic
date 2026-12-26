// This week's basics on Health: cardio minutes and (for those who train strength) strength days against WHO's weekly guideline, and
// the last week's sleep against your need. Numbers come from engine/all-training.ts.

import { CARDIO_MINUTES, STRENGTH_DAYS, type WeeklyBasics } from "@/lib/engine/all-training";
import Link from "next/link";
import { Panel } from "./ui";
import { lifts, sports } from "@/lib/sports";

export default function WeeklyBasicsPanel({ basics, sleep }: { basics: WeeklyBasics; sleep: boolean }) {
  const sleepShare = basics.sleepHours === null ? null : basics.sleepHours / basics.sleepNeedHours;
  return (
    <Panel title="This week's basics" meta="Mon to Sun">
      <div className="divide-y divide-line">
        <Row
          label="Cardio"
          note={`${CARDIO_MINUTES.min} to ${CARDIO_MINUTES.max} min a week (WHO). Hard minutes count double.`}
          value={`${basics.cardioMinutes} min`}
          share={basics.cardioMinutes / CARDIO_MINUTES.max}
          target={CARDIO_MINUTES.min / CARDIO_MINUTES.max}
          met={basics.cardioMinutes >= CARDIO_MINUTES.min}
        />
        {lifts(sports()) && <Row
          label="Strength days"
          note={`${STRENGTH_DAYS} or more a week (WHO)`}
          value={`${basics.strengthDays} of ${STRENGTH_DAYS}`}
          share={basics.strengthDays / STRENGTH_DAYS}
          target={1}
          met={basics.strengthDays >= STRENGTH_DAYS}
          action={{ href: "/lift", label: "Log a lift" }}
        />}
        {sleep && sleepShare !== null && (
          <Row
            label="Sleep"
            note={`Last ${basics.sleepNights} night${basics.sleepNights === 1 ? "" : "s"}, of your ${basics.sleepNeedHours} h need`}
            value={hoursMinutes(basics.sleepHours!)}
            share={sleepShare}
            target={1}
            met={sleepShare >= 0.9}
          />
        )}
      </div>
    </Panel>
  );
}

function Row({
  label,
  note,
  value,
  share,
  target,
  met,
  action,
}: {
  label: string;
  note: string;
  value: string;
  share: number;
  target: number;
  met: boolean;
  action?: { href: string; label: string };
}) {
  return (
    <div className="flex items-center gap-4 py-3 first:pt-0 last:pb-0">
      <div className="min-w-0 flex-1">
        <div className="text-sm">{label}</div>
        <div className="relative my-1.5 h-2 rounded bg-raised">
          <div className="h-full rounded bg-accent" style={{ width: `${Math.min(1, Math.max(0, share)) * 100}%` }} />
          <div className="absolute -top-0.5 -bottom-0.5 w-0.5 bg-ink" style={{ left: `calc(${Math.min(1, target) * 100}% - 1px)` }} />
        </div>
        <div className="text-xs text-muted">
          {note}
          {action && (
            <>
              {" · "}
              <Link href={action.href} className="text-ink underline underline-offset-4">
                {action.label}
              </Link>
            </>
          )}
        </div>
      </div>
      <div className={met ? "text-sm font-medium text-positive" : "text-sm font-medium text-warning"}>{value}</div>
    </div>
  );
}

function hoursMinutes(hours: number): string {
  const h = Math.floor(hours);
  const m = Math.round((hours - h) * 60);
  return m === 60 ? `${h + 1}h` : `${h}h ${String(m).padStart(2, "0")}m`;
}
