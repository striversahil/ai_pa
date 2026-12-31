"use client";

// LmsImportStudio.tsx — root-only JSON validation, diff, publish and rollback.
import React, { useMemo, useRef, useState } from 'react';
import { CheckCircle2, Download, FileJson, RefreshCw, Rocket, RotateCcw, Upload } from 'lucide-react';
import { ConfirmDialog, Modal } from '@/components/ui';
import {
  activateLmsVersion, publishLmsImport, validateLmsImport,
} from '@/lms/api';
import { useLmsVersions } from '@/lms/hooks';
import { LMS_SAMPLE_COURSE } from '@/lms/sample';
import type { LmsImportDiffPart, LmsImportError, LmsImportPreview, LmsVersionRow } from '@/lms/types';
import { LmsGhostButton, LmsPill, LmsPrimaryButton } from './LmsBits';

function fileDate(iso: string) {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isFinite(d.getTime()) ? d.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : iso;
}
function DiffChips({ label, part }: { label: string; part: LmsImportDiffPart }) {
  return (
    <div className="rounded-xl border border-[var(--lms-line)] bg-[var(--lms-bg-2)] p-2.5">
      <p className="text-[10px] font-extrabold uppercase tracking-wide text-[var(--lms-muted)]">{label}</p>
      <p className="mt-1 text-[11px] font-bold">
        <span className="text-emerald-500">+{part.added}</span>{' '}
        <span className="text-amber-500">~{part.updated}</span>{' '}
        <span className="text-rose-500">−{part.removed}</span>{' '}
        <span className="text-[var(--lms-muted)]">· {part.unchanged} unchanged</span>
      </p>
    </div>
  );
}

