"use client";

import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { OVERLAY_Z } from "./ui/Overlay";

interface ModalProps {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
  wide?: boolean;
  /** Edge-to-edge, viewport-height workspace (the template builder). */
  full?: boolean;
  /** Top-right actions (save / refresh / print) beside the close button. */
  headerRight?: React.ReactNode;
  /** Extra classes for the scrolling body; `full` defaults to no padding. */
  bodyClassName?: string;
}

// One stack for every modal in the tree: ESC closes only the topmost, so a
// nested builder dialog never tears down the builder behind it.
const modalStack: symbol[] = [];
const scrollLock = { count: 0, previous: "" };

export default function Modal({ title, subtitle, onClose, children, wide = false, full = false, headerRight, bodyClassName }: ModalProps) {
  const [host, setHost] = useState<HTMLElement | null>(null);
  const id = useRef(Symbol("modal"));

  useEffect(() => { setHost(document.body); }, []);

  useEffect(() => {
    const key = id.current;
    modalStack.push(key);
    if (scrollLock.count === 0) {
      scrollLock.previous = document.body.style.overflow;
      document.body.style.overflow = "hidden";
    }
    scrollLock.count += 1;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && modalStack[modalStack.length - 1] === key) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      const at = modalStack.lastIndexOf(key);
      if (at >= 0) modalStack.splice(at, 1);
      scrollLock.count = Math.max(0, scrollLock.count - 1);
      if (scrollLock.count === 0) document.body.style.overflow = scrollLock.previous;
    };
  }, [onClose]);

  if (!host) return null;
  return createPortal(
    <div
      className={`fixed inset-0 ${OVERLAY_Z} flex justify-center ${full ? "items-stretch p-0" : "items-end sm:items-center p-0 sm:p-6"} bg-black/60 backdrop-blur-sm animate-fade-in`}
      onClick={(e) => { e.stopPropagation(); onClose(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        className={full
          ? "flex h-[100dvh] max-h-[100dvh] w-full max-w-none flex-col overflow-hidden border-0 bg-[var(--bg-card)] shadow-2xl"
          : `flex max-h-[92vh] w-full flex-col rounded-t-2xl border border-[var(--border-card)] bg-[var(--bg-card)] shadow-2xl sm:rounded-2xl ${wide ? "sm:max-w-4xl" : "sm:max-w-2xl"}`}
      >
        <div className={`flex flex-shrink-0 items-start gap-3 border-b border-[var(--border-card)] ${full ? "px-4 py-2.5 sm:px-5" : "px-5 pt-4 pb-3"}`}>
          <div className="min-w-0 flex-1">
            <h2 className="font-heading truncate text-base font-extrabold text-[var(--text-primary)]">{title}</h2>
            {subtitle && <p className="mt-0.5 truncate text-xs text-[var(--text-secondary)]">{subtitle}</p>}
          </div>
          {headerRight ? <div className="flex flex-shrink-0 items-center gap-2">{headerRight}</div> : null}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-8 w-8 flex-shrink-0 cursor-pointer items-center justify-center rounded-lg border-0 bg-[var(--bg-input)] font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            ×
          </button>
        </div>
        <div className={bodyClassName ?? `overflow-y-auto px-5 py-4 space-y-4 ${full ? "min-h-0 flex-1" : ""}`}>
          {children}
        </div>
      </div>
    </div>,
    host,
  );
}