// Whether the rider is on another screen while the ride carries on (src/ride/ride-host.tsx), and the
// way back to it. Where nothing keeps the ride screen, such as the website's test ride, it's never away.

import { createContext, useContext } from "react";

export interface RideAway {
  away: boolean;
  /** Opens the Ride screen. */
  back: () => void;
}

export const RideAwayContext = createContext<RideAway>({ away: false, back: () => undefined });

export const useRideAway = () => useContext(RideAwayContext);
