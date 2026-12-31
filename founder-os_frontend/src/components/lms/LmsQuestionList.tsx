"use client";

// LmsQuestionList.tsx — compact inline card checks and module quizzes.
import React, { useMemo, useState } from 'react';
import { Check, RefreshCw, X } from 'lucide-react';
import { submitLmsAnswer, type LmsQuestionFeedbackResponse } from '@/lms/api';
import type { LmsQuestion } from '@/lms/types';
import { LmsPill, LmsPrimaryButton } from './LmsBits';

function emptyAnswer(q: LmsQuestion): unknown { return q.type === 'multi_choice' ? [] : ''; }
function optionLabels(q: LmsQuestion, ids: string[]) {
  return ids.map((id) => q.options.find((o) => o.id === id)?.label ?? id).join(', ');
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

  async function submit(q: LmsQuestion) {
    const value = valueOf(q);
    const empty = value == null || (typeof value === 'string' && !value.trim()) || (Array.isArray(value) && value.length === 0);
    if (empty) { setErrors((prev) => ({ ...prev, [q.id]: 'Choose or enter an answer first.' })); return; }
    setBusy((prev) => ({ ...prev, [q.id]: true }));
    setErrors((prev) => ({ ...prev, [q.id]: '' }));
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

  if (!questions.length) return null;

  return (
    <div className="divide-y divide-[var(--border-card)]">
      {questions.map((q, qi) => {
        const value = valueOf(q);
        const fb = feedbackOf(q);
        const isMulti = q.type === 'multi_choice';
        const isText = q.type === 'short_text' || q.type === 'long_text';
        const selected = isMulti ? (Array.isArray(value) ? value as string[] : []) : String(value ?? '');
        const disabled = !!busy[q.id];
        return (
          <div key={q.id} className={`py-3 first:pt-0 last:pb-0 ${fb?.correct && fb.graded ? 'lms-correct' : ''}`}>
            <div className="mb-2 flex items-start justify-between gap-2">
              <p className="text-xs font-bold leading-snug text-[var(--text-primary)]">
                <span className="mr-1.5 text-indigo-500">Q{qi + 1}</span>{q.prompt}
              </p>
              <div className="flex shrink-0 items-center gap-1">
                {q.requiredForCompletion ? <LmsPill tone="info">Required</LmsPill> : null}
                {fb ? <LmsPill tone={!fb.graded ? 'neutral' : fb.correct ? 'good' : 'warn'}>{!fb.graded ? 'Saved' : fb.correct ? 'Correct' : 'Try again'}</LmsPill> : null}
              </div>
            </div>

            {isText ? (
              q.type === 'long_text' ? (
                <textarea
                  rows={3} disabled={disabled} value={String(value ?? '')}
                  onChange={(e) => setAnswer(q.id, e.target.value)}
                  placeholder="Write your answer…"
                  className="w-full resize-y rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-2.5 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--color-brand-indigo)]"
                />
              ) : (
                <input
                  disabled={disabled} value={String(value ?? '')}
                  onChange={(e) => setAnswer(q.id, e.target.value)}
                  placeholder="Type your answer…"
                  className="w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-2.5 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--color-brand-indigo)]"
                />
              )
            ) : (
              <div className="space-y-1.5">
                {q.options.map((opt, oi) => {
                  const active = isMulti ? selected.includes(opt.id) : selected === opt.id;
                  const showCorrect = !!fb && fb.graded && fb.correctOptionIds.includes(opt.id);
                  const showWrong = !!fb && fb.graded && !fb.correct && active && !fb.correctOptionIds.includes(opt.id);
                  return (
                    <button
                      key={opt.id}
                      type="button" disabled={disabled}
                      onClick={() => {
                        if (isMulti) {
                          const current = Array.isArray(selected) ? selected : [];
                          setAnswer(q.id, active ? current.filter((x) => x !== opt.id) : [...current, opt.id]);
                        } else setAnswer(q.id, opt.id);
                      }}
                      className={`flex w-full items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-[11.5px] font-medium transition-colors ${
                        showCorrect ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                          : showWrong ? 'border-rose-500/50 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                            : active ? 'border-indigo-500/60 bg-indigo-500/10 text-[var(--text-primary)]'
                              : 'border-[var(--border-card)] bg-[var(--bg-card)] text-[var(--text-secondary)] hover:bg-[var(--bg-input)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <span className={`flex h-4 w-4 shrink-0 items-center justify-center ${isMulti ? 'rounded' : 'rounded-full'} border text-[9px] font-bold ${
                        active ? 'border-indigo-500 bg-indigo-500 text-white' : 'border-[var(--border-card)] text-[var(--text-tertiary)]'
                      }`}>{active ? <Check size={9} /> : String.fromCharCode(65 + oi)}</span>
                      <span className="min-w-0 flex-1">{opt.label}</span>
                      {showCorrect ? <Check size={12} className="text-emerald-500" /> : null}
                      {showWrong ? <X size={12} className="text-rose-500" /> : null}
                    </button>
                  );
                })}
              </div>
            )}

            {errors[q.id] ? <p className="mt-1.5 text-[10px] font-semibold text-rose-500">{errors[q.id]}</p> : null}

            {fb ? (
              <div className={`mt-2 rounded-md border px-2.5 py-2 text-[11px] leading-relaxed ${
                !fb.graded ? 'border-[var(--border-card)] bg-[var(--bg-input)] text-[var(--text-secondary)]'
                  : fb.correct ? 'border-emerald-500/30 bg-emerald-500/5 text-emerald-700 dark:text-emerald-300'
                    : 'border-rose-500/30 bg-rose-500/5 text-rose-700 dark:text-rose-300'
              }`}>
                {fb.graded ? <p className="font-bold">{fb.correct ? `Correct · ${fb.score}/${fb.maxScore}` : `Not quite · ${fb.score}/${fb.maxScore}`}</p> : <p className="font-bold">Answer saved</p>}
                {!fb.correct && fb.graded && fb.correctOptionIds.length ? <p className="mt-0.5"><span className="font-semibold">Correct:</span> {optionLabels(q, fb.correctOptionIds)}</p> : null}
                {!fb.correct && fb.graded && !fb.correctOptionIds.length && fb.acceptedAnswers.length ? <p className="mt-0.5"><span className="font-semibold">Accepted:</span> {fb.acceptedAnswers.join(' / ')}</p> : null}
                {fb.explanation ? <p className="mt-0.5 opacity-90">{fb.explanation}</p> : null}
              </div>
            ) : null}

            <div className="mt-2 flex items-center justify-between gap-2">
              <span className="text-[10px] text-[var(--text-tertiary)]">{q.points} pt{q.points === 1 ? '' : 's'}</span>
              <LmsPrimaryButton onClick={() => submit(q)} disabled={disabled}>
                {disabled ? 'Checking…' : fb ? <><RefreshCw size={10} /> Try again</> : 'Check answer'}
              </LmsPrimaryButton>
            </div>
          </div>
        );
      })}
    </div>
  );
}
