// Settings → Getting started: the tour again, any time.

import { useNavigate } from "react-router";
import { button } from "@/components/ui";
import { startTour } from "./store";
import { FIRST_STOP } from "./steps";

export function TakeTour() {
  const navigate = useNavigate();
  return (
    <button
      type="button"
      className={button.secondary}
      // Option-click opens on the first-open welcome card, for testing it on a set-up install.
      onClick={(e) => {
        navigate("/");
        startTour(e.altKey ? 0 : FIRST_STOP);
      }}
    >
      Take the tour
    </button>
  );
}

/** The tour as a quiet link, for Today's "Finish setting up". */
export function TakeTourLink() {
  return (
    <button
      type="button"
      className="underline underline-offset-4 hover:text-ink"
      onClick={() => startTour(FIRST_STOP)}
    >
      Take the tour
    </button>
  );
}
