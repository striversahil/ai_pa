"use client";

// quote-template/ColumnDragBar.tsx — drag-to-resize the items table from the
// live preview. The preview is an iframe, so the table's own header can't take
// the pointer events: a transparent track is laid over the rendered header row
// and each column boundary is a grip. Dragging a boundary moves width between
// its two neighbours (the last one resizes itself), so the table always adds
// up to the same 100% and no column can be squeezed under MIN_PCT.
import React, { useEffect, useRef, useState } from "react";

export const PREVIEW_TABLE_HEADER_PX = 30;
const GRIP_PX = 11;
const MIN_PCT = 4;

interface Props {
  /** Visible columns, in print order, with their saved widths. */
  widths: number[];
  /** 100% of the table in rendered iframe pixels. */
  tableWidthPx: number;
  scale: number;
  onChange: (next: number[]) => void;
}

const round1 = (v: number) => Math.round(v * 10) / 10;

/** Move `delta` between column i and its neighbour, honouring MIN_PCT. */
export function resizeColumns(widths: number[], i: number, delta: number): number[] {
  const next = [...widths];
  const last = next.length - 1;
  if (i === last) {
    next[last] = Math.max(MIN_PCT, next[last] + delta);
    return next.map(round1);
  }
  const room = Math.min(delta, next[i + 1] - MIN_PCT);
  const moved = Math.max(room, MIN_PCT - next[i]);
  next[i] = round1(next[i] + moved);
  next[i + 1] = round1(next[i + 1] - moved);
  return next;
}

export default function ColumnDragBar({ widths, tableWidthPx, scale, onChange }: Props) {
  const [drag, setDrag] = useState<{ index: number; startX: number; start: number[] } | null>(null);
  const dragRef = useRef(drag);
  dragRef.current = drag;
  useEffect(() => {
    if (!drag) return;
    const move = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      const deltaPct = ((e.clientX - d.startX) / scale / tableWidthPx) * 100;
      onChange(resizeColumns(d.start, d.index, deltaPct));
    };
    const end = () => setDrag(null);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    };
  }, [drag, onChange, scale, tableWidthPx]);
  const sum = widths.reduce((s, w) => s + w, 0) || 1;
  let acc = 0;
  const edges = widths.map((w) => { acc += (w / sum) * 100; return acc; });
  return (
    <div
      className="absolute z-20"
      style={{ left: 0, width: tableWidthPx * scale, height: PREVIEW_TABLE_HEADER_PX * scale, top: 0 }}
      title="Drag a divider to resize the columns"
    >
      <div className="absolute inset-0 rounded-[3px] ring-1 ring-transparent transition-colors hover:ring-[var(--color-brand-indigo)]/40 pointer-events-none" />
      {edges.slice(0, -1).map((pct, i) => (
        <button
          key={i}
          type="button"
          aria-label={`Resize column ${i + 1}`}
          onPointerDown={(e) => {
            e.preventDefault();
            (e.target as HTMLElement).setPointerCapture(e.pointerId);
            setDrag({ index: i, startX: e.clientX, start: widths });
          }}
          className={`absolute top-0 h-full cursor-col-resize touch-none rounded-sm ${drag?.index === i ? "bg-[var(--color-brand-indigo)]/30" : "hover:bg-[var(--color-brand-indigo)]/20"}`}
          style={{ left: `calc(${pct}% - ${GRIP_PX / 2}px)`, width: GRIP_PX }}
        />
      ))}
    </div>
  );
}