export default function LmsImportStudio({ open, onClose, onPublished }: {
  open: boolean; onClose: () => void; onPublished: () => void;
}) {
  const versions = useLmsVersions(open);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [text, setText] = useState('');
  const [preview, setPreview] = useState<LmsImportPreview | null>(null);
  const [errors, setErrors] = useState<LmsImportError[]>([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState('');
  const [published, setPublished] = useState('');
  const [confirmVersion, setConfirmVersion] = useState<LmsVersionRow | null>(null);

  const parsed = useMemo(() => {
    if (!text.trim()) return { value: null as any, error: '' };
    try { return { value: JSON.parse(text), error: '' }; }
    catch (e: any) { return { value: null, error: String(e?.message ?? 'Invalid JSON') }; }
  }, [text]);

  function resetFeedback() {
    setPreview(null); setErrors([]); setMessage(''); setPublished('');
  }
  function onChangeText(value: string) {
    setText(value); resetFeedback();
  }
  async function onPickFile(file: File | null) {
    if (!file) return;
    if (file.size > 3_000_000) { setErrors([{ path: '$', message: 'File is larger than the 3 MB import limit.' }]); return; }
    const content = await file.text();
    onChangeText(content);
  }
  async function validate() {
    if (parsed.error) { setErrors([{ path: '$', message: parsed.error }]); return; }
    if (parsed.value == null) { setErrors([{ path: '$', message: 'Paste JSON or choose a .json file first.' }]); return; }
    setBusy('validate'); resetFeedback();
    try {
      const res = await validateLmsImport(parsed.value);
      setPreview(res);
      setMessage('JSON is valid. Review the preview and publish when ready.');
    } catch (e: any) {
      const body = await Promise.resolve((e as any)?.errors).catch(() => null);
      setErrors(Array.isArray(body) ? body : [{ path: '$', message: String(e?.message ?? 'Validation failed') }]);
    } finally { setBusy(''); }
  }
  async function publish() {
    if (parsed.error) { setErrors([{ path: '$', message: parsed.error }]); return; }
    if (parsed.value == null) return;
    setBusy('publish'); resetFeedback();
    try {
      const res = await publishLmsImport(parsed.value);
      setPublished(`Published ${res.counts.cards} cards and ${res.counts.questions} questions.`);
      versions.refresh();
      onPublished();
    } catch (e: any) {
      const list = (e as any)?.errors;
      setErrors(Array.isArray(list) && list.length ? list : [{ path: '$', message: String(e?.message ?? 'Publish failed') }]);
    } finally { setBusy(''); }
  }
  async function restore(version: LmsVersionRow) {
    setBusy('restore');
    try {
      await activateLmsVersion(version.id);
      setConfirmVersion(null);
      setPublished(`Restored version “${version.title}”.`);
      versions.refresh();
      onPublished();
    } catch (e: any) {
      const list = (e as any)?.errors;
      setErrors(Array.isArray(list) && list.length ? list : [{ path: '$', message: String(e?.message ?? 'Restore failed') }]);
    } finally { setBusy(''); }
  }
  function downloadSample() {
    const blob = new Blob([JSON.stringify(LMS_SAMPLE_COURSE, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'lms-starter-course.json';
    document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
  }

  if (!open) return null;
  return (
    <>
      <Modal
        full title="LMS Import Studio"
        subtitle="Root only · validate, preview changes, publish a new version or restore an earlier one"
        onClose={onClose}
        bodyClassName="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6"
      >
        <div className="mx-auto max-w-5xl space-y-4">
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
            <section className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="flex items-center gap-2 text-sm font-black"><FileJson size={16} /> Course JSON</h3>
                <div className="flex flex-wrap items-center gap-2">
                  <input ref={inputRef} type="file" accept=".json,application/json" className="hidden"
                    onChange={(e) => { void onPickFile(e.target.files?.[0] ?? null); e.target.value = ''; }} />
                  <LmsGhostButton onClick={() => inputRef.current?.click()}><Upload size={13} /> Choose file</LmsGhostButton>
                  <LmsGhostButton onClick={downloadSample}><Download size={13} /> Starter JSON</LmsGhostButton>
                </div>
              </div>
              <textarea
                value={text} onChange={(e) => onChangeText(e.target.value)}
                spellCheck={false}
                placeholder='Paste the LMS JSON here, or choose a .json file…'
                className="lms-scroll h-64 w-full resize-y rounded-2xl border border-[var(--lms-line)] bg-[var(--lms-bg-2)] p-3 font-mono text-[11px] leading-relaxed outline-none focus:border-[var(--lms-accent)]"
              />
              <div className="flex flex-wrap items-center gap-2">
                <LmsPrimaryButton onClick={validate} disabled={busy !== ''}>
                  {busy === 'validate' ? <RefreshCw size={13} className="animate-spin" /> : <CheckCircle2 size={13} />}
                  {busy === 'validate' ? 'Validating…' : 'Validate & preview'}
                </LmsPrimaryButton>
                <LmsPrimaryButton onClick={publish} disabled={busy !== '' || !!parsed.error || !text.trim()}>
                  {busy === 'publish' ? <RefreshCw size={13} className="animate-spin" /> : <Rocket size={13} />}
                  {busy === 'publish' ? 'Publishing…' : 'Publish version'}
                </LmsPrimaryButton>
                {parsed.error ? <LmsPill tone="warn">JSON syntax: {parsed.error}</LmsPill> : null}
              </div>
              {message ? <p className="rounded-xl border border-emerald-500/30 bg-emerald-500/8 px-3 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-200">{message}</p> : null}
              {published ? <p className="lms-pop rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs font-extrabold text-emerald-700 dark:text-emerald-200">{published}</p> : null}
              {errors.length ? (
                <div className="rounded-2xl border border-rose-500/35 bg-rose-500/6 p-3">
                  <p className="text-xs font-black text-rose-600 dark:text-rose-300">Fix these before publishing ({errors.length})</p>
                  <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto text-[11px]">
                    {errors.map((e, i) => (
                      <li key={`${e.path}-${i}`} className="rounded-lg bg-rose-500/8 px-2 py-1">
                        <span className="font-mono font-bold">{e.path}</span> — {e.message}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </section>

            <aside className="space-y-3">
              <div className="lms-surface rounded-2xl p-3">
                <h3 className="text-xs font-black uppercase tracking-wide text-[var(--lms-muted)]">Preview</h3>
                {!preview ? (
                  <p className="mt-2 text-xs text-[var(--lms-muted)]">Run Validate & preview to see counts, structure and changes against the live version.</p>
                ) : (
                  <div className="mt-2 space-y-2">
                    <p className="text-sm font-black">{preview.preview.title}</p>
                    <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                      {Object.entries(preview.counts).map(([k, v]) => (
                        <div key={k} className="flex items-center justify-between rounded-lg bg-[var(--lms-bg-2)] px-2 py-1.5">
                          <span className="capitalize text-[var(--lms-muted)]">{k}</span><span className="font-black">{v}</span>
                        </div>
                      ))}
                    </div>
                    <div className="max-h-52 space-y-1.5 overflow-y-auto pt-1">
                      {preview.preview.sections.map((s) => (
                        <div key={s.id} className="rounded-xl border border-[var(--lms-line)] bg-[var(--lms-bg-2)] p-2">
                          <p className="text-xs font-extrabold">{s.title}</p>
                          {s.modules.map((m) => (
                            <p key={m.id} className="mt-1 text-[10px] text-[var(--lms-muted)]">• {m.title} · {m.cards} cards · {m.questions} questions</p>
                          ))}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {preview ? (
                <div className="lms-surface rounded-2xl p-3">
                  <h3 className="text-xs font-black uppercase tracking-wide text-[var(--lms-muted)]">Changes vs live</h3>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    {(['sections', 'modules', 'chapters', 'cards', 'questions'] as const).map((k) => (
                      <DiffChips key={k} label={k} part={preview.diff[k]} />
                    ))}
                  </div>
                </div>
              ) : null}
            </aside>
          </div>

          <section className="lms-surface rounded-3xl p-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-black">Version history</h3>
              <LmsGhostButton onClick={() => versions.refresh()}><RefreshCw size={12} /> Refresh</LmsGhostButton>
            </div>
            <div className="mt-3 space-y-2">
              {(versions.data?.versions ?? []).map((v) => (
                <div key={v.id} className="flex flex-wrap items-center gap-2 rounded-2xl border border-[var(--lms-line)] bg-[var(--lms-bg-2)] px-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="truncate text-xs font-extrabold">{v.title || 'Untitled course'}</p>
                      {v.status === 'active' ? <LmsPill tone="good">Active</LmsPill> : <LmsPill>{v.status}</LmsPill>}
                    </div>
                    <p className="mt-0.5 text-[10px] text-[var(--lms-muted)]">
                      {v.cardCount} cards · {v.questionCount} questions · {v.importedByName || 'root'} · {fileDate(v.createdAt)}
                      {v.activatedAt ? ` · active ${fileDate(v.activatedAt)}` : ''}
                    </p>
                  </div>
                  {v.status !== 'active' && v.status !== 'staging' ? (
                    <LmsGhostButton onClick={() => setConfirmVersion(v)} disabled={busy !== ''}><RotateCcw size={12} /> Restore</LmsGhostButton>
                  ) : null}
                </div>
              ))}
              {!versions.data?.versions.length ? <p className="text-xs text-[var(--lms-muted)]">No versions imported yet.</p> : null}
            </div>
          </section>
        </div>
      </Modal>
      <ConfirmDialog
        open={!!confirmVersion}
        title="Restore this LMS version?"
        message={<span>“{confirmVersion?.title}” becomes the live curriculum. Learner progress is kept for unchanged card and question IDs.</span>}
        confirmLabel="Restore version"
        danger={false}
        busy={busy === 'restore'}
        onConfirm={() => { if (confirmVersion) void restore(confirmVersion); }}
        onCancel={() => setConfirmVersion(null)}
      />
    </>
  );
}
