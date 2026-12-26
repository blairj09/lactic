"use client";

import { useState, useTransition } from "react";
import { button } from "@/components/ui";
import { scheduleRampTest } from "../actions";

/** For riders who'd rather test: puts a ramp test on the next good day. */
export default function RampTestLink() {
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm text-muted">
      <button type="button" className={button.small} disabled={pending || Boolean(message)} onClick={() => start(async () => setMessage((await scheduleRampTest()).message))}>
        {pending ? "Planning..." : "Schedule a ramp test"}
      </button>
      <span role="status">{message ?? "Prefer a test? Your result replaces the estimate."}</span>
    </div>
  );
}
