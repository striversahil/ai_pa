"use client";

// LmsQuestionList.tsx — interactive card checks and module quizzes.
import React, { useMemo, useState } from 'react';
import { Check, RefreshCw, X } from 'lucide-react';
import { submitLmsAnswer, type LmsQuestionFeedbackResponse } from '@/lms/api';
import type { LmsQuestion } from '@/lms/types';
import { LmsPill, LmsPrimaryButton } from './LmsBits';

function emptyAnswer(q: LmsQuestion): unknown {
  return q.type === 'multi_choice' ? [] : '';
}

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
    <div className="space-y-3">
      {questions.map((q, qi) => {
        const value = valueOf(q);
        const fb = feedbackOf(q);
        const isMulti = q.type === 'multi_choice';
        const isText = q.type === 'short_text' || q.type === 'long_text';
        const selected = isMulti ? (Array.isArray(value) ? value as string[] : []) : String(value ?? '');
        const tone = fb ? (fb.graded ? (fb.correct ? 'correct' : 'wrong') : 'saved') : '';
        const disabled = !!busy[q.id];
        return (
          <div
            key={q.id}
            className={`lms-surface rounded-2xl p-4 transition-colors ${tone === 'correct' ? 'lms-correct border-emerald-500/45' : tone === 'wrong' ? 'lms-wrong border-rose-500/40' : ''}`}
            style={{ animationDelay: `${qi * 50}ms` }}
          >
            <div className="mb-3 flex items-start justify-between gap-2">
              <p className="text-sm font-extrabold leading-snug">
                <span className="mr-2 text-[var(--lms-accent)]">Q{qi + 1}</span>{q.prompt}
              </p>
              <div className="flex shrink-0 items-center gap-1.5">
                {q.requiredForCompletion ? <LmsPill tone="info">Required</LmsPill> : null}
                {fb ? (
                  <LmsPill tone={!fb.graded ? 'neutral' : fb.correct ? 'good' : 'warn'}>
                    {!fb.graded ? 'Saved' : fb.correct ? 'Correct' : 'Try again'}
                  </LmsPill>
                ) : null}
              </div>
            </div>

            {isText ? (
              q.type === 'long_text' ? (
                <textarea
                  rows={4} disabled={disabled} value={String(value ?? '')}
                  onChange={(e) => setAnswer(q.id, e.target.value)}
                  placeholder="Write your answer…"
                  className="w-full resize-y rounded-xl border border-[var(--lms-line)] bg-[var(--lms-bg-2)] px-3 py-2.5 text-sm outline-none focus:border-[var(--lms-accent)]"
                />
              ) : (
                <input
                  disabled={disabled} value={String(value ?? '')}
                  onChange={(e) => setAnswer(q.id, e.target.value)}
                  placeholder="Type your answer…"
                  className="w-full rounded-xl border border-[var(--lms-line)] bg-[var(--lms-bg-2)] px-3 py-2.5 text-sm outline-none focus:border-[var(--lms-accent)]"
                />
              )
            ) : (
              <div className="grid gap-2">
                {q.options.map((opt, oi) => {
                  const active = isMulti ? selected.includes(opt.id) : selected === opt.id;
                  const showCorrect = !!fb && fb.graded && fb.correctOptionIds.includes(opt.id);
                  const showWrong = !!fb && fb.graded && !fb.correct && active && !fb.correctOptionIds.includes(opt.id);
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={disabled}
                      onClick={() => {
                        if (isMulti) {
                          const current = Array.isArray(selected) ? selected : [];
                          const next = active ? current.filter((x) => x !== opt.id) : [...current, opt.id];
                          setAnswer(q.id, next);
                        } else setAnswer(q.id, opt.id);
                      }}
                      className={`flex w-full items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left text-xs font-semibold transition-all hover:-translate-y-0.5 ${
                        showCorrect ? 'border-emerald-500/60 bg-emerald-500/10'
                          : showWrong ? 'border-rose-500/60 bg-rose-500/10'
                            : active ? 'border-[var(--lms-accent)] bg-[color-mix(in_srgb,var(--lms-accent)_12%,transparent)] shadow-sm'
                              : 'border-[var(--lms-line)] bg-[var(--lms-bg-2)] hover:border-[var(--lms-accent)]/45'
                      }`}
                    >
                      <span className={`flex h-5 w-5 shrink-0 items-center justify-center ${isMulti ? 'rounded-md' : 'rounded-full'} border text-[10px] font-black ${
                        active ? 'border-[var(--lms-accent)] bg-[var(--lms-accent)] text-white' : 'border-[var(--lms-line)] text-[var(--lms-muted)]'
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
              <div className={`mt-3 rounded-xl border px-3 py-2.5 text-xs leading-relaxed ${
                !fb.graded ? 'border-[var(--lms-line)] bg-[var(--lms-bg-2)]'
                  : fb.correct ? 'border-emerald-500/30 bg-emerald-500/8 text-emerald-800 dark:text-emerald-200'
                    : 'border-rose-500/30 bg-rose-500/8 text-rose-800 dark:text-rose-200'
              }`}>
                {fb.graded ? (
                  <p className="font-extrabold">
                    {fb.correct ? `Correct · ${fb.score}/${fb.maxScore}` : `Not quite · ${fb.score}/${fb.maxScore}`}
                  </p>
                ) : <p className="font-extrabold">Answer saved</p>}
                {!fb.correct && fb.graded && fb.correctOptionIds.length ? (
                  <p className="mt-1"><span className="font-bold">Correct answer:</span> {optionLabels(q, fb.correctOptionIds)}</p>
                ) : null}
                {!fb.correct && fb.graded && !fb.correctOptionIds.length && fb.acceptedAnswers.length ? (
                  <p className="mt-1"><span className="font-bold">Accepted:</span> {fb.acceptedAnswers.join(' / ')}</p>
                ) : null}
                {fb.explanation ? <p className="mt-1.5 opacity-90">{fb.explanation}</p> : null}
              </div>
            ) : null}

            <div className="mt-3 flex items-center justify-between gap-2">
              <span className="text-[10px] font-semibold text-[var(--lms-muted)]">{q.points} pt{q.points === 1 ? '' : 's'}</span>
              <LmsPrimaryButton onClick={() => submit(q)} disabled={disabled}>
                {disabled ? 'Checking…' : fb ? <><RefreshCw size={12} /> Try again</> : 'Check answer'}
              </LmsPrimaryButton>
            </div>
          </div>
        );
      })}
    </div>
  );
}
