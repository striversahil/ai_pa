"use client";

// LmsQuizStage.tsx — compact module quiz reader.
import React from 'react';
import { ArrowLeft, CheckCircle2, ListChecks, RefreshCw } from 'lucide-react';
import { useLmsModuleQuiz } from '@/lms/hooks';
import { LmsBar, LmsGhostButton, LmsPill, LmsSkeleton } from './LmsBits';
import LmsQuestionList from './LmsQuestionList';

export default function LmsQuizStage({ moduleId, onBack, onOpenCard, onRefreshOutline }: {
  moduleId: string;
  onBack: () => void;
  onOpenCard: (cardId: string) => void;
  onRefreshOutline: () => void;
}) {
  const query = useLmsModuleQuiz(moduleId);
  const data = query.data ?? null;

  if (query.loading && !data) return <div className="rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)] p-5"><LmsSkeleton lines={5} /></div>;
  if (query.error || !data) {
    return (
      <div className="rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)] p-7 text-center">
        <p className="text-sm font-bold text-[var(--text-primary)]">Could not load this module quiz.</p>
        <div className="mt-3 flex justify-center"><LmsGhostButton onClick={() => query.refresh()}><RefreshCw size={11} /> Retry</LmsGhostButton></div>
      </div>
    );
  }
  const done = data.quiz.completed;

  return (
    <article key={moduleId} className="lms-stage overflow-hidden rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)] shadow-sm">
      <div className="border-b border-[var(--border-card)] bg-[var(--bg-input)]/30 px-4 py-4 sm:px-6">
        <p className="text-[10.5px] font-black uppercase tracking-[.14em] text-indigo-500">{data.section?.title}</p>
        <div className="mt-0.5 flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-xl font-black tracking-tight text-[var(--text-primary)]">
            <ListChecks size={18} className="text-indigo-500" /> {data.module.title} — Module quiz
          </h2>
          <div className="flex flex-wrap items-center gap-1.5">
            <LmsPill tone={data.quiz.requiredForCompletion ? 'info' : 'neutral'}>
              {data.quiz.requiredForCompletion ? 'Required' : 'Optional'}
            </LmsPill>
            <LmsPill tone={done ? 'good' : 'warn'}>
              {done ? <CheckCircle2 size={10} /> : null} {data.quiz.answeredCount}/{data.quiz.questionCount} · {data.quiz.scorePct}%
            </LmsPill>
          </div>
        </div>
        {data.module.description ? <p className="mt-1 text-[13px] text-[var(--text-secondary)]">{data.module.description}</p> : null}
        <div className="mt-3 flex items-center gap-3">
          <LmsBar value={data.quiz.questionCount ? (data.quiz.answeredCount / data.quiz.questionCount) * 100 : 0} className="flex-1" />
          <span className="shrink-0 text-[11px] font-bold tabular-nums text-[var(--text-tertiary)]">
            {data.quiz.answeredCount}/{data.quiz.questionCount} answered
          </span>
        </div>
      </div>
      <div className="px-4 py-5 sm:px-6">
        <LmsQuestionList
          questions={data.questions}
          onAnswered={() => { query.refresh(); onRefreshOutline(); }}
        />
      </div>
      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-card)] bg-[var(--bg-input)]/45 px-4 py-3 sm:px-6">
        <LmsGhostButton onClick={onBack}><ArrowLeft size={11} /> Back to module</LmsGhostButton>
        {data.lastCardId ? (
          <LmsGhostButton onClick={() => onOpenCard(data.lastCardId)}>Last card <ArrowLeft size={11} className="rotate-180" /></LmsGhostButton>
        ) : null}
      </footer>
    </article>
  );
}
