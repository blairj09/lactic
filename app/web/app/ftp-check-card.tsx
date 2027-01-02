"use client";

// Today's FTP check, every four weeks: the FTP your normal rides point to and why (engine/ftp-rides.ts), to use
// or keep. When FTP still looks right it's one line.

import Link from "next/link";
import { useState, useTransition } from "react";
import { button } from "@/components/ui";
import type { FtpReading } from "@/lib/engine/ftp-rides";
import { acceptFtp, keepFtp } from "./ftp-check-actions";
import { checkLines } from "./ftp-check-lines";

const DETAILS = (
  <Link href="/ftp" className="inline-flex h-9 items-center px-1 text-sm text-muted underline-offset-4 hover:text-ink hover:underline">
    Details
  </Link>
);

export default function FtpCheckCard({ ftp, reading: r }: { ftp: number; reading: FtpReading }) {
  const [gone, setGone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (gone || r.watts === null) return null;
  const act = (work: () => ReturnType<typeof keepFtp>) =>
    start(async () => {
      const result = await work();
      if (result.ok) setGone(true);
      else setError(result.message);
    });

  if (r.status === "same") {
    return (
      <section aria-label="FTP check" className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg border border-line bg-surface px-4 py-3 text-sm">
        <p>
          <span className="font-medium">FTP check: no change.</span> <span className="num">{ftp} W</span> still fits your rides.
          {error && <span className="text-negative"> {error}</span>}
        </p>
        <span className="flex items-center gap-3">
          {DETAILS}
          <button type="button" className={button.small} disabled={pending} onClick={() => act(keepFtp)}>
            Got it
          </button>
        </span>
      </section>
    );
  }

  const change = r.watts - ftp;
  const down = change < 0;
  return (
    <section aria-label="FTP check" className={`space-y-4 rounded-lg border p-4 sm:p-5 ${down ? "border-warning/40 bg-warning/5" : "border-accent/40 bg-surface"}`}>
      <div className="space-y-1">
        <div className={`text-[11px] font-semibold tracking-wide uppercase ${down ? "text-warning" : "text-accent"}`}>FTP check</div>
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 className="flex items-baseline gap-2">
            <span className="num text-3xl font-semibold tracking-tight">{r.watts} W</span>
            <span className="text-sm text-muted">
              {down ? "down" : "up"} {Math.abs(change)} W from {ftp} W
            </span>
          </h2>
          {r.low !== null && (
            <span className="text-sm text-muted">
              Likely <span className="num">{r.low} to {r.high} W</span>
            </span>
          )}
        </div>
      </div>
      <dl className="divide-y divide-rule text-sm">
        {checkLines(r).map((l) => (
          <div key={l.label} className="grid grid-cols-[1fr_auto] gap-x-4 py-1.5 sm:grid-cols-[8rem_1fr_auto]">
            <dt className="font-medium">{l.label}</dt>
            <dd className="col-span-2 row-start-2 text-muted sm:col-span-1 sm:row-start-auto sm:text-ink">{l.text}</dd>
            <dd className="num col-start-2 row-start-1 text-right text-muted sm:col-start-auto sm:row-start-auto">{l.says}</dd>
          </div>
        ))}
      </dl>
      {down && <p className="text-sm text-muted">This leans on how hard you've ridden lately. If you know you have more in you, keep yours or schedule a ramp test from Details.</p>}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={button.primary} disabled={pending} onClick={() => act(() => acceptFtp(r.watts!))}>
          {pending ? "Saving..." : `Use ${r.watts} W`}
        </button>
        <button type="button" className={button.secondary} disabled={pending} onClick={() => act(keepFtp)}>
          Keep {ftp} W
        </button>
        {DETAILS}
      </div>
      {error && <p className="text-sm text-negative">{error}</p>}
    </section>
  );
}
