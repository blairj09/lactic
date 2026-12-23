// The first-run tour: a card that walks the top bar screen by screen, a short list of what setup
// left undone, and the parts of the Ride screen.

import { useEffect, useLayoutEffect, useState } from "react";
import { useNavigate } from "react-router";
import { button } from "@/components/ui";
import { remembered } from "@/lib/ble/devices";
import { useCoachMode } from "~/app/coach-mode";
import { coachChosen } from "~/ai/settings";
import { createClient } from "~/db/supabase-client";
import { FIRST_STOP, stepsFor } from "./steps";
import { features } from "@/lib/features";
import { sports } from "@/lib/sports";
import { getSetting } from "~/settings/store";
import { endTour, goToStep, startTour, tourDoneKey, useTourStep } from "./store";
import { MarkTile } from "~/app/brand";
import { isPhone } from "~/platform/native";

interface Gap {
  label: string;
  section: string;
}

/** What setup was skipped, so the Settings stop can point at it. */
function useSetupGaps(active: boolean, mode: string): Gap[] | null {
  const [gaps, setGaps] = useState<Gap[] | null>(null);
  useEffect(() => {
    if (!active) return;
    const supabase = createClient();
    void Promise.all([
      supabase.from("athlete_settings").select("ftp_watts").maybeSingle(),
      supabase.from("intervals_connections").select("user_id").maybeSingle(),
      coachChosen(),
    ]).then(([athlete, icu, chose]) => {
      const out: Gap[] = [];
      if (!athlete.data?.ftp_watts) out.push({ label: "Your FTP, for training zones", section: "profile" });
      if (!remembered("trainer")) out.push({ label: "Pair your smart trainer", section: "gear" });
      if (!icu.data) out.push({ label: "Bring in your rides from intervals.icu", section: "connections" });
      if (mode === "none" && !chose) out.push({ label: "Choose a coach, if you'd like one", section: "coach-settings" });
      setGaps(out);
    });
  }, [active, mode]);
  return gaps;
}

const NAV_HEIGHT = 56;

/** The step's element that's on screen: on a phone the screens sit in the bottom tab bar, not the top bar. */
function find(target: string) {
  const all = Array.from(document.querySelectorAll(`[data-tour="${target}"]`)).map((found) =>
    getComputedStyle(found).display === "contents" ? found.firstElementChild : found,
  );
  return all.find((el) => el && el.getBoundingClientRect().width > 0) ?? all[0] ?? null;
}

/** Where the step's element is, scrolled into view once it shows up. */
function useTarget(target: string | undefined, key: unknown) {
  const [rect, setRect] = useState<DOMRect | null>(null);
  useLayoutEffect(() => {
    setRect(null);
    if (!target) return;
    let frame = 0;
    let scrolled = false;
    const measure = () => {
      const el = find(target);
      const r = el?.getBoundingClientRect();
      if (!el || !r || r.width === 0) return setRect(null);
      if (!scrolled) {
        scrolled = true;
        // Bring it into view under the top bar; tall parts go to the top.
        const room = window.innerHeight - NAV_HEIGHT;
        const want = r.height > room * 0.6 ? r.top - NAV_HEIGHT - 16 : r.top - NAV_HEIGHT - (room - r.height) / 3;
        if (r.top < NAV_HEIGHT || r.bottom > window.innerHeight || r.height > room * 0.6) window.scrollBy({ top: want });
        return requestAnimationFrame(() => setRect(el.getBoundingClientRect()));
      }
      setRect(r);
    };
    // Screens load lazily, so keep looking for a moment.
    const poll = setInterval(measure, 200);
    const stop = setTimeout(() => clearInterval(poll), 3000);
    const onChange = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener("resize", onChange);
    window.addEventListener("scroll", onChange, true);
    return () => {
      clearInterval(poll);
      clearTimeout(stop);
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", onChange);
      window.removeEventListener("scroll", onChange, true);
    };
  }, [target, key]);
  return rect;
}

const CARD_WIDTH = 380;
const PAD = 6;
/** About the height of a card with a few lines of text. */
const CARD_ROOM = 250;

