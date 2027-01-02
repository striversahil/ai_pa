"use client";
import { useCallback, useEffect, useRef, useSyncExternalStore, type PointerEvent as ReactPointerEvent } from 'react';
import { Braces } from 'lucide-react';
import { OverlayPortal, OVERLAY_TOP_Z } from '@/components/ui/Overlay';
import { createFieldDrag, edgeScroll, type DragField, type DropTarget } from '@/integrations/workflow-drag';

const targets = new Map<Element, DropTarget>();
const drag = createFieldDrag((x, y) => {
  const element = document.elementFromPoint(x, y)?.closest('[data-field-drop]');
  return element ? targets.get(element) : undefined;
});
export const fieldDrag = { snapshot: drag.snapshot, subscribe: drag.subscribe };
export const useFieldDrag = () => useSyncExternalStore(drag.subscribe, drag.snapshot, drag.snapshot);

const point = { x: 0, y: 0 };
let moveChip: (() => void) | undefined;
let stopPress: (() => void) | undefined;

function scrollNearEdge() {
  let pane = document.elementFromPoint(point.x, point.y);
  while (pane && !(pane.scrollHeight > pane.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(pane).overflowY))) pane = pane.parentElement;
  if (!pane) return;
  const box = pane.getBoundingClientRect();
  pane.scrollTop += edgeScroll(point.y, box.top, box.bottom);
}

function startPress(event: ReactPointerEvent, field: DragField) {
  if (event.button !== 0 || !event.isPrimary || event.ctrlKey) return;
  stopPress?.();
  const pointer = event.pointerId, listening = new AbortController();
  let frame = 0;
  point.x = event.clientX; point.y = event.clientY;
  drag.press(field, point.x, point.y);
  const stop = () => { cancelAnimationFrame(frame); listening.abort(); stopPress = undefined; };
  const cancel = () => { stop(); drag.cancel(); };
  stopPress = cancel;
  // One update per painted frame keeps the chip level with the pointer, and
  // keeps panes scrolling while the pointer rests at an edge.
  const tick = () => {
    if (drag.move(point.x, point.y)) { moveChip?.(); scrollNearEdge(); }
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
  const on = <K extends keyof WindowEventMap>(name: K, run: (event: WindowEventMap[K]) => void) =>
    window.addEventListener(name, run, { capture: true, signal: listening.signal });
  on('pointermove', (next) => {
    if (next.pointerId !== pointer) return;
    if (!next.buttons) { cancel(); return; }
    point.x = next.clientX; point.y = next.clientY;
  });
  on('pointerup', (next) => { if (next.pointerId === pointer) { stop(); drag.release(next.clientX, next.clientY); } });
  on('pointercancel', (next) => { if (next.pointerId === pointer) cancel(); });
  on('blur', (next) => { if (next.target === window) cancel(); });
  on('selectstart' as keyof WindowEventMap, (next) => next.preventDefault());
  on('keydown', (next) => {
    if (next.key !== 'Escape' || !drag.snapshot().field) return;
    // Esc ends the drag only; it must not also close the editor behind it.
    next.preventDefault(); next.stopImmediatePropagation(); cancel();
  });
}

/** Props for anything that can be picked up. */
export const dragSource = (field: DragField) => ({
  'data-field-path': field.path,
  onPointerDown: (event: ReactPointerEvent) => startPress(event, field),
  onMouseDown: (event: { preventDefault: () => void }) => event.preventDefault(),
});

/** Props for a setting that accepts a field; pass null while it cannot be edited. */
export function useFieldDrop(target: DropTarget | null) {
  const latest = useRef(target);
  useEffect(() => { latest.current = target; });
  const ref = useCallback((element: HTMLElement | null) => {
    if (!element) return;
    targets.set(element, {
      over: (x, y) => latest.current?.over(x, y), leave: () => latest.current?.leave(), drop: (field, x, y) => latest.current?.drop(field, x, y),
    });
    return () => { targets.delete(element); };
  }, []);
  return { ref, 'data-field-drop': target ? '' : undefined };
}

/** The lifted chip. Mount once per editor. */
export function FieldDragChip() {
  const { field, over } = useFieldDrag();
  const chip = useRef<HTMLDivElement>(null);
  const place = useCallback(() => {
    if (chip.current) chip.current.style.transform = `translate3d(${point.x + 10}px, ${point.y + 12}px, 0)`;
  }, []);
  useEffect(() => { moveChip = place; return () => { moveChip = undefined; stopPress?.(); }; }, [place]);
  if (!field) return null;
  return <OverlayPortal>
    <style>{'*{cursor:grabbing!important}'}</style>
    <div ref={(element) => { chip.current = element; place(); }} aria-hidden="true" data-testid="workflow-drag-chip"
      className={`pointer-events-none fixed left-0 top-0 ${OVERLAY_TOP_Z} flex max-w-72 items-center gap-1.5 rounded-lg bg-[var(--bg-card)] px-2.5 py-1.5 text-[11px] font-medium shadow-xl ring-2 will-change-transform ${over ? 'text-teal-700 ring-teal-500 dark:text-teal-300' : 'text-[var(--text-primary)] ring-slate-400/60'}`}>
      <Braces size={12} className="shrink-0" />
      <span className="truncate">{field.label}</span>
      {field.value && <span className="max-w-28 truncate font-normal opacity-60">{field.value}</span>}
    </div>
  </OverlayPortal>;
}
