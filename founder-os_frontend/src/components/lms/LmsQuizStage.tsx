"use client";

// LmsQuizStage.tsx — module-level quiz reader + score.
import React, { useState } from 'react';
import { ArrowLeft, CheckCircle2, ListChecks, RefreshCw } from 'lucide-react';
import { useLmsModuleQuiz } from '@/lms/hooks';
import { accentOf } from '@/lms/format';
import { LmsGhostButton, LmsPill, LmsSkeleton } from './LmsBits';
import LmsCelebration from './LmsCelebration';
import LmsQuestionList from './LmsQuestionList';

export default function LmsQuizStage({ moduleId, onBack, onOpenCard, onRefreshOutline }: {
  moduleId: string;
  onBack: () => void;
  onOpenCard: (cardId: string) => void;
  onRefreshOutline: () => void;
}) {
  const query = useLmsModuleQuiz(moduleId);
  const data = query.data ?? null;
  const [celebrate, setCelebrate] = useState(false);
  const answeredIds = new Set((data?.questions ?? []).filter((q) => !!q.feedback).map((q) => q.id));

  if (query.loading && !data) return <div className="lms-surface rounded-3xl p-6"><LmsSkeleton lines={5} /></div>;
  if (query.error || !data) {
    return (
      <div className="lms-surface rounded-3xl p-6 text-center">
        <p className="text-sm font-bold">Could not load this module quiz.</p>
        <div className="mt-3 flex justify-center"><LmsGhostButton onClick={() => query.refresh()}><RefreshCw size={12} /> Retry</LmsGhostButton></div>
      </div>
    );
  }
  const accent = accentOf(data.section?.accent);
  const done = data.quiz.completed;

  return (
    <article key={moduleId} className="lms-stage-next lms-surface overflow-hidden rounded-3xl">
      <div className="border-b border-[var(--lms-line)] px-4 py-3 sm:px-6">
        <p className="text-[10px] font-black uppercase tracking-[.16em]" style={{ color: accent.text }}>{data.section?.title}</p>
        <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-xl font-black tracking-tight sm:text-2xl">
            <ListChecks size={20} /> {data.module.title} — Module quiz
          </h2>
          <div className="flex flex-wrap items-center gap-1.5">
            <LmsPill tone={data.quiz.requiredForCompletion ? 'info' : 'neutral'}>
              {data.quiz.requiredForCompletion ? 'Required for completion' : 'Optional practice'}
            </LmsPill>
            <LmsPill tone={done ? 'good' : 'warn'}>
              {done ? <CheckCircle2 size={11} /> : null} {data.quiz.answeredCount}/{data.quiz.questionCount} answered
            </LmsPill>
          </div>
        </div>
        {data.module.description ? <p className="mt-1 text-xs text-[var(--lms-muted)]">{data.module.description}</p> : null}
      </div>
      <div className="space-y-4 px-4 py-5 sm:px-6">
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-2xl border border-[var(--lms-line)] bg-[var(--lms-bg-2)] p-3">
            <p className="text-[10px] font-extrabold uppercase tracking-wide text-[var(--lms-muted)]">Quiz score</p>
            <p className="mt-0.5 text-2xl font-black" style={{ color: accent.text }}>{data.quiz.scorePct}%</p>
          </div>
          <div className="rounded-2xl border border-[var(--lms-line)] bg-[var(--lms-bg-2)] p-3">
            <p className="text-[10px] font-extrabold uppercase tracking-wide text-[var(--lms-muted)]">Status</p>
            <p className="mt-0.5 text-sm font-black">{done ? 'All questions answered' : 'In progress'}</p>
          </div>
        </div>

        {celebrate ? (
          <LmsCelebration show title="Module quiz submitted" body="Your answers and score have been saved." onClose={() => setCelebrate(false)} />
        ) : null}

        <LmsQuestionList
          questions={data.questions}
          onAnswered={() => {
            const before = answeredIds.size;
            query.refresh();
            onRefreshOutline();
            if (data.questions.length && before + 1 >= data.questions.length) setCelebrate(true);
          }}
        />
      </div>
      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--lms-line)] bg-[var(--lms-bg-2)]/60 px-4 py-3 sm:px-6">
        <LmsGhostButton onClick={onBack}><ArrowLeft size={13} /> Back to module</LmsGhostButton>
        {data.lastCardId ? (
          <LmsGhostButton onClick={() => onOpenCard(data.lastCardId)}>Last card <ArrowLeft size={13} className="rotate-180" /></LmsGhostButton>
        ) : null}
      </footer>
    </article>
  );
}
