import Link from "next/link";
import Nav from "@/components/nav";
import { Page } from "@/components/ui";
import { loadRide } from "@/lib/activities";
import { createClient } from "@/lib/supabase/server";
import RideDetail from "./ride-detail";
import { ExportRideButton } from "~/data/export-buttons";
import { DemoKeepRiding, DemoStravaButton } from "~/demo/after-ride";

export const metadata = { title: "Ride · My Coach" };
export const dynamic = "force-dynamic";

export default async function RidePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // FIT export writes cycling files, so only rides get it.
  const isRide = ((await loadRide(await createClient(), id).catch(() => null))?.sport ?? "ride") === "ride";
  return (
    <>
      <Nav current="/progress" />
      <Page>
        <RideDetail
          id={id}
          actions={
            <>
              {isRide && <ExportRideButton id={id} />}
              {isRide && <DemoStravaButton id={id} />}
              <Link href="/progress?tab=rides" className="text-sm text-muted hover:text-ink">
                All rides
              </Link>
            </>
          }
        />
      </Page>
      <DemoKeepRiding id={id} />
    </>
  );
}
