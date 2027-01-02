"use client";
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Search, X } from 'lucide-react';
import { searchShelf, type Entry, type Shelf } from '@/integrations/workflow-catalog';
import { glyph } from './WorkflowGlyph';

/** Right-hand panel: pick what happens next. Shelves slide open; search looks through all of them. */
export function WorkflowNodePanel({ shelf, trail, hint, pick, close }: {
  shelf: Shelf; trail?: Shelf[]; hint?: string; pick: (entry: Entry) => void; close: () => void;
}) {
  const [path, go] = useState<Shelf[]>(trail || []), [query, search] = useState(''), [active, highlight] = useState(0);
  const input = useRef<HTMLInputElement>(null), list = useRef<HTMLDivElement>(null);
  const here = path.at(-1) || shelf, found = query.trim() ? searchShelf(here, query) : undefined;
  const sections = found ? [{ title: found.length ? 'Results' : '', entries: found }] : here.sections;
  const rows = sections.flatMap(s => s.entries);
  const move = (next: Shelf[]) => { go(next); search(''); highlight(0); input.current?.focus(); };
  const open = (entry: Entry) => entry.shelf ? move([...path, entry.shelf]) : pick(entry);
  const back = () => query ? search('') : path.length ? move(path.slice(0, -1)) : close();
  useEffect(() => { input.current?.focus(); }, []);
  useEffect(() => { list.current?.querySelector('[data-active=true]')?.scrollIntoView({ block: 'nearest' }); }, [active]);
  useEffect(() => {
    // The builder swallows Esc before React sees it, so listen at the window.
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector('[role=menu]')) return;
      e.preventDefault(); e.stopImmediatePropagation(); close();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [close]);
  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') highlight(Math.max(0, Math.min(rows.length - 1, active + (e.key === 'ArrowDown' ? 1 : -1))));
    else if (e.key === 'Enter' && rows[active]) open(rows[active]);
    else if (e.key === 'ArrowRight' && !query && rows[active]?.shelf) open(rows[active]);
    else if (e.key === 'ArrowLeft' && !query && path.length) back();
    else return;
    e.preventDefault();
  }
  return <aside aria-label={here.title} data-testid="workflow-node-panel" onKeyDown={onKeyDown}
    className="absolute inset-y-0 right-0 z-20 flex w-[400px] max-w-[92vw] flex-col border-l border-[var(--border-card)] bg-[var(--bg-card)] shadow-xl">
    <header className="bg-[var(--bg-input)] px-4 py-3">
      <div className="flex items-center gap-3">
        {!!path.length && <button type="button" aria-label="Back" title="Back" className="shrink-0 rounded p-1 hover:bg-indigo-500/10" onClick={back}><ArrowLeft size={18} /></button>}
        <h2 className="min-w-0 flex-1 text-base font-bold">{here.title}</h2>
        <button type="button" aria-label="Close panel" title="Close (Esc)" className="shrink-0 rounded p-1 hover:bg-indigo-500/10" onClick={close}><X size={16} /></button>
      </div>
      {(hint || (path.length > 0 && here.text)) && <p className="mt-1 opacity-70">{hint && !path.length ? hint : here.text}</p>}
    </header>
    <div className="relative px-4 py-3">
      <Search size={14} className="pointer-events-none absolute left-7 top-1/2 -translate-y-1/2 opacity-60" />
      <input ref={input} type="text" aria-label="Search steps" placeholder="Search steps…" value={query} onChange={e => { search(e.target.value); highlight(0); }}
        className="w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] py-2.5 pl-9 pr-9 text-sm outline-none focus:ring-2 focus:ring-indigo-500" />
      {query && <button type="button" aria-label="Clear search" className="absolute right-7 top-1/2 -translate-y-1/2 opacity-60" onClick={() => { search(''); input.current?.focus(); }}><X size={14} /></button>}
    </div>
    <div ref={list} className="min-h-0 flex-1 overflow-auto pb-4">
      {sections.map((section, s) => {
        const first = sections.slice(0, s).reduce((n, x) => n + x.entries.length, 0);
        return <div key={`${here.key}-${section.title}-${s}`} className={s && !section.title ? 'mx-4 mt-3 border-t border-[var(--border-card)] pt-3' : ''}>
          {section.title && <h3 className="border-b border-[var(--border-card)] px-4 pb-1.5 pt-3 font-semibold">{section.title}</h3>}
          {section.entries.map((entry, i) => {
            const on = first + i === active;
            return <button type="button" key={entry.key} data-active={on} draggable={!!entry.kind} onDragStart={e => e.dataTransfer.setData('application/workflow', entry.key)}
              onMouseMove={() => { if (!on) highlight(first + i); }} onClick={() => open(entry)}
              className={`relative flex w-full items-center gap-4 px-4 py-3 text-left ${on ? 'bg-indigo-500/10' : ''}`}>
              {on && <span className="absolute inset-y-0 left-0 w-0.5 bg-indigo-500" />}
              <span className="flex w-7 shrink-0 justify-center">{glyph(entry.icon, 22)}</span>
              <span className="min-w-0 flex-1"><strong className="block text-[13px]">{entry.title}</strong><span className="block leading-snug opacity-70">{entry.text}</span></span>
              {entry.shelf && <ArrowRight size={16} className="shrink-0 opacity-60" />}
            </button>;
          })}
        </div>;
      })}
      {found && !found.length && <p className="p-6 text-center opacity-60">Nothing matches “{query}”. Try a shorter word.</p>}
    </div>
  </aside>;
}
