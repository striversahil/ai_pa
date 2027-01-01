"use client";

// LmsModuleEditor.tsx — edit one live module as JSON; save publishes a new version.
import React, { useMemo, useState } from 'react';
import { RefreshCw, Save } from 'lucide-react';
import { Modal } from '@/components/ui';
import { updateLmsModule } from '@/lms/api';
import type { LmsModuleSource, LmsOutline } from '@/lms/types';
import { LmsGhostButton, LmsPill, LmsPrimaryButton } from './LmsBits';

function collectErrors(e: any): string[] {
  const list = e?.errors;
  if (Array.isArray(list) && list.length) return list.map((x: any) => `${x.path}: ${x.message}`);
  return [String(e?.message ?? 'Request failed')];
}

export default function LmsModuleEditor({ source, outline, onClose, onSaved }: {
  source: LmsModuleSource;
  outline: LmsOutline | null;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const sections = outline?.sections ?? [];
  const [sectionId, setSectionId] = useState(source.sectionId);
  const [text, setText] = useState(() => JSON.stringify(source.module, null, 2));
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);

  const parsed = useMemo(() => {
    try { return { value: JSON.parse(text) as unknown, error: '' }; }
    catch (e: any) { return { value: null as unknown, error: String(e?.message ?? 'Invalid JSON') }; }
  }, [text]);

  function format() {
    if (parsed.error) return;
    setText(JSON.stringify(parsed.value, null, 2));
  }

  async function save() {
    if (parsed.error) { setErrors([`JSON syntax: ${parsed.error}`]); return; }
    setBusy(true); setErrors([]);
    try {
      await updateLmsModule(source.module.id as string, parsed.value, sectionId);
      onSaved(`Saved “${String((parsed.value as any)?.title ?? source.module.id)}”. A restorable version was created.`);
    } catch (e: any) {
      setErrors(collectErrors(e));
    } finally { setBusy(false); }
  }

  return (
    <Modal
      wide title={`Edit module · ${String(source.module.title ?? source.module.id)}`}
      subtitle="Root only · edit module JSON, chapters, cards and questions · saving publishes a restorable version"
      onClose={onClose}
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <label className="block w-full sm:w-64">
            <span className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]">Section</span>
            <select
              value={sectionId} onChange={(e) => setSectionId(e.target.value)}
              className="h-9 w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-2.5 text-xs font-semibold text-[var(--text-primary)] outline-none"
            >
              {sections.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
            </select>
          </label>
          <div className="flex flex-wrap items-center gap-1.5">
            <LmsGhostButton onClick={format} disabled={!!parsed.error}>Format JSON</LmsGhostButton>
            <LmsPrimaryButton onClick={() => { void save(); }} disabled={busy || !!parsed.error}>
              {busy ? <RefreshCw size={11} className="animate-spin" /> : <Save size={11} />}
              {busy ? 'Saving…' : 'Validate & save'}
            </LmsPrimaryButton>
          </div>
        </div>

        {parsed.error ? <LmsPill tone="warn">JSON syntax: {parsed.error}</LmsPill> : <LmsPill tone="good">JSON syntax OK</LmsPill>}

        {errors.length ? (
          <div className="rounded-lg border border-rose-500/30 bg-rose-500/5 p-2.5">
            <p className="text-[11px] font-bold text-rose-600 dark:text-rose-300">Fix these ({errors.length})</p>
            <ul className="mt-1 max-h-32 space-y-0.5 overflow-y-auto text-[10.5px]">
              {errors.map((e, i) => <li key={i}><span className="font-mono">{e}</span></li>)}
            </ul>
          </div>
        ) : null}

        <textarea
          value={text} onChange={(e) => setText(e.target.value)} spellCheck={false}
          className="lms-scroll h-[46vh] w-full resize-y rounded-xl border border-[var(--border-card)] bg-[var(--bg-input)] p-3 font-mono text-[11px] leading-relaxed text-[var(--text-primary)] outline-none focus:border-[var(--color-brand-indigo)]"
        />
        <p className="text-[10px] leading-relaxed text-[var(--text-tertiary)]">
          Keep module, chapter, card and question IDs stable to preserve learner progress. Question content changes only reset answers to the changed question. Duplicate IDs with other modules are rejected.
        </p>
      </div>
    </Modal>
  );
}
