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

/** What each sign says FTP is, how much it counts, and where FTP has been. */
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
  const { heartRate: h, workouts: w, allOut, floor } = r.signs;
  const share = (part: number | undefined) => (part ? `counts ${Math.round(part * 100)}%` : null);
  const power = h && Math.round((h.watts / ftp - 1) * 1000) / 10;
  return (
    <section aria-label="What your rides say" className="divide-y divide-rule rounded-lg border border-line bg-surface">
      <div className="space-y-1 p-4 sm:p-5">
        <p className="text-base font-medium">
          {r.status === "wait" ? "No estimate yet" : r.status === "same" ? `${ftp} W still fits` : `About ${r.watts} W`}
          {r.low !== null && <span className="num ml-2 text-sm font-normal text-muted">{r.low} to {r.high} W</span>}
        </p>
        <p className="text-sm text-muted">
          {r.wait ? `${WAIT_LABELS[r.wait]} ` : ""}
          From {r.rides} {r.rides === 1 ? "ride" : "rides"} with power, {day(r.from)} to {day(r.to)}. Each sign gives its own FTP, and the surer it is the more it counts.
        </p>
      </div>
      <Sign title="Heart rate at the same power" says={h && `${Math.round(h.watts)} W`} note={share(r.weights?.heartRate)}>
        {h
          ? `Steady blocks at about ${Math.round(h.power)} W sit at ${Math.round(h.now)} bpm. Around the time you last set your FTP it was ${Math.round(h.before)}. ${power ? `That's ${Math.abs(power)}% ${power > 0 ? "more" : "less"} power for the same heart rate.` : "That's the same power for the same heart rate."}`
          : "Needs a heart rate strap and steady blocks of 8 minutes or more, on 3 days around when you last set your FTP and 3 days since."}
      </Sign>
      <Sign title="How hard workouts went" says={w && `${Math.round(w.watts)} W`} note={share(r.weights?.workouts)}>
        {w
          ? `${w.finished} of ${w.sessions} hard sessions finished on target${w.felt === null ? "" : `, felt ${Math.round(w.felt * 10) / 10} of 10 on average`}. About 7 is right for the FTP you have.`
          : "Needs 3 sweet spot, threshold or VO2 max workouts, ridden in Lactic and rated after."}
      </Sign>
      <Sign
        title="Best efforts"
        says={allOut ? `${Math.round(allOut.watts)} W` : floor !== null ? `${floor} W or more` : null}
        note={share((r.weights?.allOut ?? 0) + (r.weights?.floor ?? 0)) ?? (floor !== null ? "sets a minimum" : null)}
      >
        {allOut
          ? `${Math.round(allOut.best)} W for 20 minutes on ${day(allOut.date)}, with your heart rate at threshold or higher.`
          : "Your best 3 to 20 minutes. Workouts hold you to a target, so these only show the least your FTP can be, unless you went all out for 20 minutes."}
      </Sign>
    </section>
  );
}

function Sign({ title, says, note, children }: { title: string; says: string | null; note: string | null; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-6 p-4 sm:p-5">
      <div className="space-y-1">
        <h3 className="text-sm font-medium">{title}</h3>
        <p className="max-w-prose text-sm text-muted">{children}</p>
      </div>
      <div className="flex-none text-right">
        <div className="num text-sm font-medium">{says ?? "–"}</div>
        {note && <div className="text-xs text-muted">{note}</div>}
      </div>
    </div>
  );
}
