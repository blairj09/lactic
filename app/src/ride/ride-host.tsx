// The Ride screen, kept running while a ride is under way whatever screen is open: the ride's clock,
// recording and trainer control live in it, so closing it would end the ride. On other screens it's
// hidden, and the overlay shows the ride (web/app/ride/ride-screen.tsx opens it).

import { useMemo, useState, useSyncExternalStore } from "react";
import { Route, Routes, useNavigate, type Location } from "react-router";
import { isRiding, subscribeRiding } from "@/lib/live-ride";
import { RideAwayContext } from "@/lib/ride-away";
import { ServerPage } from "~/app/server-page";
import { HeldPlace } from "./held-place";

/** `location`: the page showing, under a sheet when one is open. */
export function RideHost({ load, location }: { load: Parameters<typeof ServerPage>[0]["load"]; location: Location }) {
  const navigate = useNavigate();
  const riding = useSyncExternalStore(subscribeRiding, isRiding, isRiding);
  const [place] = useState(() => new HeldPlace<Location>());
  const at = place.at(location, riding);
  const away = location.pathname !== "/ride";
  const value = useMemo(() => ({ away, back: () => void navigate("/ride") }), [away, navigate]);
  if (!at) return null;
  return (
    <RideAwayContext value={value}>
      <div hidden={away}>
        <Routes location={at}>
          {/* Data that changes mid-ride is loaded once the ride is over, so nothing restarts the screen. */}
          <Route path="/ride" element={<ServerPage load={load} hold={riding} />} />
        </Routes>
      </div>
    </RideAwayContext>
  );
}
