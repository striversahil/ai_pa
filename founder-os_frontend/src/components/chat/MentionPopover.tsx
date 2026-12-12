"use client";

import React, { useEffect, useRef } from "react";
import { Avatar } from "./MessageItem";
import { userColor } from "./types";
import type { ChatUser } from "./types";

const PANEL_W = 280;
const ITEM_H = 44;
const MARGIN = 12;

/** Fixed above the composer caret row; flips below when headroom is short. */
function placeFor(rect: DOMRect, count: number): React.CSSProperties {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const h = Math.min(8, Math.max(1, count)) * ITEM_H + 8;
  const w = Math.min(PANEL_W, vw - MARGIN * 2);
  let left = Math.min(Math.max(MARGIN, rect.left), vw - w - MARGIN);
  left = Math.max(MARGIN, left);
  let top = rect.top - h - 8;
  if (top < MARGIN) top = rect.bottom + 8;
  if (top + h > vh - MARGIN) top = Math.max(MARGIN, vh - h - MARGIN);
  return { position: "fixed", left, top, width: w, maxHeight: h };
}

export default function MentionPopover({
  rect,
  candidates,
  highlighted,
  onPick,
  onHover,
  onClose,
}: {
  rect: DOMRect;
  candidates: ChatUser[];
  highlighted: number;
  onPick: (user: ChatUser) => void;
  onHover: (index: number) => void;
  onClose: () => void;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const cbRef = useRef({ onClose });
  cbRef.current = { onClose };
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    itemRefs.current[highlighted]?.scrollIntoView({ block: "nearest" });
  }, [highlighted]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") cbRef.current.onClose(); };
    const onDown = (e: PointerEvent) => {
      if (panelRef.current && e.target instanceof Node && !panelRef.current.contains(e.target)) cbRef.current.onClose();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
    };
  }, []);

  return (
    <div
      ref={panelRef}
      style={placeFor(rect, candidates.length)}
      className="z-[110] overflow-y-auto rounded-xl border border-[var(--chat-border)] bg-[var(--chat-float)] p-1 shadow-2xl"
    >
      {candidates.length === 0 ? (
        <p className="px-3 py-2 text-xs text-[var(--chat-muted)]">No members match</p>
      ) : (
        candidates.map((u, i) => (
          <button
            key={u.id}
            ref={(el) => { itemRefs.current[i] = el; }}
            onMouseDown={(e) => { e.preventDefault(); onPick(u); }}
            onMouseEnter={() => onHover(i)}
            className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm transition ${
              i === highlighted ? "bg-[var(--chat-active)]" : ""
            }`}
          >
            <Avatar src={u.picture ?? null} name={u.name} size="h-7 w-7" color={userColor(u.id)} />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium text-[var(--chat-text)]">{u.name}</span>
              {u.email && <span className="block truncate text-[10px] text-[var(--chat-muted)]">{u.email}</span>}
            </span>
          </button>
        ))
      )}
    </div>
  );
}
