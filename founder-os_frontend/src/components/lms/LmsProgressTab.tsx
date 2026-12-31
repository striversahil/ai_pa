"use client";

// LmsProgressTab.tsx — compact personal progress report with expandable modules.
import React from 'react';
import { CheckCircle2, Circle, CircleDot } from 'lucide-react';
import type { LmsOutline } from '@/lms/types';
import { LmsBar, LmsEmpty, LmsPill, LmsStat } from './LmsBits';

export default function LmsProgressTab({ outline }: { outline: LmsOutline }) {
  if (!outline.version || !outline.stats) {
    return <LmsEmpty title="No progress yet" body="Your progress report appears once a curriculum is published and you start learning." />;
  }
  const stats = outline.stats;

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <LmsStat label="Overall" value={stats.percent} suffix="%" hint={`${stats.doneUnits}/${stats.totalUnits} required units`} />
        <LmsStat label="Cards done" value={stats.completedCards} hint={`of ${stats.totalCards}`} />
        <LmsStat label="Quiz accuracy" value={stats.quizAccuracy} suffix="%" hint={`${stats.gradableAnswered} graded answers`} />
        <LmsStat label="Streak" value={stats.streakDays} suffix={stats.streakDays === 1 ? ' day' : ' days'} hint={`${stats.answeredQuestions}/${stats.totalQuestions} questions answered`} />
      </div>

      <div className="overflow-hidden rounded-lg border border-[var(--border-card)] bg-[var(--bg-card)]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-card)] px-3 py-2">
          <div>
            <p className="text-xs font-bold text-[var(--text-primary)]">{outline.version.title}</p>
            <p className="text-[10px] text-[var(--text-tertiary)]">Expand a module to see card-level progress.</p>
          </div>
          <div className="flex items-center gap-2">
            <LmsBar value={stats.percent} className="w-24" />
            <span className="text-xs font-extrabold tabular-nums text-[var(--text-primary)]">{stats.percent}%</span>
          </div>
        </div>

        <div className="divide-y divide-[var(--border-card)]">
          {outline.sections.map((sec) => (
            <section key={sec.id}>
              <div className="flex items-center justify-between gap-2 bg-[var(--bg-input)]/50 px-3 py-1.5">
                <p className="text-[11px] font-extrabold uppercase tracking-wide text-indigo-500">{sec.title}</p>
                <p className="text-[10px] text-[var(--text-tertiary)]">{sec.totals.completedCards}/{sec.totals.cards} cards · {sec.totals.percent}%</p>
              </div>
              {sec.modules.map((mod) => (
                <details key={mod.id} className="group border-t border-[var(--border-card)] first:border-t-0">
                  <summary className="flex cursor-pointer list-none items-center gap-3 px-3 py-2.5 hover:bg-[var(--bg-input)]/40 [&::-webkit-details-marker]:hidden">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-bold text-[var(--text-primary)]">{mod.title}</span>
                      <span className="mt-0.5 block text-[10px] text-[var(--text-tertiary)]">
                        {mod.totals.completedCards}/{mod.totals.cards} cards
                        {mod.quiz.questionCount ? ` · quiz ${mod.quiz.answeredCount}/${mod.quiz.questionCount}` : ''}
                      </span>
                    </span>
                    {mod.quiz.requiredForCompletion ? (
                      <LmsPill tone={mod.quiz.completed ? 'good' : 'warn'}>{mod.quiz.completed ? 'Quiz done' : 'Quiz required'}</LmsPill>
                    ) : null}
                    <LmsBar value={mod.totals.percent} className="hidden w-24 sm:block" />
                    <span className="w-9 shrink-0 text-right text-[11px] font-extrabold tabular-nums text-[var(--text-primary)]">{mod.totals.percent}%</span>
                  </summary>
                  <div className="border-t border-[var(--border-card)] bg-[var(--bg-input)]/25 px-3 py-1.5">
                    {mod.chapters.flatMap((ch) => ch.cards).map((card) => (
                      <div key={card.id} className="flex items-start gap-2 py-1.5">
                        {card.status === 'completed' ? <CheckCircle2 size={12} className="mt-0.5 shrink-0 text-emerald-500" />
                          : card.status === 'in_progress' ? <CircleDot size={12} className="mt-0.5 shrink-0 text-indigo-500" />
                            : <Circle size={12} className="mt-0.5 shrink-0 opacity-35" />}
                        <span className="min-w-0 flex-1 text-[11px] text-[var(--text-primary)]">{card.title}</span>
                        <span className="shrink-0 text-[10px] text-[var(--text-tertiary)]">
                          {card.status === 'completed' ? 'Done' : card.status === 'in_progress' ? 'In progress' : 'Not started'}
                          {card.requiredQuestionCount ? ` · ${card.answeredRequiredCount}/${card.requiredQuestionCount} Q` : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                </details>
              ))}
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
