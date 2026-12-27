import Link from "next/link";
import Nav from "@/components/nav";
import { Page, PageHeader } from "@/components/ui";
import { WAIT_LABELS, type FtpReading } from "@/lib/engine/ftp-rides";
import { describeProvenance, ftpProvenance } from "@/lib/engine/provenance";
import { loadFtpCheck } from "@/lib/ftp-rides-data";
import { ftpSource } from "@/lib/ftp-source";
import { createClient } from "@/lib/supabase/server";
import { loadTrainingState } from "@/lib/training";
import RampTestLink from "./ramp-test-link";

export const metadata = { title: "FTP details · My Coach" };
export const dynamic = "force-dynamic";

const day = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** What the rider's rides say FTP is, what that rests on, and where FTP has been. */
export default async function FtpPage() {
  const supabase = await createClient();
  const state = await loadTrainingState(supabase);
  const { athlete, today } = state;
  const check = await loadFtpCheck(supabase, state);
  const history = [...athlete.ftpHistory].filter((h) => h.effectiveDate <= today).sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate));
  return (
    <>
      <Nav current="/" />
      <Page>
        <Link href="/" className="inline-flex items-center gap-1 text-sm text-muted underline-offset-4 hover:text-ink hover:underline">
          ← Today
        </Link>
        <PageHeader title="FTP details" line={check && ftpSource() === "rides" ? `Next check ${check.next === today ? "today" : day(check.next)}` : undefined} />
        {check ? (
          <Reading ftp={athlete.ftp!} reading={check.reading} />
        ) : (
          <p className="text-sm text-muted">
            <Link href="/settings#profile" className="text-ink underline underline-offset-4">
              Set your FTP
            </Link>{" "}
            to start checking it.
          </p>
        )}
        {history.length > 0 && (
          <section aria-label="FTP history" className="space-y-2">
            <h2 className="text-base font-medium">FTP history</h2>
            <ul className="divide-y divide-rule rounded-lg border border-line bg-surface text-sm">
              {history.slice(0, 12).map((h) => (
                <li key={h.effectiveDate} className="flex items-baseline justify-between gap-4 px-4 py-2.5">
                  <span className="text-muted">{describeProvenance(ftpProvenance([h], today)!, today)}</span>
                  <span className="num font-medium">{h.watts} W</span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {athlete.ftp && <RampTestLink />}
      </Page>
    </>
  );
}

function Reading({ ftp, reading: r }: { ftp: number; reading: FtpReading }) {
  const work = r.work === null ? 0 : Math.round(r.work * 100);
  return (
    <section aria-label="What your rides say" className="divide-y divide-rule rounded-lg border border-line bg-surface">
      <div className="space-y-1 p-4 sm:p-5">
        <p className="text-base font-medium">
          {r.status === "wait" ? "No estimate yet" : r.status === "same" ? `${ftp} W still fits` : `About ${r.watts} W`}
          {r.low !== null && <span className="num ml-2 text-sm font-normal text-muted">{r.low} to {r.high} W</span>}
        </p>
        <p className="text-sm text-muted">
          {r.wait
            ? WAIT_LABELS[r.wait]
            : r.basis === "ridden"
              ? "From 20 minutes you rode lately."
              : `Your last hard 20 minutes, corrected by ${r.rides} rides in the last 6 weeks. ${r.status === "same" ? `The estimate is ${r.watts} W, too close to call a change.` : ""}`}
        </p>
      </div>
      {r.effort && (
        <Sign title="Hard 20 minutes" says={`${Math.round(r.effort.watts)} W`}>
          {Math.round(r.effort.best)} W on {day(r.effort.date)}
          {r.effort.heartRate ? ` at ${Math.round(r.effort.heartRate)} bpm` : ""}. FTP is about 95% of it.
        </Sign>
      )}
      {r.since !== null && (
        <Sign title="Efforts since" says={`${r.since} W`}>
          Your best 3 to 60 minutes in the last 6 weeks, scaled to the heart rate of a hard 20 minutes.
        </Sign>
      )}
      {r.work !== null && (
        <Sign title="Training" says={work ? `${work > 0 ? "+" : "−"}${Math.abs(work)}%` : "Same"}>
          Work in the last 6 weeks, against the 6 weeks before that hard 20 minutes.
        </Sign>
      )}
      {r.basis === "efforts" && (
        <p className="p-4 text-sm text-muted sm:p-5">
          On 54 riders it hadn&apos;t seen, it was typically off by 5%, against 7% for keeping the old number.
        </p>
      )}
    </section>
  );
}

function Sign({ title, says, children }: { title: string; says: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-6 p-4 sm:p-5">
      <div className="space-y-1">
        <h3 className="text-sm font-medium">{title}</h3>
        <p className="max-w-prose text-sm text-muted">{children}</p>
      </div>
      <div className="num flex-none text-right text-sm font-medium">{says}</div>
    </div>
  );
}
