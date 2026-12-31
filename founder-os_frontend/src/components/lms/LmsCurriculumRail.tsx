"use client";

// LmsCurriculumRail.tsx — compact sections → modules → chapters → cards.
import React from 'react';
import { CheckCircle2, Circle, CircleDot, ListChecks, PlayCircle } from 'lucide-react';
import type { LmsOutline, LmsOutlineCard } from '@/lms/types';
import { LmsBar } from './LmsBits';

function CardIcon({ status }: { status: LmsOutlineCard['status'] }) {
  if (status === 'completed') return <CheckCircle2 size={12} className="shrink-0 text-emerald-500" />;
  if (status === 'in_progress') return <CircleDot size={12} className="shrink-0 text-indigo-500" />;
  return <Circle size={12} className="shrink-0 opacity-35" />;
}

export default function LmsCurriculumRail({ outline, activeCardId, activeQuizModuleId, onCard, onQuiz }: {
  outline: LmsOutline;
  activeCardId: string;
  activeQuizModuleId: string;
  onCard: (id: string) => void;
  onQuiz: (moduleId: string) => void;
}) {
  return (
    <div className="space-y-3">
      {outline.sections.map((sec) => (
        <section key={sec.id} className="space-y-1.5">
          <div className="px-1">
            <p className="truncate text-[10px] font-extrabold uppercase tracking-wide text-indigo-500">{sec.title}</p>
            <p className="text-[10px] text-[var(--text-tertiary)]">{sec.totals.completedCards}/{sec.totals.cards} cards · {sec.totals.percent}%</p>
          </div>
          {sec.modules.map((mod) => (
            <div key={mod.id} className="rounded-md border border-[var(--border-card)] p-1.5">
              <div className="flex items-center justify-between gap-1.5 px-0.5">
                <p className="min-w-0 truncate text-[11px] font-bold text-[var(--text-primary)]">{mod.title}</p>
                <span className="shrink-0 text-[10px] tabular-nums text-[var(--text-tertiary)]">{mod.totals.percent}%</span>
              </div>
              <LmsBar value={mod.totals.percent} className="mt-1 h-1" />
              <div className="mt-1.5 space-y-0.5">
                {mod.chapters.map((ch) => (
                  <div key={ch.id}>
                    <p className="px-1 py-0.5 text-[9.5px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]">{ch.title}</p>
                    {ch.cards.map((card) => {
                      const active = activeCardId === card.id && !activeQuizModuleId;
                      return (
                        <button
                          key={card.id}
                          type="button"
                          onClick={() => onCard(card.id)}
                          className={`flex w-full items-start gap-1.5 rounded-md px-1.5 py-1 text-left text-[11px] leading-snug transition-colors ${
                            active ? 'bg-indigo-500/10 font-bold text-indigo-600 dark:text-indigo-300' : 'text-[var(--text-secondary)] hover:bg-[var(--bg-input)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          <span className="mt-0.5"><CardIcon status={card.status} /></span>
                          <span className="min-w-0 flex-1">{card.title}</span>
                        </button>
                      );
                    })}
                  </div>
                ))}
                {mod.quiz.questionCount > 0 ? (
                  <button
                    type="button"
                    onClick={() => onQuiz(mod.id)}
                    className={`mt-1 flex w-full items-center gap-1.5 rounded-md px-1.5 py-1 text-left text-[10.5px] font-semibold transition-colors ${
                      activeQuizModuleId === mod.id ? 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-300' : 'text-[var(--text-secondary)] hover:bg-[var(--bg-input)]'
                    }`}
                  >
                    {mod.quiz.completed ? <CheckCircle2 size={12} className="text-emerald-500" /> : mod.quiz.answeredCount ? <PlayCircle size={12} className="text-amber-500" /> : <ListChecks size={12} />}
                    <span className="flex-1">Quiz</span>
                    <span className="tabular-nums">{mod.quiz.answeredCount}/{mod.quiz.questionCount}</span>
                  </button>
                ) : null}
              </div>
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}
