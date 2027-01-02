"use client";

import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";

/** A small dialog over whatever is on screen: ×, Escape or a click outside closes it. */
export default function Dialog({ title, line, wide = false, onClose, children }: { title: string; line?: React.ReactNode; wide?: boolean; onClose: () => void; children: React.ReactNode }) {
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const before = document.activeElement;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      // Another dialog opened from this one takes its own Escape.
      const inside = e.target instanceof Element ? e.target.closest("[role=dialog]") : null;
      if (inside && inside !== panel.current) return;
      e.preventDefault();
      close.current();
    };
    window.addEventListener("keydown", onKey, true);
    const first = panel.current?.querySelector<HTMLElement>("[data-autofocus]");
    (first ?? panel.current)?.focus({ preventScroll: true });
    return () => {
      window.removeEventListener("keydown", onKey, true);
      if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true });
    };
  }, []);
  return createPortal(
    // Clicks stay in the dialog: React would pass them on to the card or link it was opened from.
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 px-2 pt-[calc(3rem+env(safe-area-inset-top))] pb-[calc(1rem+env(safe-area-inset-bottom))] sm:px-6 sm:pt-[14vh] sm:pb-16"
      onClick={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={id} className={`relative w-full ${wide ? "max-w-2xl" : "max-w-md"} rounded-xl border border-line bg-ground p-5 text-left text-base text-ink shadow-2xl outline-none sm:p-6`}>
        <button type="button" aria-label="Close" onClick={onClose} className="absolute top-3 right-3 flex size-9 items-center justify-center rounded-md text-2xl leading-none text-muted hover:bg-raised hover:text-ink">
          ×
        </button>
        <h2 id={id} className="pr-10 text-lg font-semibold">
          {title}
        </h2>
        {line && <p className="mt-1 text-sm text-muted">{line}</p>}
        <div className="mt-4">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
