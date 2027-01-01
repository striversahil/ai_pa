"use client";

// LmsModuleManager.tsx — root-only bulk add/delete modules on the live curriculum.
import React, { useEffect, useMemo, useState } from 'react';
import { Download, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { ConfirmDialog, Modal } from '@/components/ui';
import { bulkAddLmsModules, bulkDeleteLmsModules, fetchLmsModuleSource } from '@/lms/api';
import { LMS_MODULE_TEMPLATE } from '@/lms/sample';
import type { LmsModuleSource, LmsOutline } from '@/lms/types';
import { LmsGhostButton, LmsPill, LmsPrimaryButton } from './LmsBits';
import LmsModuleEditor from './LmsModuleEditor';

function collectErrors(e: any): string[] {
  const list = e?.errors;
  if (Array.isArray(list) && list.length) return list.map((x: any) => `${x.path}: ${x.message}`);
  return [String(e?.message ?? 'Request failed')];
}

export default function LmsModuleManager({ open, outline, onClose, onPublished }: {
  open: boolean; outline: LmsOutline | null; onClose: () => void; onPublished: () => void;
}) {
  const sections = outline?.sections ?? [];
  const totalModules = sections.reduce((n, s) => n + s.modules.length, 0);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [sectionId, setSectionId] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [message, setMessage] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editing, setEditing] = useState<LmsModuleSource | null>(null);
  const [loadingEdit, setLoadingEdit] = useState('');

  useEffect(() => {
    if (!open) return;
    setSelected((prev) => new Set([...prev].filter((id) => sections.some((s) => s.modules.some((m) => m.id === id)))));
    if (!sectionId || !sections.some((s) => s.id === sectionId)) setSectionId(sections[0]?.id ?? '');
  }, [open, sections, sectionId]);

  const parsed = useMemo(() => {
    if (!text.trim()) return { value: null as any, error: '', count: 0 };
    try {
      const value = JSON.parse(text);
      const count = Array.isArray(value) ? value.length
        : Array.isArray(value?.modules) ? value.modules.length
          : value && typeof value === 'object' ? 1 : 0;
      return { value, error: '', count };
    } catch (e: any) { return { value: null as any, error: String(e?.message ?? 'Invalid JSON'), count: 0 }; }
  }, [text]);

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }
  function toggleSection(sec: (typeof sections)[number]) {
    const ids = sec.modules.map((m) => m.id);
    const all = ids.length > 0 && ids.every((id) => selected.has(id));
    setSelected((prev) => {
      const next = new Set(prev);
      for (const id of ids) { if (all) next.delete(id); else next.add(id); }
      return next;
    });
  }
  async function deleteSelected() {
    if (!selected.size) return;
    setBusy('delete'); setErrors([]); setMessage('');
    try {
      const res = await bulkDeleteLmsModules([...selected]);
      setSelected(new Set());
      setConfirmDelete(false);
      setMessage(`Deleted ${res.deletedModuleIds.length} module${res.deletedModuleIds.length === 1 ? '' : 's'}. Previous version is restorable from Import JSON.`);
      onPublished();
    } catch (e: any) { setErrors(collectErrors(e)); setConfirmDelete(false); }
    finally { setBusy(''); }
  }
  async function addModules() {
    if (!sectionId) { setErrors(['Choose a target section.']); return; }
    if (parsed.error) { setErrors([`JSON syntax: ${parsed.error}`]); return; }
    if (!parsed.value || !parsed.count) { setErrors(['Paste one module, an array of modules, or { "modules": [...] }.']); return; }
    setBusy('add'); setErrors([]); setMessage('');
    try {
      const res = await bulkAddLmsModules(sectionId, parsed.value);
      setText('');
      setMessage(`Added ${res.addedCounts.modules} module${res.addedCounts.modules === 1 ? '' : 's'} · ${res.addedCounts.cards} card${res.addedCounts.cards === 1 ? '' : 's'} · ${res.addedCounts.questions} question${res.addedCounts.questions === 1 ? '' : 's'}.`);
      onPublished();
    } catch (e: any) { setErrors(collectErrors(e)); }
    finally { setBusy(''); }
  }
  function downloadTemplate() {
    const blob = new Blob([JSON.stringify(LMS_MODULE_TEMPLATE, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'lms-module-template.json';
    document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
  }
  async function openEditor(moduleId: string) {
    setLoadingEdit(moduleId); setErrors([]); setMessage('');
    try { setEditing(await fetchLmsModuleSource(moduleId)); }
    catch (e: any) { setErrors(collectErrors(e)); }
    finally { setLoadingEdit(''); }
  }
  function close() { setErrors([]); setMessage(''); setConfirmDelete(false); setEditing(null); onClose(); }

  if (!open) return null;
  if (editing) {
    return (
      <LmsModuleEditor
        source={editing}
        outline={outline}
        onClose={() => setEditing(null)}
        onSaved={(msg) => { setEditing(null); setMessage(msg); onPublished(); }}
      />
    );
  }
  return (
    <>
      <Modal wide title="Manage LMS modules" subtitle="Root only · add several modules at once or delete selected modules · changes create a restorable version" onClose={close}>
        <div className="space-y-4">
          {message ? <p className="rounded-md border border-emerald-500/30 bg-emerald-500/5 px-2.5 py-2 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">{message}</p> : null}
          {errors.length ? (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/5 p-2.5">
              <p className="text-[11px] font-bold text-rose-600 dark:text-rose-300">Fix these ({errors.length})</p>
              <ul className="mt-1 max-h-28 space-y-0.5 overflow-y-auto text-[10.5px]">
                {errors.map((e, i) => <li key={i}><span className="font-mono">{e}</span></li>)}
              </ul>
            </div>
          ) : null}

          <section>
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold text-[var(--text-primary)]">Current modules ({totalModules})</p>
              <LmsGhostButton disabled={!selected.size || busy !== ''} onClick={() => setConfirmDelete(true)}>
                <Trash2 size={11} /> Delete selected ({selected.size})
              </LmsGhostButton>
            </div>
            <div className="rounded-lg border border-[var(--border-card)]">
              {sections.map((sec) => {
                const ids = sec.modules.map((m) => m.id);
                const all = ids.length > 0 && ids.every((id) => selected.has(id));
                return (
                  <div key={sec.id} className="border-b border-[var(--border-card)] last:border-b-0">
                    <label className="flex cursor-pointer items-center gap-2 bg-[var(--bg-input)]/60 px-2.5 py-1.5">
                      <input type="checkbox" checked={all} onChange={() => toggleSection(sec)} className="accent-indigo-500" />
                      <span className="text-[10.5px] font-extrabold uppercase tracking-wide text-indigo-500">{sec.title}</span>
                      <span className="ml-auto text-[10px] text-[var(--text-tertiary)]">{sec.modules.length} module{sec.modules.length === 1 ? '' : 's'}</span>
                    </label>
                    {sec.modules.map((mod) => {
                      const cardCount = mod.chapters.reduce((n, c) => n + c.cards.length, 0);
                      return (
                        <div key={mod.id} className="flex items-start gap-2 px-2.5 py-1.5 hover:bg-[var(--bg-input)]/40">
                          <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-2">
                            <input type="checkbox" checked={selected.has(mod.id)} onChange={() => toggle(mod.id)} className="mt-0.5 accent-indigo-500" />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-[12px] font-semibold text-[var(--text-primary)]">{mod.title}</span>
                              <span className="block text-[10.5px] text-[var(--text-tertiary)]">
                                {mod.id} · {cardCount} cards{mod.quiz.questionCount ? ` · ${mod.quiz.questionCount} quiz Q` : ''}
                              </span>
                            </span>
                          </label>
                          <span className="shrink-0 pt-0.5 text-[10.5px] tabular-nums text-[var(--text-tertiary)]">{mod.totals.percent}%</span>
                          <LmsGhostButton onClick={() => { void openEditor(mod.id); }} disabled={busy !== '' || loadingEdit !== ''} className="shrink-0 px-2 py-1">
                            {loadingEdit === mod.id ? <RefreshCw size={10} className="animate-spin" /> : <Pencil size={10} />} Edit
                          </LmsGhostButton>
                        </div>
                      );
                    })}
                  </div>
                );
              })}
              {!sections.length ? <p className="px-2.5 py-3 text-[10.5px] text-[var(--text-tertiary)]">No modules in the live curriculum.</p> : null}
            </div>
          </section>

          <section className="rounded-lg border border-[var(--border-card)] p-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold text-[var(--text-primary)]">Add modules</p>
              <LmsGhostButton onClick={downloadTemplate}><Download size={11} /> Module template</LmsGhostButton>
            </div>
            <div className="grid gap-2 sm:grid-cols-[220px_minmax(0,1fr)]">
              <label className="block">
                <span className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]">Target section</span>
                <select
                  value={sectionId} onChange={(e) => setSectionId(e.target.value)}
                  className="h-8 w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-2 text-[11px] font-semibold text-[var(--text-primary)] outline-none"
                >
                  {sections.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
                </select>
                <p className="mt-1 text-[10px] text-[var(--text-tertiary)]">Add any number of modules at once; they append in supplied order.</p>
              </label>
              <label className="block">
                <span className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]">Module JSON</span>
                <textarea
                  value={text} onChange={(e) => setText(e.target.value)} spellCheck={false}
                  placeholder='Paste one module, an array [module1, module2], or { "modules": [...] } — no single-module limit'
                  className="lms-scroll h-28 w-full resize-y rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] p-2 font-mono text-[10.5px] text-[var(--text-primary)] outline-none focus:border-[var(--color-brand-indigo)]"
                />
              </label>
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {parsed.error ? <LmsPill tone="warn">Syntax: {parsed.error}</LmsPill> : null}
                {!parsed.error && parsed.count > 0 ? <LmsPill tone="info">{parsed.count} module{parsed.count === 1 ? '' : 's'} ready</LmsPill> : null}
              </div>
              <LmsPrimaryButton onClick={addModules} disabled={busy !== '' || !sectionId || !!parsed.error || parsed.count === 0}>
                {busy === 'add' ? <RefreshCw size={11} className="animate-spin" /> : <Plus size={11} />}
                {busy === 'add' ? 'Adding…' : `Add ${parsed.count || ''} module${parsed.count === 1 ? '' : 's'}`.trim()}
              </LmsPrimaryButton>
            </div>
          </section>
          <p className="text-[10px] text-[var(--text-tertiary)]">
            Deleting modules removes their cards and questions from the active curriculum. Learner progress for unchanged modules is preserved; deleted-module progress becomes inactive and returns if the previous version is restored from Import JSON.
          </p>
        </div>
      </Modal>
      <ConfirmDialog
        open={confirmDelete}
        title={`Delete ${selected.size} module${selected.size === 1 ? '' : 's'}?`}
        message="Their chapters, cards and questions leave the active curriculum. A new version is created; restore the previous version from Import JSON to undo."
        confirmLabel={busy === 'delete' ? 'Deleting…' : 'Delete modules'}
        busy={busy === 'delete'}
        onConfirm={() => { void deleteSelected(); }}
        onCancel={() => setConfirmDelete(false)}
      />
    </>
  );
}
