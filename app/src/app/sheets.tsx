// What the sheets hold: a ride or a Health number, as on its own page but without the top bar.

import { notFound } from "next/navigation";
import { loadRide } from "@/lib/activities";
import { createClient } from "@/lib/supabase/server";
import RideDetail from "@/app/rides/[id]/ride-detail";
import MetricDetail from "@/app/health/[metric]/metric-detail";
import { isMetric, rangeFrom } from "@/app/health/metrics";
import { ExportRideButton } from "~/data/export-buttons";
import { DemoKeepRiding, DemoStravaButton } from "~/demo/after-ride";

type Search = Promise<{ days?: string | string[] }>;

export async function RideSheet({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // FIT export writes cycling files, so only rides get it.
  const isRide = ((await loadRide(await createClient(), id).catch(() => null))?.sport ?? "ride") === "ride";
  return (
    <>
    <RideDetail
      id={id}
      actions={
        isRide && (
          <>
            <ExportRideButton id={id} />
            <DemoStravaButton id={id} />
          </>
        )
      }
    />
    <DemoKeepRiding id={id} />
    </>
  );
}

export async function MetricSheet({ params, searchParams }: { params: Promise<{ metric: string }>; searchParams: Search }) {
  const { metric } = await params;
  if (!isMetric(metric)) notFound();
  return <MetricDetail metric={metric} days={rangeFrom((await searchParams).days)} />;
}

export async function Vo2maxSheet({ searchParams }: { searchParams: Search }) {
  return <MetricDetail metric="fitness" days={rangeFrom((await searchParams).days)} />;
}
