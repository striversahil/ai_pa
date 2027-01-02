"use client";
import { useEffect, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import type { PickerField } from './WorkflowVisualContext';

export function WorkflowVariablePicker({ fields, onPick, onClose }: {
  fields: PickerField[]; onPick: (path: string) => void; onClose: () => void;
}) {
  const [query, search] = useState('');
  const [active, setActive] = useState(0);
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => { requestAnimationFrame(() => searchRef.current?.focus()); }, []);
  const filtered = fields.filter((field) => `${field.label} ${field.path} ${field.value || ''}`.toLowerCase().includes(query.trim().toLowerCase()));
  const visible = filtered.slice(0, 80);
  return <div className="space-y-1 rounded-lg border border-[var(--border-card)] bg-[var(--bg-card)] p-2 shadow-sm">
    <div className="flex items-center gap-1 rounded border border-[var(--border-card)] px-2">
      <Search size={12} />
      <input ref={searchRef} aria-label="Search variables" className="w-full bg-transparent py-1 text-xs outline-none" placeholder="Search earlier fields and values" value={query}
        onChange={(event) => { search(event.target.value); setActive(0); }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') onClose();
          if (event.key === 'ArrowDown') { event.preventDefault(); setActive((index) => Math.min(visible.length - 1, index + 1)); }
          if (event.key === 'ArrowUp') { event.preventDefault(); setActive((index) => Math.max(0, index - 1)); }
          if (event.key === 'Enter' && visible[active]) { event.preventDefault(); onPick(visible[active].path); }
        }} />
    </div>
    <div className="max-h-52 overflow-auto" role="listbox" aria-label="Variables">
      {visible.map((field, index) => <button type="button" role="option" aria-selected={index === active} key={field.path}
        className={`flex w-full items-start justify-between gap-2 rounded px-1.5 py-1 text-left ${index === active ? 'bg-indigo-500/10' : ''}`}
        onMouseEnter={() => setActive(index)} onClick={() => onPick(field.path)}>
        <span className="min-w-0 break-all">{field.label}{field.value
          ? <span className="block opacity-55">{field.value}</span>
          : <span className="block text-[10px] opacity-45">Available after earlier step runs</span>}</span>
      </button>)}
      {!visible.length && <p className="p-2 opacity-60">No matching fields</p>}
      {filtered.length > visible.length && <p className="p-1 text-[10px] opacity-55">Showing 80 of {filtered.length}. Refine your search.</p>}
    </div>
  </div>;
}
