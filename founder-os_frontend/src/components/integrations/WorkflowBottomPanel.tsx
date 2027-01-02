"use client";
import { useRef, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import type { BottomPanel } from '@/integrations/useBottomPanel';
import { PANEL, dragPanel, type PanelState } from '@/integrations/workflow-panel';

const KEY_STEP = 40;

/** A slim bar that opens upwards. Its parent is the column it shares with the canvas. */
export function WorkflowBottomPanel({ panel, title, status, actions, children }: {
  panel: BottomPanel; title: string; status?: ReactNode; actions?: ReactNode; children: ReactNode;
}) {
  const { state, show, save, toggle } = panel;
  const root = useRef<HTMLElement>(null);
  const drag = useRef<{ start: PanelState; latest: PanelState; grip: number } | null>(null);
  const room = () => root.current?.parentElement?.getBoundingClientRect();
  function down(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || !root.current) return;
    event.preventDefault(); // no text selection while dragging
    event.currentTarget.focus();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { start: state, latest: state, grip: event.clientY - root.current.getBoundingClientRect().top };
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    const box = room();
    if (!drag.current || !box) return;
    drag.current.latest = dragPanel(drag.current.start, box.bottom - event.clientY + drag.current.grip, box.height);
    show(drag.current.latest);
  }
  function end(cancelled: boolean) {
    const held = drag.current;
    drag.current = null;
    if (held) save(cancelled ? held.start : held.latest);
  }
  function onKeyDown(event: KeyboardEvent) {
    const step = event.key === 'ArrowUp' ? KEY_STEP : event.key === 'ArrowDown' ? -KEY_STEP : 0;
    const box = room();
    if (event.key === 'Enter' || event.key === ' ') toggle();
    else if (step && box) {
      if (!state.open) { if (step > 0) toggle(); }
      else {
        const height = root.current!.offsetHeight;
        // At its smallest, one more step down folds it away.
        save(dragPanel(state, step < 0 && height <= PANEL.min ? 0 : height + step, box.height));
      }
    } else return;
    event.preventDefault();
  }
  return <section ref={root} data-testid="workflow-bottom-panel" data-open={state.open}
    className="relative flex shrink-0 flex-col border-t border-[var(--border-card)] bg-[var(--bg-card)] text-xs"
    style={state.open ? { height: `${state.ratio * 100}%`, minHeight: `min(${PANEL.min}px, 60%)`, maxHeight: `max(40%, calc(100% - ${PANEL.canvas}px))` } : undefined}>
    <div role="separator" aria-label="Resize test panel" aria-orientation="horizontal" aria-valuemin={0} aria-valuemax={100}
      aria-valuenow={state.open ? Math.round(state.ratio * 100) : 0} tabIndex={0} title="Drag to resize · double-click to open or close"
      className="group absolute inset-x-0 -top-1.5 z-10 flex h-3 cursor-row-resize touch-none items-center outline-none"
      onPointerDown={down} onPointerMove={move} onPointerUp={() => end(false)} onPointerCancel={() => end(true)}
      onDoubleClick={toggle} onKeyDown={onKeyDown}>
      <span className="h-0.5 w-full bg-transparent transition-colors group-hover:bg-indigo-500 group-focus-visible:bg-indigo-500 group-active:bg-indigo-500" />
      <span className="absolute left-1/2 h-1 w-10 -translate-x-1/2 rounded-full bg-slate-400/60 transition-colors group-hover:bg-indigo-500" />
    </div>
    <header className="flex min-h-9 items-center gap-2 border-b border-[var(--border-card)] px-3 py-1">
      <button type="button" aria-expanded={state.open} title={`${state.open ? 'Close' : 'Open'} panel (L)`} onClick={toggle}
        className="flex min-w-0 flex-1 items-center gap-2 self-stretch text-left">
        {state.open ? <ChevronDown size={14} className="shrink-0" /> : <ChevronUp size={14} className="shrink-0" />}
        <strong className="shrink-0">{title}</strong>
        <span className="min-w-0 truncate text-[11px] opacity-70">{status}</span>
      </button>
      {actions}
    </header>
    {state.open && children}
  </section>;
}
