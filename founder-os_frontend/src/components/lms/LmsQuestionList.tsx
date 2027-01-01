"use client";

// LmsQuestionList.tsx — inline card checks and module quizzes.
// Single-choice and true/false auto-submit on option click; multi-choice,
// text and numeric answers use an explicit Submit answer action.
import React, { useMemo, useState } from 'react';
import { Check, RefreshCw, X } from 'lucide-react';
import { submitLmsAnswer, type LmsQuestionFeedbackResponse } from '@/lms/api';
import type { LmsQuestion } from '@/lms/types';
import { LmsPill, LmsPrimaryButton } from './LmsBits';

function emptyAnswer(q: LmsQuestion): unknown { return q.type === 'multi_choice' ? [] : ''; }
function optionLabels(q: LmsQuestion, ids: string[]) {
  return ids.map((id) => q.options.find((o) => o.id === id)?.label ?? id).join(', ');
}
function numericAnswerText(value: number, unit?: string) {
  return `${value}${unit ? ` ${unit}` : ''}`;
}
function isEmptyAnswer(value: unknown): boolean {
  return value == null || (typeof value === 'string' && !value.trim()) || (Array.isArray(value) && value.length === 0);
}

export default function LmsQuestionList({ questions, onAnswered }: {
  questions: LmsQuestion[]; onAnswered?: () => void;
}) {
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const [feedback, setFeedback] = useState<Record<string, LmsQuestionFeedbackResponse>>({});
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});

  const initial = useMemo(() => {
    const out: Record<string, unknown> = {};
    for (const q of questions) out[q.id] = q.answer ?? emptyAnswer(q);
    return out;
  }, [questions]);

  const valueOf = (q: LmsQuestion) => answers[q.id] !== undefined ? answers[q.id] : initial[q.id];
  const feedbackOf = (q: LmsQuestion) => feedback[q.id] ?? q.feedback;

  function setAnswer(id: string, value: unknown) {
    setAnswers((prev) => ({ ...prev, [id]: value }));
    setErrors((prev) => ({ ...prev, [id]: '' }));
  }
  function clearFeedback(id: string) {
    setFeedback((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }

  async function submit(q: LmsQuestion, override?: unknown) {
    if (busy[q.id]) return;
    const value = override !== undefined ? override : valueOf(q);
    if (isEmptyAnswer(value)) {
      setErrors((prev) => ({ ...prev, [q.id]: q.type === 'numeric' ? 'Enter a number first.' : 'Choose or enter an answer first.' }));
      return;
    }
    setBusy((prev) => ({ ...prev, [q.id]: true }));
    setErrors((prev) => ({ ...prev, [q.id]: '' }));
    clearFeedback(q.id);
    try {
      const res = await submitLmsAnswer(q.id, value);
      setFeedback((prev) => ({ ...prev, [q.id]: res.feedback }));
      onAnswered?.();
    } catch (e: any) {
      setErrors((prev) => ({ ...prev, [q.id]: String(e?.message ?? 'Could not save answer') }));
    } finally {
      setBusy((prev) => ({ ...prev, [q.id]: false }));
    }
  }

  function pickAuto(q: LmsQuestion, optionId: string) {
    if (busy[q.id]) return;
    setAnswer(q.id, optionId);
    void submit(q, optionId);
  }

  if (!questions.length) return null;

  return (
    <div className="space-y-3">
      {questions.map((q, qi) => {
        const value = valueOf(q);
        const fb = feedbackOf(q);
        const isMulti = q.type === 'multi_choice';
        const isText = q.type === 'short_text' || q.type === 'long_text';
        const isNumeric = q.type === 'numeric';
        const autoSubmit = q.type === 'single_choice' || q.type === 'true_false';
        const selected = isMulti ? (Array.isArray(value) ? value as string[] : []) : String(value ?? '');
        const disabled = !!busy[q.id];
        return (
          <div
            key={q.id}
            className={`rounded-xl border p-4 transition-colors ${
              fb?.graded && fb.correct ? 'border-emerald-500/35 bg-emerald-500/[.03]'
                : 'border-[var(--border-card)] bg-[var(--bg-card)]'
            }`}
          >
            <div className="mb-3 flex items-start justify-between gap-3">
              <p className="text-[14px] font-bold leading-snug text-[var(--text-primary)]">
                <span className="mr-2 text-indigo-500">Q{qi + 1}</span>{q.prompt}
              </p>
              <div className="flex shrink-0 items-center gap-1.5">
                {q.requiredForCompletion ? <LmsPill tone="info">Required</LmsPill> : null}
                {fb ? <LmsPill tone={!fb.graded ? 'neutral' : fb.correct ? 'good' : 'warn'}>{!fb.graded ? 'Saved' : fb.correct ? 'Correct' : 'Try again'}</LmsPill> : null}
              </div>
            </div>

            {isText ? (
              q.type === 'long_text' ? (
                <textarea
                  rows={4} disabled={disabled} value={String(value ?? '')}
                  onChange={(e) => setAnswer(q.id, e.target.value)}
                  placeholder="Write your answer…"
                  className="w-full resize-y rounded-xl border border-[var(--border-card)] bg-[var(--bg-input)] px-3.5 py-2.5 text-[13px] text-[var(--text-primary)] outline-none focus:border-[var(--color-brand-indigo)]"
                />
              ) : (
                <input
                  disabled={disabled} value={String(value ?? '')}
                  onChange={(e) => setAnswer(q.id, e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void submit(q); } }}
                  placeholder="Type your answer…"
                  className="w-full rounded-xl border border-[var(--border-card)] bg-[var(--bg-input)] px-3.5 py-2.5 text-[13px] text-[var(--text-primary)] outline-none focus:border-[var(--color-brand-indigo)]"
                />
              )
            ) : isNumeric ? (
              <div className="flex items-center gap-2">
                <input
                  type="number" inputMode="decimal" step="any" disabled={disabled}
                  value={String(value ?? '')}
                  onChange={(e) => setAnswer(q.id, e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void submit(q); } }}
                  placeholder="Enter a number…"
                  className="h-11 w-full max-w-xs rounded-xl border border-[var(--border-card)] bg-[var(--bg-input)] px-3.5 text-sm font-semibold tabular-nums text-[var(--text-primary)] outline-none focus:border-[var(--color-brand-indigo)]"
                />
                {q.unit ? <span className="rounded-lg bg-[var(--bg-input)] px-2.5 py-2 text-xs font-bold text-[var(--text-secondary)]">{q.unit}</span> : null}
              </div>
            ) : (
              <div className="space-y-2">
                {q.options.map((opt, oi) => {
                  const active = isMulti ? selected.includes(opt.id) : selected === opt.id;
                  const showCorrect = !!fb && fb.graded && fb.correctOptionIds.includes(opt.id);
                  const showWrong = !!fb && fb.graded && !fb.correct && active && !fb.correctOptionIds.includes(opt.id);
                  return (
                    <button
                      key={opt.id}
                      type="button" disabled={disabled}
                      onClick={() => {
                        if (autoSubmit) { pickAuto(q, opt.id); return; }
                        if (isMulti) {
                          const current = Array.isArray(selected) ? selected : [];
                          setAnswer(q.id, active ? current.filter((x) => x !== opt.id) : [...current, opt.id]);
                        } else setAnswer(q.id, opt.id);
                      }}
                      className={`flex w-full items-center gap-3 rounded-xl border px-3.5 py-3 text-left text-[13.5px] font-medium transition-colors ${
                        showCorrect ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                          : showWrong ? 'border-rose-500/50 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                            : active ? 'border-indigo-500/60 bg-indigo-500/10 text-[var(--text-primary)]'
                              : 'border-[var(--border-card)] bg-[var(--bg-card)] text-[var(--text-secondary)] hover:border-indigo-500/30 hover:bg-[var(--bg-input)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <span className={`flex h-5 w-5 shrink-0 items-center justify-center ${isMulti ? 'rounded-md' : 'rounded-full'} border text-[10px] font-black ${
                        active ? 'border-indigo-500 bg-indigo-500 text-white' : 'border-[var(--border-card)] text-[var(--text-tertiary)]'
                      }`}>{active ? <Check size={11} /> : String.fromCharCode(65 + oi)}</span>
                      <span className="min-w-0 flex-1">{opt.label}</span>
                      {showCorrect ? <Check size={14} className="text-emerald-500" /> : null}
                      {showWrong ? <X size={14} className="text-rose-500" /> : null}
                    </button>
                  );
                })}
              </div>
            )}

            {errors[q.id] ? <p className="mt-2 text-[11px] font-semibold text-rose-500">{errors[q.id]}</p> : null}

            {fb ? (
              <div className={`mt-3 rounded-xl border px-3.5 py-3 text-[12.5px] leading-relaxed ${
                !fb.graded ? 'border-[var(--border-card)] bg-[var(--bg-input)] text-[var(--text-secondary)]'
                  : fb.correct ? 'border-emerald-500/30 bg-emerald-500/5 text-emerald-700 dark:text-emerald-300'
                    : 'border-rose-500/30 bg-rose-500/5 text-rose-700 dark:text-rose-300'
              }`}>
                {fb.graded ? (
                  <p className="font-extrabold">{fb.correct ? `Correct · ${fb.score}/${fb.maxScore}` : `Not quite · ${fb.score}/${fb.maxScore}`}</p>
                ) : <p className="font-extrabold">Answer saved</p>}
                {!fb.correct && fb.graded && fb.correctOptionIds.length ? (
                  <p className="mt-1"><span className="font-semibold">Correct:</span> {optionLabels(q, fb.correctOptionIds)}</p>
                ) : null}
                {!fb.correct && fb.graded && isNumeric && fb.correctValue !== undefined && fb.correctValue !== null ? (
                  <p className="mt-1">
                    <span className="font-semibold">Correct:</span> {numericAnswerText(fb.correctValue, fb.unit)}
                    {fb.tolerance ? ` (tolerance ±${fb.tolerance})` : ''}
                  </p>
                ) : null}
                {!fb.correct && fb.graded && !fb.correctOptionIds.length && !isNumeric && fb.acceptedAnswers.length ? (
                  <p className="mt-1"><span className="font-semibold">Accepted:</span> {fb.acceptedAnswers.join(' / ')}</p>
                ) : null}
                {fb.explanation ? <p className="mt-1 opacity-90">{fb.explanation}</p> : null}
              </div>
            ) : null}

            <div className="mt-3 flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-[var(--text-tertiary)]">
                {q.points} pt{q.points === 1 ? '' : 's'}
                {autoSubmit && q.options.length ? ' · selecting an option submits automatically' : ''}
              </span>
              {autoSubmit ? (
                fb ? <span className="text-[11px] font-medium text-[var(--text-tertiary)]">Pick another option to try again</span> : null
              ) : (
                <LmsPrimaryButton onClick={() => void submit(q)} disabled={disabled}>
                  {disabled ? <RefreshCw size={11} className="animate-spin" /> : null}
                  {disabled ? 'Submitting…' : fb ? 'Try again' : 'Submit answer'}
                </LmsPrimaryButton>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
