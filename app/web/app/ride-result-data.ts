"use server";

// A ride just saved, for the result the end of a ride turns into (ride-result.tsx). Every figure is the
// stored ride's, compared with the day it counts for as on its own page.

import { loadRide, loadStream } from "@/lib/activities";
import { ftpOn, localDate } from "@/lib/engine/activity";
import { LINK_WINDOW_DAYS, markDays } from "@/lib/engine/compliance";
import { addDays } from "@/lib/engine/pmc";
import { formatDay } from "@/lib/format";
import { rideImage } from "@/lib/share/ride-image";
import { createClient } from "@/lib/supabase/server";
import { complianceDays, loadTrainingState, plannedOn, rideDay } from "@/lib/training";
import { readUnits } from "@/lib/units";

export async function loadRideResult(id: string) {
  const supabase = await createClient();
  const [ride, stream, state] = await Promise.all([loadRide(supabase, id), loadStream(supabase, id), loadTrainingState(supabase)]);
  if (!ride) throw new Error("Couldn't find that ride");
  const { athlete } = state;
  const day = localDate(ride.startedAt, athlete.timezone);
  const counted = ride.duplicateOf ? (state.rides.find((r) => r.id === ride.duplicateOf) ?? null) : ride;
  const countsOn = counted ? rideDay(state, counted) : day;
  const mark = markDays(complianceDays(state, addDays(day, -LINK_WINDOW_DAYS - 1), addDays(day, LINK_WINDOW_DAYS + 1)), state.today).get(countsOn) ?? null;
  // A free ride followed no workout, so it stands on its own.
  const free = Boolean(counted && state.rides.find((r) => r.id === counted.id)?.freeRide);
  const ftp = ftpOn(day, athlete.ftpHistory, athlete.ftp);
  return {
    ride,
    stream,
    day,
    planned: free ? null : plannedOn(state, mark?.movedFrom ?? countsOn),
    mark: free ? null : (mark?.mark ?? null),
    ftp,
    timeZone: athlete.timezone,
    image: rideImage(ride, stream, { ftp, maxHr: athlete.maxHr, units: readUnits(), day: formatDay(ride.startedAt, athlete.timezone) }),
  };
}
