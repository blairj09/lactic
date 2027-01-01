"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  DIFFICULTIES,
  DIFFICULTY_LABELS,
  RPE_LABELS,
  type Difficulty,
} from "@/lib/engine/feedback";
import type { Session } from "@/lib/engine/library";
import { Segmented, button, input } from "@/components/ui";
import { saveRideFeedback } from "./ride-feedback";
import { AutoTextarea } from "@/components/auto-textarea";

const SKIPPED = "survey.skipped";

/** The survey's answers, for saving with the ride (RideSurvey's onAnswers). */
export interface SurveyAnswers {
  difficulty: Difficulty;
  rpe: number | null;
  note: string;
}

function skippedRides(): string[] {
  try {
    return JSON.parse(localStorage.getItem(SKIPPED) ?? "[]");
  } catch {
    return [];
  }
}

/** The survey as it's being filled in. */
export interface SurveyDraft {
  difficulty: Difficulty | null;
  rpe: number | null;
  note: string;
}
export const EMPTY_SURVEY: SurveyDraft = { difficulty: null, rpe: null, note: "" };

/** The answers worth saving: null until the difficulty is picked. */
export const surveyAnswers = (d: SurveyDraft): SurveyAnswers | null => (d.difficulty ? { ...d, difficulty: d.difficulty } : null);

/** "Felt about right, effort 7". */
export const feltLine = (d: { difficulty: Difficulty; rpe: number | null }) => `Felt ${DIFFICULTY_LABELS[d.difficulty].toLowerCase()}${d.rpe ? `, effort ${d.rpe}` : ""}`;

/** Asked once: a ride saved without an answer isn't asked about again on Today. */
export function skipRide(id: string) {
  try {
    localStorage.setItem(
      SKIPPED,
      JSON.stringify([id, ...skippedRides()].slice(0, 30)),
    );
  } catch {}
}

/** Difficulty, effort and a note, held by whoever shows them. */
export function SurveyFields({ value, onChange, disabled, narrow = false }: { value: SurveyDraft; onChange: (next: SurveyDraft) => void; disabled?: boolean; narrow?: boolean }) {
  const { difficulty, rpe, note } = value;
  return (
    <>
      <Segmented
        label="Difficulty"
        options={DIFFICULTIES.map((d) => ({
          value: d,
          label: DIFFICULTY_LABELS[d],
        }))}
        value={difficulty}
        onChange={(d) => onChange({ ...value, difficulty: d })}
        disabled={disabled}
        wrap={narrow ? "always" : true}
      />
      {difficulty && (
        <>
          <div className="space-y-2">
            <p className="text-sm text-muted">
              Effort, 1 to 10 (optional)
              {rpe !== null && (
                <span className="text-ink">: {RPE_LABELS[rpe]}</span>
              )}
            </p>
            <Segmented
              label="Effort"
              options={Array.from({ length: 10 }, (_, i) => ({
                value: i + 1,
                label: <span className="num">{i + 1}</span>,
              }))}
              value={rpe}
              onChange={(v) => onChange({ ...value, rpe: v === rpe ? null : v })}
              disabled={disabled}
            />
          </div>
          <AutoTextarea
            rows={1}
            className={`${input} h-auto w-full py-2`}
            placeholder="Anything to add? (optional)"
            value={note}
            maxLength={1000}
            onChange={(e) => onChange({ ...value, note: e.target.value })}
            disabled={disabled}
            aria-label="Note"
          />
        </>
      )}
    </>
  );
}

/**
 * After a ride: was it the right difficulty, how hard (RPE), and a note. Only the first answer is
 * needed; Skip hides it. Moves progression levels and the next check-in, and the coach reads it.
 */
export default function RideSurvey({
  ride,
  name,
  session,
  onDone,
  question,
  narrow = false,
  onAnswers,
  className = "",
  always = false,
}: {
  /** A stored ride's id, or the start time of a ride just saved on the Ride page. */
  ride: { id: string } | { appStartedAt: string };
  name: string;
  /** The library workout ridden, when it wasn't the plan's session. */
  session?: Pick<Session, "zone" | "level" | "duration" | "stress"> | null;
  onDone?: () => void;
  /** In place of "How was {name}?", where the ride is already named. */
  question?: string;
  /** In a narrow column: the answers stay two by two. */
  narrow?: boolean;
  /**
   * Asked before the ride is saved (the end of a ride, beside Save ride and Discard): no Save or Skip
   * of its own, the answers go here as they change and are saved with the ride.
   */
  onAnswers?: (answers: SurveyAnswers | null) => void;
  className?: string;
  /** On the ride's own page: there even when skipped, with no Skip. */
  always?: boolean;
}) {
  const router = useRouter();
  const key = "id" in ride ? ride.id : ride.appStartedAt;
  const [draft, setDraft] = useState(EMPTY_SURVEY);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(
    null,
  );
  const [hidden, setHidden] = useState(false);
  const [pending, start] = useTransition();

  useEffect(() => {
    if (!onAnswers && !always && skippedRides().includes(key)) setHidden(true);
  }, [key, onAnswers, always]);
  useEffect(() => onAnswers?.(surveyAnswers(draft)), [onAnswers, draft]);

  if (hidden) return null;
  if (result?.ok) return <p className={`text-sm text-muted ${className}`}>{result.message}</p>;

  const submit = () =>
    start(async () => {
      const answers = surveyAnswers(draft);
      if (!answers) return;
      const saved = await saveRideFeedback({
        ...("id" in ride
          ? { rideId: ride.id }
          : { appStartedAt: ride.appStartedAt }),
        ...answers,
        session,
      });
      setResult(saved);
      if (saved.ok) {
        onDone?.();
        router.refresh();
      }
    });

  const skip = () => {
    skipRide(key);
    setHidden(true);
    onDone?.();
  };

  return (
    <div className={`space-y-4 ${className}`}>
      <p className="text-sm font-medium">{question ?? `How was ${name}?`}</p>
      <SurveyFields value={draft} onChange={setDraft} disabled={pending} narrow={narrow} />
      {!onAnswers && (
        <div className="flex flex-wrap items-center gap-3">
          <button
            className={button.smallPrimary}
            disabled={!draft.difficulty || pending}
            onClick={submit}
          >
            {pending ? "Saving..." : "Save"}
          </button>
          {!always && (
            <button className={button.ghost} disabled={pending} onClick={skip}>
              Skip
            </button>
          )}
        </div>
      )}
      {result && !result.ok && (
        <p className="text-sm text-negative" role="alert">
          {result.message}
        </p>
      )}
    </div>
  );
}
