"use client";

import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { OverlayPortal, OVERLAY_PANEL_Z, OVERLAY_TOP_Z } from "@/components/ui/Overlay";
import { CHAT_VARS } from "./theme";

export interface ContextMenuItem {
  label: string;
  danger?: boolean;
  disabled?: boolean;
  divider?: boolean;
  icon?: React.ReactNode;
  /** Keyboard shortcut shown on the right. */
  hint?: string;
  onSelect: () => void;
}

const MARGIN = 8;

interface ContextMenuProps {
  x: number;
  y: number;
  items: ContextMenuItem[];
  header?: React.ReactNode;
  onClose: () => void;
}

// The portal mounts a moment late; measuring must wait for the panel itself.
export default function ContextMenu(props: ContextMenuProps) {
  return <OverlayPortal><MenuPanel {...props} /></OverlayPortal>;
}

function MenuPanel({ x, y, items, header, onClose }: ContextMenuProps) {
  const [active, setActive] = useState(-1);
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<React.CSSProperties>({
    position: "fixed",
    left: x,
    top: y,
    visibility: "hidden",
  });

  useLayoutEffect(() => {
    const el = ref.current;
    const w = el?.offsetWidth ?? 220;
    const h = el?.offsetHeight ?? 0;
    let left = x;
    let top = y;
    if (left + w > window.innerWidth - MARGIN) left = x - w;
    if (top + h > window.innerHeight - MARGIN) top = y - h >= MARGIN ? y - h : window.innerHeight - MARGIN - h;
    left = Math.max(MARGIN, left);
    top = Math.max(MARGIN, top);
    setPos({ position: "fixed", left, top, visibility: "visible" });
  }, [x, y]);

  useEffect(() => {
    // Capture at the window: a dialog underneath must not act on these keys too.
    const onKey = (e: KeyboardEvent) => {
      const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
      if (e.key === "Escape") onClose();
      else if (step) {
        let next = active < 0 && step < 0 ? items.length : active;
        for (let i = 0; i < items.length; i++) {
          next = (next + step + items.length) % items.length;
          if (!items[next].disabled) break;
        }
        setActive(next);
      } else if (e.key === "Enter" && active >= 0 && !items[active].disabled) { onClose(); items[active].onSelect(); }
      else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    const onScroll = (e: Event) => {
      if (ref.current && e.target instanceof Node && ref.current.contains(e.target)) return;
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onScroll);
    };
  }, [onClose, active, items]);

  return (
    <>
      <div
        className={`fixed inset-0 ${OVERLAY_TOP_Z}`}
        onClick={onClose}
        onContextMenu={(e) => { e.preventDefault(); onClose(); }}
      />
      <div
        ref={ref}
        role="menu"
        className={`${OVERLAY_PANEL_Z} overflow-y-auto rounded-lg border border-[var(--border-card)] bg-[var(--chat-float)] py-[6px] shadow-[0_8px_16px_rgba(0,0,0,0.24)]`}
        style={{ ...CHAT_VARS, ...pos, minWidth: 200, maxWidth: 260, maxHeight: `min(${header ? 90 : 60}vh, calc(100vh - ${MARGIN * 2}px))` }}
      >
        {header && <div className="mx-2 mb-[5px] border-b border-[var(--chat-border)] px-1.5 pb-2 text-[var(--chat-text)]">{header}</div>}
        {items.map((item, i) => (
          <React.Fragment key={`${item.label}-${i}`}>
            {item.divider && <div className="mx-2 my-[5px] h-px bg-[var(--surface-soft)]" />}
            <button
              role="menuitem"
              onMouseMove={() => { if (active >= 0) setActive(-1); }}
              disabled={item.disabled}
              onClick={() => { onClose(); item.onSelect(); }}
              onContextMenu={(e) => { e.preventDefault(); onClose(); item.onSelect(); }}
              className={`mx-[6px] flex w-[calc(100%-12px)] items-center gap-2 rounded-[4px] px-2.5 py-[6px] text-left text-[13px] font-medium leading-[18px] transition disabled:cursor-default disabled:opacity-40 ${
                item.danger ? "text-[#f23f43] enabled:hover:bg-[#f23f43] enabled:hover:text-white" : "text-[var(--chat-muted)] enabled:hover:bg-[var(--chat-accent)] enabled:hover:text-white"
              } ${i === active ? (item.danger ? "bg-[#f23f43] text-white!" : "bg-[var(--chat-accent)] text-white!") : ""}`}
            >
              {item.icon}
              <span className="min-w-0 flex-1 truncate">{item.label}</span>
              {item.hint && <kbd className="shrink-0 font-sans text-[11px] opacity-60">{item.hint}</kbd>}
            </button>
          </React.Fragment>
        ))}
      </div>
    </>
  );
}
