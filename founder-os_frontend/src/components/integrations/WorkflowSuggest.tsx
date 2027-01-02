"use client";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { suggest, type SuggestField, type Suggestion } from '@/integrations/workflow-suggest';

type Open = { items: Suggestion[]; from: number; to: number; active: number };
export type SuggestControls = {
  open: boolean;
  /** `text` is what stands between {{ and the caret; `offset` is where it starts in the full value. */
  update: (text: string | null, offset?: number) => void;
  close: () => void;
  /** Returns true when the key was used by the list. */
  onKeyDown: (event: KeyboardEvent) => boolean;
  list: ReactNode;
};

/** The list that appears while typing an expression. `pick` replaces from..to. */
export function useSuggest(fields: SuggestField[], pick: (item: Suggestion, from: number, to: number) => void): SuggestControls {
  const [state, set] = useState<Open | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const open = !!state;
  function update(text: string | null, offset = 0) {
    const found = text === null ? null : suggest(text, fields);
    set(found ? { items: found.items, from: offset + found.from, to: offset + text!.length, active: 0 } : null);
  }
  function choose(item: Suggestion) {
    if (!state) return;
    set(null);
    pick(item, state.from, state.to);
  }
  // The builder swallows Esc before React sees it, so listen at the window.
  useEffect(() => {
    if (!open) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault(); event.stopImmediatePropagation(); set(null);
    };
    window.addEventListener('keydown', onKey, true);
    box.current?.scrollIntoView({ block: 'nearest' });
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open]);
  useEffect(() => { box.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' }); }, [state?.active]);
  function onKeyDown(event: KeyboardEvent) {
    if (!state) return false;
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (step) set({ ...state, active: (state.active + step + state.items.length) % state.items.length });
    else if (event.key === 'Enter' || event.key === 'Tab') choose(state.items[state.active]);
    else return false;
    event.preventDefault();
    return true;
  }
  const list = state && <div ref={box} role="listbox" aria-label="Suggestions" data-testid="workflow-suggest"
    className="absolute left-0 top-full z-30 mt-1 max-h-56 w-full min-w-64 overflow-auto rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)] p-1 text-xs shadow-xl">
    {state.items.map((item, index) => <button type="button" role="option" key={`${item.kind}:${item.type}:${item.insert}`} aria-selected={index === state.active}
      className={`flex w-full items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-left ${index === state.active ? 'bg-indigo-500/15' : ''}`}
      onMouseDown={(event) => event.preventDefault()} onMouseMove={() => { if (index !== state.active) set({ ...state, active: index }); }} onClick={() => choose(item)}>
      <span className={item.kind === 'method' ? 'font-mono' : 'font-medium'}>{item.kind === 'method' ? `.${item.label}` : item.label}</span>
      <span className="max-w-[50%] truncate text-right text-[10px] opacity-60">{item.detail || item.type}</span>
    </button>)}
  </div>;
  return { open, update, close: () => set(null), onKeyDown, list };
}
