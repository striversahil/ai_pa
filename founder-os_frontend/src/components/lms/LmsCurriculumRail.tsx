"use client";

// LmsCurriculumRail.tsx — curriculum tree: sections → modules → chapters → cards.
import React from 'react';
import { CheckCircle2, Circle, CircleDot, ListChecks, PlayCircle } from 'lucide-react';
import type { LmsOutline, LmsOutlineCard } from '@/lms/types';
import { accentOf } from '@/lms/format';
import { LmsBar } from './LmsBits';

function CardIcon({ status }: { status: LmsOutlineCard['status'] }) {
  if (status === 'completed') return <CheckCircle2 size={14} className="shrink-0 text-emerald-500" />;
  if (status === 'in_progress') return <CircleDot size={14} className="shrink-0 text-indigo-500" />;
  return <Circle size={14} className="shrink-0 opacity-30" />;
}

export default function LmsCurriculumRail({ outline, activeCardId, activeQuizModuleId, onCard, onQuiz }: {
  outline: LmsOutline;
  activeCardId: string;
  activeQuizModuleId: string;
  onCard: (id: string) => void;
  onQuiz: (moduleId: string) => void;
}) {
  return (
    <div className="space-y-4">
      {outline.sections.map((sec) => {
        const secAccent = accentOf(sec.accent);
        return (
          <section key={sec.id} className="space-y-2">
            <div className="flex items-end justify-between gap-2 px-1">
              <div className="min-w-0">
                <p className="truncate text-[11px] font-black uppercase tracking-[.12em]" style={{ color: secAccent.text }}>
                  {sec.title}
                </p>
                <p className="mt-0.5 text-[11px] text-[var(--text-tertiary)]">
                  {sec.totals.completedCards}/{sec.totals.cards} cards · {sec.totals.percent}%
                </p>
              </div>
              <span className="shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-extrabold tabular-nums" style={{ background: secAccent.soft, color: secAccent.text }}>
                {sec.totals.percent}%
              </span>
            </div>
            {sec.modules.map((mod) => (
              <div key={mod.id} className="overflow-hidden rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)]">
                <div className="border-b border-[var(--border-card)] px-3 py-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <p className="min-w-0 text-[13px] font-extrabold leading-snug text-[var(--text-primary)]">{mod.title}</p>
                    <span className="shrink-0 text-[11px] font-bold tabular-nums text-[var(--text-tertiary)]">{mod.totals.percent}%</span>
                  </div>
                  <LmsBar value={mod.totals.percent} className="mt-2 h-1.5" />
                  <p className="mt-1.5 text-[10.5px] text-[var(--text-tertiary)]">
                    {mod.chapters.length} chapter{mod.chapters.length === 1 ? '' : 's'} · {mod.totals.cards} card{mod.totals.cards === 1 ? '' : 's'}
                  </p>
                </div>
                <div className="space-y-2 px-2 py-2">
                  {mod.chapters.map((ch) => (
                    <div key={ch.id}>
                      <p className="px-1.5 pb-1 text-[10px] font-extrabold uppercase tracking-wide text-[var(--text-tertiary)]">{ch.title}</p>
                      <div className="space-y-0.5">
                        {ch.cards.map((card) => {
                          const active = activeCardId === card.id && !activeQuizModuleId;
                          return (
                            <button
                              key={card.id}
                              type="button"
                              onClick={() => onCard(card.id)}
                              className={`flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left text-[12.5px] font-medium leading-snug transition-colors ${
                                active
                                  ? 'bg-indigo-500/12 font-bold text-indigo-600 ring-1 ring-indigo-500/25 dark:text-indigo-300'
                                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-input)] hover:text-[var(--text-primary)]'
                              }`}
                            >
                              <span className="mt-0.5"><CardIcon status={card.status} /></span>
                              <span className="min-w-0 flex-1">{card.title}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                  {mod.quiz.questionCount > 0 ? (
                    <button
                      type="button"
                      onClick={() => onQuiz(mod.id)}
                      className={`flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-[12px] font-bold transition-colors ${
                        activeQuizModuleId === mod.id
                          ? 'bg-indigo-500/12 text-indigo-600 ring-1 ring-indigo-500/25 dark:text-indigo-300'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--bg-input)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {mod.quiz.completed ? <CheckCircle2 size={14} className="text-emerald-500" />
                        : mod.quiz.answeredCount ? <PlayCircle size={14} className="text-amber-500" />
                          : <ListChecks size={14} />}
                      <span className="flex-1">Module quiz</span>
                      <span className="text-[11px] tabular-nums text-[var(--text-tertiary)]">{mod.quiz.answeredCount}/{mod.quiz.questionCount}</span>
                    </button>
                  ) : null}
                </div>
              </div>
            ))}
          </section>
        );
      })}
    </div>
  );
}
