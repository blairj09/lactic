// The phone apps' question before the coach shares anything (sharing.ts): who gets it and what goes, with
// Allow and Don't allow. It comes up by itself once the coach is ready to run on this phone, and only
// those two buttons answer it.

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { button, Result } from "@/components/ui";
import { isRiding, subscribeRiding } from "@/lib/live-ride";
import { openExternal, phoneHealthName, phoneWord } from "~/platform/native";
import { PRIVACY_URL } from "~/platform/links";
import { useTourStep } from "~/tour/store";
import { answerSharing, askSharing, onAskSharing, useSharing } from "./sharing";

export function SharingPrompt() {
  const state = useSharing();
  const riding = useSyncExternalStore(subscribeRiding, isRiding, isRiding);
  const touring = useTourStep() !== null;
  const [asked, setAsked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => onAskSharing(() => setAsked(true)), []);
  // A ride or the tour goes first; the coach stays off meanwhile.
  const open = Boolean(state && state.sharing !== "allowed" && !riding && (asked || (state.sharing === "unasked" && state.ready && !touring)));
  useEffect(() => {
    if (open) panel.current?.focus({ preventScroll: true });
  }, [open]);
  if (!state || !open) return null;

  const to = state.company;
  const answer = async (allowed: boolean) => {
    setBusy(true);
    setError(null);
    try {
      await answerSharing(to, allowed);
      setAsked(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="fixed inset-0 z-[55] flex items-end justify-center bg-black/50 sm:items-center sm:px-6">
      <div
        ref={panel}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="sharing-title"
        className="max-h-full w-full overflow-y-auto rounded-t-2xl border border-line bg-surface px-5 pt-6 pb-[max(env(safe-area-inset-bottom),20px)] text-[15px] text-ink shadow-2xl outline-none sm:max-w-md sm:rounded-xl sm:p-6"
      >
        <h2 id="sharing-title" className="text-xl font-semibold tracking-tight">
          Share your training with {to.name}?
        </h2>
        <p className="mt-2 text-muted">Your coach runs on {to.name}, the AI service you picked. To coach you, it sends:</p>
        <ul className="mt-3 divide-y divide-line border-y border-line">
          <Item title="What you write" line="Messages, notes and photos you add" />
          <Item title="Your training" line="Plan, rides, events and goals" />
          <Item title="Your health data" line={`Recovery, sleep, heart rate and weight, including from ${phoneHealthName()}`} />
        </ul>
        <p className="mt-3 text-sm text-muted">
          {to.id === "openrouter" && `OpenRouter passes it on to a company that runs your model${state.model ? ` (${state.model})` : ""}. `}
          Nothing goes to Lactic. Change this any time in Settings → Coach.{" "}
          <button type="button" className="text-ink underline underline-offset-4" onClick={() => void openExternal(PRIVACY_URL)}>
            Privacy policy
          </button>
        </p>
        {error && <Result ok={false}>{error}</Result>}
        <div className="mt-5 space-y-2.5">
          <button type="button" className={`${button.primary} h-12 w-full text-base`} disabled={busy} onClick={() => void answer(true)}>
            Allow
          </button>
          <button type="button" className={`${button.secondary} h-12 w-full text-base`} disabled={busy} onClick={() => void answer(false)}>
            Don&apos;t allow
          </button>
        </div>
      </div>
    </div>
  );
}

function Item({ title, line }: { title: string; line: string }) {
  return (
    <li className="py-2.5">
      <span className="block font-medium">{title}</span>
      <span className="block text-sm text-muted">{line}</span>
    </li>
  );
}

/** In place of the chat while the rider hasn't allowed sharing. */
export function CoachOff({ company }: { company: string }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center px-8 pb-24 text-center">
      <h3 className="text-lg font-semibold">Coach is off on this {phoneWord()}</h3>
      <p className="mt-2 text-sm text-muted">It needs your OK to share your training with {company}. The rest of Lactic works without it.</p>
      <button type="button" className={`${button.primary} mt-5 h-12 w-full text-base`} onClick={askSharing}>
        Turn on Coach
      </button>
    </div>
  );
}
