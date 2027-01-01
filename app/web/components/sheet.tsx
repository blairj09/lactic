"use client";

import { useEffect, useRef, useState } from "react";

/** How far down a swipe closes the sheet. */
const CLOSE_PX = 90;

/**
 * A sheet over the page: × , Escape, a click outside or, on a phone, a swipe down closes it. On a phone it
 * rises from the bottom and scrolls inside; on a computer it scrolls over the page.
 */
export default function Sheet({ children, onClose, onExpand, label }: { children: React.ReactNode; onClose: () => void; /** Opens what the sheet shows as a page of its own. */ onExpand: () => void; label: string }) {
  const outer = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  const [drag, setDrag] = useState(0);
  const start = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const before = document.activeElement;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      // A dialog opened from the sheet, or the coach beside it, takes its own Escape.
      const inside = e.target instanceof Element ? e.target.closest("[role=dialog], aside") : null;
      if (!inside || inside === panel.current) close.current();
    };
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panel.current?.focus({ preventScroll: true });
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true });
    };
  }, []);

  const swipe = {
    onTouchStart: (e: React.TouchEvent) => {
      const t = e.touches[0];
      // Maps and text fields have their own drags; a scrolled sheet scrolls back up first.
      const own = e.target instanceof Element && e.target.closest(".maplibregl-map, input, textarea, select, [role=dialog]") !== panel.current;
      start.current = t && e.touches.length === 1 && !own && (panel.current?.scrollTop ?? 0) <= 0 && window.innerWidth < 640 ? { x: t.clientX, y: t.clientY } : null;
    },
    onTouchMove: (e: React.TouchEvent) => {
      const t = e.touches[0];
      if (!start.current || !t) return;
      const dx = Math.abs(t.clientX - start.current.x);
      const dy = t.clientY - start.current.y;
      if (drag === 0 && (dy < -4 || dx > Math.abs(dy) * 1.2)) start.current = dx < 8 && Math.abs(dy) < 8 ? start.current : null;
      else setDrag(Math.max(0, dy));
    },
    onTouchEnd: () => {
      start.current = null;
      if (drag > CLOSE_PX) close.current();
      setDrag(0);
    },
    onTouchCancel: () => {
      start.current = null;
      setDrag(0);
    },
  };

  return (
    <div
      ref={outer}
      className="over-page fixed inset-0 z-40 flex items-end justify-center bg-black/50 pt-[calc(3rem+env(safe-area-inset-top))] sm:items-start sm:overflow-y-auto sm:px-6 sm:pt-14 sm:pb-10"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        ref={panel}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        {...swipe}
        style={drag > 0 ? { transform: `translateY(${drag}px)` } : undefined}
        className="relative h-full w-full overflow-y-auto overscroll-contain rounded-t-2xl bg-ground shadow-2xl outline-none sm:h-auto sm:min-h-[60vh] sm:max-w-6xl sm:overflow-visible sm:rounded-xl"
      >
        <div className="sticky top-0 z-20 flex h-11 items-center justify-end rounded-t-2xl bg-ground px-2 sm:h-0 sm:items-start sm:bg-transparent sm:px-3">
          <span aria-hidden className="absolute top-2 left-1/2 h-1.5 w-10 -translate-x-1/2 rounded-full bg-control sm:hidden" />
          <button
            type="button"
            onClick={onExpand}
            aria-label="Open as a page"
            title="Open as a page"
            className="hidden size-9 items-center justify-center rounded-md text-muted hover:bg-raised hover:text-ink sm:mt-3 sm:flex sm:bg-ground"
          >
            <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M9.5 2.5h4v4M13.5 2.5 9 7M6.5 13.5h-4v-4M2.5 13.5 7 9" />
            </svg>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            title="Close (Esc)"
            className="flex size-10 items-center justify-center rounded-md text-2xl leading-none text-muted hover:bg-raised hover:text-ink sm:mt-3 sm:size-9 sm:bg-ground"
          >
            ×
          </button>
        </div>
        <div className="space-y-6 px-4 pt-1 pb-[calc(2rem+env(safe-area-inset-bottom))] sm:space-y-8 sm:px-8 sm:pt-14 sm:pb-10">{children}</div>
      </div>
    </div>
  );
}