export function Tour() {
  const at = useTourStep();
  const mode = useCoachMode();
  const navigate = useNavigate();
  const phone = isPhone();
  const steps = stepsFor(mode, features(), phone, sports());
  const step = at === null ? null : steps[Math.min(at, steps.length - 1)];
  const rect = useTarget(step?.target, at);
  const gaps = useSetupGaps(step?.id === "settings", mode);

  // Offered on first open; until it's finished or turned down, the offer comes back when Lactic opens.
  useEffect(() => {
    void getSetting(tourDoneKey(), false).then((seen) => {
      if (!seen) startTour();
    });
  }, []);

  useEffect(() => {
    if (step?.route) navigate(step.route);
  }, [step?.route, navigate]);

  useEffect(() => {
    if (at === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") void endTour();
      if (e.key === "ArrowRight" && at < steps.length - 1) goToStep(at + 1);
      if (e.key === "ArrowLeft" && at > FIRST_STOP) goToStep(at - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [at, steps.length]);

  if (at === null || !step) return null;

  const index = steps.indexOf(step);
  const last = index === steps.length - 1;
  const first = index === 0;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  // On a phone the card spans the screen, and sits at the bottom where a thumb reaches it.
  const width = phone ? vw - 24 : Math.min(CARD_WIDTH, vw - 32);
  const left = phone ? 12 : rect ? Math.max(16, Math.min(rect.left + rect.width / 2 - width / 2, vw - width - 16)) : 0;
  const bottomSheet: React.CSSProperties = { bottom: "calc(16px + env(safe-area-inset-bottom))", left, width };
  // Below the part if there's room, else above it, else in the corner over it.
  const cardStyle: React.CSSProperties = !rect
    ? phone
      ? bottomSheet
      : { top: "50%", left: "50%", transform: "translate(-50%, -50%)", width: Math.min(CARD_WIDTH + 40, vw - 32) }
    : vh - rect.bottom >= CARD_ROOM
      ? { top: rect.bottom + PAD + 12, left, width }
      : rect.top - NAV_HEIGHT >= CARD_ROOM
        ? { bottom: vh - rect.top + PAD + 12, left, width }
        : phone
          ? bottomSheet
          : { bottom: 24, right: 24, width };

  const openSection = (section: string) => {
    void endTour();
    navigate(`/settings`);
    setTimeout(() => document.getElementById(section)?.scrollIntoView({ behavior: "smooth" }), 400);
  };

  return (
    <div className="fixed inset-0 z-[60]" role="dialog" aria-modal="true" aria-labelledby="tour-title">
      {rect ? (
        <div
          aria-hidden
          className="pointer-events-none absolute rounded-lg transition-all duration-300"
          style={{ top: rect.top - PAD, left: rect.left - PAD, width: rect.width + PAD * 2, height: rect.height + PAD * 2, boxShadow: "0 0 0 2px var(--accent), 0 0 0 9999px rgb(0 0 0 / 0.55)" }}
        />
      ) : (
        <div aria-hidden className="absolute inset-0 bg-black/55" />
      )}
      <div className={`absolute space-y-4 border border-line bg-surface p-5 shadow-2xl transition-all duration-300 ${phone && (first || !rect) ? "rounded-2xl" : "rounded-xl"}`} style={cardStyle}>
        {first && <MarkTile size={40} />}
        <div className="space-y-1.5">
          {!first && (
            <p className="num text-xs text-faint">
              {index} of {steps.length - 1}
            </p>
          )}
          <h2 id="tour-title" className="text-lg font-semibold tracking-tight">
            {step.title}
          </h2>
          <p className="text-sm text-muted">{step.body}</p>
        </div>
        {step.id === "settings" && gaps && gaps.length > 0 && (
          <div className="space-y-2">
            <p className="text-sm font-medium">Not set up yet</p>
            <ul className="space-y-1">
              {gaps.map((g) => (
                <li key={g.label}>
                  <button type="button" className="text-left text-sm text-ink underline decoration-line underline-offset-4 hover:decoration-ink" onClick={() => openSection(g.section)}>
                    {g.label}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="flex items-center justify-between gap-3 pt-1">
          {last ? (
            <span />
          ) : (
            <button type="button" className={button.ghost} onClick={() => void endTour()}>
              {first ? "Not now" : "Skip"}
            </button>
          )}
          <div className="flex items-center gap-2">
            {/* Not back to the intro card: the rider already chose to see the tour. */}
            {index > FIRST_STOP && (
              <button type="button" className={button.small} onClick={() => goToStep(index - 1)}>
                Back
              </button>
            )}
            {last ? (
              <button type="button" className={button.smallPrimary} onClick={() => void endTour()} autoFocus>
                Done
              </button>
            ) : (
              <button type="button" className={button.smallPrimary} onClick={() => goToStep(index + 1)} autoFocus>
                {first ? "Take the tour" : "Next"}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
