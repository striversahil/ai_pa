"use client";

// LmsQuizStage.tsx — compact module quiz reader.
import React from 'react';
import { ArrowLeft, CheckCircle2, ListChecks, RefreshCw } from 'lucide-react';
import { useLmsModuleQuiz } from '@/lms/hooks';
import { LmsGhostButton, LmsPill, LmsSkeleton } from './LmsBits';
import LmsQuestionList from './LmsQuestionList';

export default function LmsQuizStage({ moduleId, onBack, onOpenCard, onRefreshOutline }: {
  moduleId: string;
  onBack: () => void;
  onOpenCard: (cardId: string) => void;
  onRefreshOutline: () => void;
}) {
  const query = useLmsModuleQuiz(moduleId);
  const data = query.data ?? null;

  if (query.loading && !data) return <div className="rounded-lg border border-[var(--border-card)] bg-[var(--bg-card)] p-4"><LmsSkeleton lines={4} /></div>;
  if (query.error || !data) {
    return (
      <div className="rounded-lg border border-[var(--border-card)] bg-[var(--bg-card)] p-6 text-center">
        <p className="text-sm font-bold text-[var(--text-primary)]">Could not load this module quiz.</p>
        <div className="mt-3 flex justify-center"><LmsGhostButton onClick={() => query.refresh()}><RefreshCw size={11} /> Retry</LmsGhostButton></div>
      </div>
    );
  }
  const done = data.quiz.completed;

  return (
    <article key={moduleId} className="lms-stage overflow-hidden rounded-lg border border-[var(--border-card)] bg-[var(--bg-card)]">
      <div className="border-b border-[var(--border-card)] px-3 py-2.5">
        <p className="text-[10px] font-bold uppercase tracking-wide text-indigo-500">{data.section?.title}</p>
        <div className="mt-0.5 flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-1.5 text-base font-extrabold tracking-tight text-[var(--text-primary)]">
            <ListChecks size={15} /> {data.module.title} — Module quiz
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
        {data.module.description ? <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">{data.module.description}</p> : null}
      </div>
      <div className="px-4 py-4 sm:px-5">
        <LmsQuestionList
          questions={data.questions}
          onAnswered={() => { query.refresh(); onRefreshOutline(); }}
        />
      </div>
      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-card)] bg-[var(--bg-input)]/60 px-3 py-2">
        <LmsGhostButton onClick={onBack}><ArrowLeft size={11} /> Back to module</LmsGhostButton>
        {data.lastCardId ? (
          <LmsGhostButton onClick={() => onOpenCard(data.lastCardId)}>Last card <ArrowLeft size={11} className="rotate-180" /></LmsGhostButton>
        ) : null}
      </footer>
    </article>
  );
}
