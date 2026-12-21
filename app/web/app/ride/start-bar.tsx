"use client";

// Before a ride, Start stays on screen: this bar holds it whenever the player's own Start button is
// scrolled out of view, with what you're about to ride. Lactic's blue in light and dark, and wider than
// the page's column, so it never reads as part of the list behind it.

import { useEffect, useState, type RefObject } from "react";
import { formatTime, playLabel, type PlayerControls, type PlayerData } from "./player";

/** Whether `within`'s Start button is off screen. */
function useOffScreen(within: RefObject<HTMLElement | null>): boolean {
  const [off, setOff] = useState(false);
  useEffect(() => {
    const target = within.current?.querySelector("[data-start]");
    if (!target) return;
    const seen = new IntersectionObserver(([entry]) => setOff(!entry.isIntersecting), { threshold: 0.6 });
    seen.observe(target);
    return () => seen.disconnect();
  }, [within]);
  return off;
}

export function StartBar({ data, controls, player }: { data: PlayerData; controls: PlayerControls; player: RefObject<HTMLElement | null> }) {
  const off = useOffScreen(player);
  // Panels in the window's corner (an AI coach's suggestions) sit clear of the bar while it's there.
  useEffect(() => {
    if (!off) return;
    document.documentElement.style.setProperty("--start-bar", "6rem");
    return () => void document.documentElement.style.removeProperty("--start-bar");
  }, [off]);
  if (!off) return null;
  const free = !!data.erg || data.appTrainer || !!data.virtualRoute;
  const hint = !controls.canPlay ? (controls.playNeeds ?? "Connect the trainer first") : data.startIn !== null ? `Starting in ${data.startIn}` : data.autoStart ? "Start, or just pedal" : null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-30 px-2 pb-2 md:bottom-0 md:px-3 md:pb-4">
      <section aria-label="Ready to ride" className="pointer-events-auto mx-auto flex max-w-[75rem] items-center gap-4 rounded-xl bg-[#2b55d6] py-3 pl-5 pr-3 text-white shadow-[0_10px_32px_rgb(0_0_0/0.35)] hc:outline hc:outline-2 hc:outline-white">
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{data.workout.name}</p>
          <p className="truncate text-sm text-white/85">
            {!free && <span className="num">{formatTime(data.duration)}</span>}
            {!free && hint && " · "}
            {hint}
          </p>
        </div>
        <button
          className="inline-flex h-12 shrink-0 items-center justify-center gap-2 rounded-lg bg-white px-6 text-base font-medium text-[#0e1014] transition-opacity hover:opacity-85 disabled:opacity-60 md:min-w-44"
          disabled={!controls.canPlay}
          onClick={() => controls.onPlayPause()}
          aria-label={playLabel(data)}
        >
          <svg viewBox="0 0 24 24" className="size-5" fill="currentColor" aria-hidden>
            <path d="M8 5v14l11-7z" />
          </svg>
          Start
        </button>
      </section>
    </div>
  );
}
