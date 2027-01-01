import { authEnabled } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import { loadDrawnRoute, loadRoutes } from "@/lib/routes";
import type { LatLng } from "@/lib/engine/course/draw";
import RouteBuilder from "./route-builder";

export const metadata = { title: "Draw a route · Lactic" };
export const dynamic = "force-dynamic";

/** Draw a route to ride on the Virtual route tab, or (with ?id=) change one drawn before. */
export default async function DrawRoutePage({ searchParams }: { searchParams: Promise<{ id?: string; from?: string }> }) {
  const { id, from } = await searchParams;
  if (!authEnabled) return <RouteBuilder near={null} from={from} />;
  const supabase = await createClient();
  const editing = id ? await loadDrawnRoute(supabase, id) : null;
  // A new drawing opens where the rider's last route starts, so they're near home.
  const near = editing ? null : await loadRoutes(supabase).then((routes) => routes.find((r) => r.profile.lat?.length)?.profile).catch(() => undefined);
  const start: LatLng | null = near ? [near.lat[0], near.lng[0]] : null;
  return <RouteBuilder key={id ?? "new"} near={start} editing={editing} from={from} />;
}
