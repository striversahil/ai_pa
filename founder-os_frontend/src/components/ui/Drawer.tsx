"use client";

// Drawer.tsx — the shared right-side sheet for record detail/edit surfaces.
//
// House rule (dup-audit `fe.adhoc_modal_overlay`): never hand-roll
// `fixed inset-0` overlays. Product Line's product + rate editors use this.
// ESC closes, the backdrop closes, body scroll locks while open.
import React, { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { OverlayPortal, OVERLAY_Z } from "./Overlay";

interface DrawerProps {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  onClose: () => void;
  /** Tailwind max-width class for the panel, e.g. `max-w-3xl`. */
  width?: string;
  headerRight?: React.ReactNode;
  /** Changing this key scrolls the drawer body back to the top (e.g. tab switch / save). */
  scrollTopKey?: string | number;
  children: React.ReactNode;
}

export function Drawer({ title, subtitle, onClose, width = "max-w-2xl", headerRight, scrollTopKey, children }: DrawerProps) {
  const scrollRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (scrollTopKey === undefined) return;
    const el = scrollRef.current;
    if (el) el.scrollTop = 0;
  }, [scrollTopKey]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // The drawer lives inside the page/modal tree; keep Escape from also
      // closing the parent Modal (which listens on window).
      e.stopPropagation();
      onClose();
    };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  return (
    <OverlayPortal>
    <div
      className={`fixed inset-0 ${OVERLAY_Z} flex justify-end bg-black/50 backdrop-blur-[2px]`}
      role="dialog"
      aria-modal="true"
      onClick={(e) => { e.stopPropagation(); onClose(); }}
    >
      <aside
        ref={scrollRef}
        className={`w-full ${width} h-full overflow-y-auto overscroll-contain bg-[var(--bg-card)] border-l border-[var(--border-card)] shadow-2xl`}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="sticky top-0 z-10 flex flex-wrap items-center gap-2 border-b border-[var(--border-card)] bg-[var(--bg-card)] px-4 py-3 pt-[max(0.75rem,env(safe-area-inset-top))] md:flex-nowrap md:px-5 md:py-3.5">
          <div className="min-w-0 flex-1">
            <h3 className="truncate font-extrabold tracking-tight text-[var(--text-primary)]">{title}</h3>
            {subtitle ? <p className="truncate text-[11px] text-[var(--text-tertiary)]">{subtitle}</p> : null}
          </div>
          {headerRight ? <div className="order-3 flex w-full flex-wrap items-center gap-1.5 md:order-none md:ml-auto md:w-auto md:justify-end">{headerRight}</div> : null}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-[var(--text-tertiary)] hover:bg-[var(--bg-input)] md:h-8 md:w-8 ${headerRight ? "" : "ml-auto"}`}
          >
            <X size={16} />
          </button>
        </header>
        <div className="px-4 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] md:px-5">{children}</div>
      </aside>
    </div>
    </OverlayPortal>
  );
}

export default Drawer;
