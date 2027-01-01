"use client";

// The end of a ride once it's saved: how it went, where Save ride was, so there's no other page to open.

import { useEffect, useState } from "react";
import Link from "next/link";
import { button } from "@/components/ui";
import type { Session } from "@/lib/engine/library";
import { ShareImageButton } from "~/share/share-image";
import CompletedRide from "./completed-ride";
import { saveRideFeedback } from "./ride-feedback";
import { loadRideResult } from "./ride-result-data";
import { EMPTY_SURVEY, SurveyFields, feltLine, surveyAnswers, type SurveyAnswers, type SurveyDraft } from "./ride-survey";

export default function RideResult({
  rideId,
  felt,
  session,
  onFelt,
  done,
  actions,
}: {
  rideId: string;
  felt: SurveyAnswers | null;
  /** The library workout ridden, when it wasn't the plan's session. */
  session?: Pick<Session, "zone" | "level" | "duration" | "stress"> | null;
  onFelt: (felt: SurveyAnswers) => void;
  /** The main button, first in the row (a phone has its own). */
  done?: React.ReactNode;
  /** More buttons beside See the whole ride. */
  actions?: React.ReactNode;
}) {
  const [result, setResult] = useState<Awaited<ReturnType<typeof loadRideResult>> | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let gone = false;
    loadRideResult(rideId).then(
      (r) => !gone && setResult(r),
      (e: unknown) => {
        console.error("Couldn't read the saved ride:", e);
        if (!gone) setFailed(true);
      },
    );
    return () => void (gone = true);
  }, [rideId]);

  const next = (
    <div className="flex flex-wrap items-center gap-2">
      {done}
      <Link href={`/rides/${rideId}`} className={button.small}>
        See the whole ride
      </Link>
      {result && <ShareImageButton rideId={rideId} date={result.day} image={result.image} />}
      {actions}
    </div>
  );
  const feltShown = <Felt rideId={rideId} felt={felt} session={session} onFelt={onFelt} />;
  if (!result)
    return (
      <div className="space-y-4">
        <p className="text-[15px] text-muted">{failed ? "Saved. Its numbers are on the ride's page." : "Saved"}</p>
        {feltShown}
        {next}
      </div>
    );
  return (
    <CompletedRide
      ride={result.ride}
      others={[]}
      stream={result.stream}
      planned={result.planned}
      mark={result.mark}
      answer={null}
      ftp={result.ftp}
      timeZone={result.timeZone}
      saved={{ felt: feltShown, actions: next }}
    />
  );
}

/** How it felt in a line, and the questions again only when asked for. */
function Felt({ rideId, felt, session, onFelt }: Pick<Parameters<typeof RideResult>[0], "rideId" | "felt" | "session" | "onFelt">) {
  const [draft, setDraft] = useState<SurveyDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!draft)
    return (
      <p className="text-[15px] text-muted">
        {felt && `${feltLine(felt)} · `}
        <button type="button" className="text-ink underline decoration-rule underline-offset-4" onClick={() => setDraft(felt ?? EMPTY_SURVEY)}>
          {felt ? "Change" : "Add how it felt"}
        </button>
      </p>
    );
  const save = async () => {
    const answers = surveyAnswers(draft);
    if (!answers) return;
    setSaving(true);
    setError(null);
    const saved = await saveRideFeedback({ rideId, ...answers, session });
    setSaving(false);
    if (!saved.ok) return setError(saved.message);
    onFelt(answers);
    setDraft(null);
  };
  return (
    <div className="space-y-4">
      <SurveyFields value={draft} onChange={setDraft} disabled={saving} />
      <div className="flex items-center gap-3">
        <button type="button" className={button.smallPrimary} disabled={!draft.difficulty || saving} onClick={() => void save()}>
          {saving ? "Saving..." : "Save"}
        </button>
        <button type="button" className={button.ghost} disabled={saving} onClick={() => setDraft(null)}>
          Cancel
        </button>
      </div>
      {error && (
        <p className="text-sm text-negative" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
