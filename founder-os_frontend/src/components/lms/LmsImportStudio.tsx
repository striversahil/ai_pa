"use client";

// LmsImportStudio.tsx — compact root-only JSON validate, preview, publish, restore.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Download, FileCode, RefreshCw, Rocket, RotateCcw, Upload } from 'lucide-react';
import { ConfirmDialog, Modal } from '@/components/ui';
import { activateLmsVersion, fetchLmsCourseSource, publishLmsImport, validateLmsImport } from '@/lms/api';
import { useLmsVersions } from '@/lms/hooks';
import { LMS_SAMPLE_COURSE } from '@/lms/sample';
import type { LmsImportDiffPart, LmsImportError, LmsImportPreview, LmsVersionRow } from '@/lms/types';
import { LmsGhostButton, LmsPill, LmsPrimaryButton } from './LmsBits';

function fileDate(iso: string) {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isFinite(d.getTime()) ? d.toLocaleString('en-IN', { dateStyle: 'short', timeStyle: 'short' }) : iso;
}
function DiffCell({ label, part }: { label: string; part: LmsImportDiffPart }) {
  return (
    <div className="rounded-md border border-[var(--border-card)] bg-[var(--bg-input)] px-2 py-1.5">
      <p className="text-[9.5px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]">{label}</p>
      <p className="mt-0.5 text-[10.5px] font-bold tabular-nums">
        <span className="text-emerald-500">+{part.added}</span>{' '}
        <span className="text-amber-500">~{part.updated}</span>{' '}
        <span className="text-rose-500">−{part.removed}</span>{' '}
        <span className="font-normal text-[var(--text-tertiary)]">· {part.unchanged}</span>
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
  const [confirmVersion, setConfirmVersion] = useState<LmsVersionRow | null>(null);
  const [autoBusy, setAutoBusy] = useState(false);
  const autoSeq = useRef(0);

  const parsed = useMemo(() => {
    if (!text.trim()) return { value: null as any, error: '' };
    try { return { value: JSON.parse(text), error: '' }; }
    catch (e: any) { return { value: null, error: String(e?.message ?? 'Invalid JSON') }; }
  }, [text]);

  useEffect(() => {
    if (!open || !text.trim() || parsed.error) { setAutoBusy(false); return; }
    const seq = ++autoSeq.current;
    setAutoBusy(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await validateLmsImport(parsed.value);
        if (seq !== autoSeq.current) return;
        setPreview(res); setErrors([]); setMessage('Valid JSON — review and publish.');
      } catch (e: any) {
        if (seq !== autoSeq.current) return;
        const list = e?.errors;
        setPreview(null);
        setErrors(Array.isArray(list) && list.length ? list : [{ path: '$', message: String(e?.message ?? 'Validation failed') }]);
        setMessage('');
      } finally {
        if (seq === autoSeq.current) setAutoBusy(false);
      }
    }, 650);
    return () => window.clearTimeout(timer);
  }, [open, text, parsed]);

  async function loadLive() {
    setBusy('live'); resetFeedback();
    try {
      const res = await fetchLmsCourseSource();
      if (!res.course) { setErrors([{ path: '$', message: 'No curriculum is published yet.' }]); return; }
      setText(JSON.stringify(res.course, null, 2));
      setMessage('Loaded the live curriculum as v2 JSON — edit and publish to create a new version.');
    } catch (e: any) { failure(e, 'Could not load the live curriculum'); }
    finally { setBusy(''); }
  }

  function resetFeedback() { setPreview(null); setErrors([]); setMessage(''); }
  function onChangeText(value: string) { setText(value); resetFeedback(); }
  async function onPickFile(file: File | null) {
    if (!file) return;
    if (file.size > 3_000_000) { setErrors([{ path: '$', message: 'File is larger than the 3 MB import limit.' }]); return; }
    onChangeText(await file.text());
  }
  function failure(e: any, fallback: string) {
    const list = e?.errors;
    setErrors(Array.isArray(list) && list.length ? list : [{ path: '$', message: String(e?.message ?? fallback) }]);
  }
  async function validate() {
    if (parsed.error) { setErrors([{ path: '$', message: parsed.error }]); return; }
    if (parsed.value == null) { setErrors([{ path: '$', message: 'Paste JSON or choose a .json file first.' }]); return; }
    setBusy('validate'); resetFeedback();
    try {
      const res = await validateLmsImport(parsed.value);
      setPreview(res);
      setMessage('Valid JSON — review and publish.');
    } catch (e: any) { failure(e, 'Validation failed'); }
    finally { setBusy(''); }
  }
  async function publish() {
    if (parsed.error || parsed.value == null) { if (parsed.error) setErrors([{ path: '$', message: parsed.error }]); return; }
    setBusy('publish'); resetFeedback();
    try {
      const res = await publishLmsImport(parsed.value);
      setMessage(`Published ${res.counts.cards} cards and ${res.counts.questions} questions.`);
      versions.refresh();
      onPublished();
    } catch (e: any) { failure(e, 'Publish failed'); }
    finally { setBusy(''); }
  }
  async function restore(version: LmsVersionRow) {
    setBusy('restore');
    try {
      await activateLmsVersion(version.id);
      setConfirmVersion(null);
      setMessage(`Restored “${version.title}”.`);
      versions.refresh();
      onPublished();
    } catch (e: any) { failure(e, 'Restore failed'); }
    finally { setBusy(''); }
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
        wide title="Import LMS JSON"
        subtitle="Root only · v2 course schema · validates automatically, previews changes, publishes or restores a version"
        onClose={onClose}
      >
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <input ref={inputRef} type="file" accept=".json,application/json" className="hidden"
                onChange={(e) => { void onPickFile(e.target.files?.[0] ?? null); e.target.value = ''; }} />
              <LmsGhostButton onClick={() => inputRef.current?.click()}><Upload size={11} /> Choose file</LmsGhostButton>
              <LmsGhostButton onClick={() => { void loadLive(); }} disabled={busy !== ''}>
                {busy === 'live' ? <RefreshCw size={11} className="animate-spin" /> : <FileCode size={11} />} Load live JSON
              </LmsGhostButton>
              <LmsGhostButton onClick={downloadSample}><Download size={11} /> Starter JSON v2</LmsGhostButton>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <LmsPrimaryButton onClick={validate} disabled={busy !== ''}>
                {busy === 'validate' ? <RefreshCw size={11} className="animate-spin" /> : <CheckCircle2 size={11} />}
                {busy === 'validate' ? 'Validating…' : 'Validate & preview'}
              </LmsPrimaryButton>
              <LmsPrimaryButton onClick={publish} disabled={busy !== '' || autoBusy || !!parsed.error || !text.trim()}>
                {busy === 'publish' ? <RefreshCw size={11} className="animate-spin" /> : <Rocket size={11} />}
                {busy === 'publish' ? 'Publishing…' : 'Publish'}
              </LmsPrimaryButton>
            </div>
          </div>

          <textarea
            value={text} onChange={(e) => onChangeText(e.target.value)}
            spellCheck={false}
            placeholder="Paste LMS JSON here, or choose a .json file…"
            className="lms-scroll h-40 w-full resize-y rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] p-2.5 font-mono text-[10.5px] leading-relaxed text-[var(--text-primary)] outline-none focus:border-[var(--color-brand-indigo)]"
          />

          {parsed.error ? <p className="text-[11px] font-semibold text-amber-600 dark:text-amber-300">JSON syntax: {parsed.error}</p> : null}
          {autoBusy ? <p className="text-[11px] font-semibold text-indigo-500">Validating automatically…</p> : null}
          {message ? <p className="rounded-md border border-emerald-500/30 bg-emerald-500/5 px-2.5 py-2 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">{message}</p> : null}

          {errors.length ? (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/5 p-2.5">
              <p className="text-[11px] font-bold text-rose-600 dark:text-rose-300">Fix before publishing ({errors.length})</p>
              <ul className="mt-1.5 max-h-32 space-y-0.5 overflow-y-auto text-[10.5px]">
                {errors.map((e, i) => (
                  <li key={`${e.path}-${i}`}><span className="font-mono font-bold">{e.path}</span> — {e.message}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {preview ? (
            <div className="grid gap-3 md:grid-cols-2">
              <div className="rounded-lg border border-[var(--border-card)] p-2.5">
                <p className="text-[11px] font-bold text-[var(--text-primary)]">{preview.preview.title}</p>
                <div className="mt-1.5 flex flex-wrap gap-1.5 text-[10px]">
                  {Object.entries(preview.counts).map(([k, v]) => (
                    <span key={k} className="rounded bg-[var(--bg-input)] px-1.5 py-0.5 text-[var(--text-secondary)]">{v} {k}</span>
                  ))}
                </div>
                <div className="lms-scroll mt-2 max-h-28 space-y-1 overflow-y-auto">
                  {preview.preview.sections.map((s) => (
                    <div key={s.id} className="text-[10.5px]">
                      <p className="font-bold text-[var(--text-primary)]">{s.title}</p>
                      {s.modules.map((m) => (
                        <p key={m.id} className="text-[var(--text-tertiary)]">• {m.title} · {m.cards} cards · {m.questions} Q</p>
                      ))}
                    </div>
                  ))}
                </div>
              </div>
              <div className="rounded-lg border border-[var(--border-card)] p-2.5">
                <p className="text-[11px] font-bold text-[var(--text-primary)]">Changes vs live</p>
                <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                  {(['sections', 'modules', 'chapters', 'cards', 'questions'] as const).map((k) => (
                    <DiffCell key={k} label={k} part={preview.diff[k]} />
                  ))}
                </div>
              </div>
            </div>
          ) : null}

          <div className="rounded-lg border border-[var(--border-card)]">
            <div className="flex items-center justify-between gap-2 border-b border-[var(--border-card)] px-2.5 py-2">
              <p className="text-[11px] font-bold text-[var(--text-primary)]">Version history</p>
              <LmsGhostButton onClick={() => versions.refresh()}><RefreshCw size={10} /> Refresh</LmsGhostButton>
            </div>
            <div className="divide-y divide-[var(--border-card)]">
              {(versions.data?.versions ?? []).map((v) => (
                <div key={v.id} className="flex flex-wrap items-center gap-2 px-2.5 py-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="truncate text-[11px] font-bold text-[var(--text-primary)]">{v.title || 'Untitled course'}</p>
                      {v.status === 'active' ? <LmsPill tone="good">Active</LmsPill> : <LmsPill>{v.status}</LmsPill>}
                    </div>
                    <p className="text-[10px] text-[var(--text-tertiary)]">
                      {v.cardCount} cards · {v.questionCount} Q · {v.importedByName || 'root'} · {fileDate(v.createdAt)}
                      {v.activatedAt ? ` · active ${fileDate(v.activatedAt)}` : ''}
                    </p>
                  </div>
                  {v.status !== 'active' && v.status !== 'staging' ? (
                    <LmsGhostButton onClick={() => setConfirmVersion(v)} disabled={busy !== ''}><RotateCcw size={10} /> Restore</LmsGhostButton>
                  ) : null}
                </div>
              ))}
              {!versions.data?.versions.length ? <p className="px-2.5 py-2 text-[10.5px] text-[var(--text-tertiary)]">No versions imported yet.</p> : null}
            </div>
          </div>
        </div>
      </Modal>
      <ConfirmDialog
        open={!!confirmVersion}
        title="Restore this LMS version?"
        message={<span>“{confirmVersion?.title}” becomes the live curriculum. Progress is kept for unchanged card and question IDs.</span>}
        confirmLabel="Restore version"
        danger={false}
        busy={busy === 'restore'}
        onConfirm={() => { if (confirmVersion) void restore(confirmVersion); }}
        onCancel={() => setConfirmVersion(null)}
      />
    </>
  );
}
