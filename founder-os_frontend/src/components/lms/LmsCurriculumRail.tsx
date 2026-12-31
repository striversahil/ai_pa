"use client";

// LmsCurriculumRail.tsx — sections → modules → chapters → cards + module quiz.
import React from 'react';
import { CheckCircle2, Circle, CircleDot, ListChecks, PlayCircle } from 'lucide-react';
import type { LmsOutline, LmsOutlineCard } from '@/lms/types';
import { accentOf } from '@/lms/format';
import { LmsProgressRing } from './LmsBits';

function CardIcon({ status }: { status: LmsOutlineCard['status'] }) {
  if (status === 'completed') return <CheckCircle2 size={14} className="shrink-0 text-emerald-500" />;
  if (status === 'in_progress') return <CircleDot size={14} className="shrink-0 text-[var(--lms-accent)]" />;
  return <Circle size={14} className="shrink-0 opacity-40" />;
}

export default function LmsCurriculumRail({ outline, activeCardId, activeQuizModuleId, onCard, onQuiz }: {
  outline: LmsOutline;
  activeCardId: string;
  activeQuizModuleId: string;
  onCard: (id: string) => void;
  onQuiz: (moduleId: string) => void;
}) {
  if (!outline.sections.length) {
    return <p className="p-4 text-xs text-[var(--lms-muted)]">No curriculum yet.</p>;
  }
  return (
    <div className="lms-scroll max-h-[76vh] space-y-4 overflow-y-auto pr-1">
      {outline.sections.map((sec) => {
        const accent = accentOf(sec.accent);
        return (
          <section key={sec.id} className="space-y-2">
            <div className="flex items-center gap-2.5 px-1">
              <LmsProgressRing value={sec.totals.percent} size={38} stroke={4} accent={sec.accent} />
              <div className="min-w-0">
                <p className="truncate text-[11px] font-black uppercase tracking-[.12em]" style={{ color: accent.text }}>{sec.title}</p>
                <p className="text-[10px] text-[var(--lms-muted)]">{sec.totals.completedCards}/{sec.totals.cards} cards</p>
              </div>
            </div>
            {sec.modules.map((mod) => (
              <div key={mod.id} className="rounded-2xl border border-[var(--lms-line)] bg-[var(--lms-bg-2)]/70 p-2">
                <div className="mb-1.5 flex items-center justify-between gap-2 px-1">
                  <p className="min-w-0 truncate text-xs font-extrabold">{mod.title}</p>
                  <span className="shrink-0 text-[10px] font-bold text-[var(--lms-muted)]">{mod.totals.percent}%</span>
                </div>
                <div className="mb-2 h-1.5 overflow-hidden rounded-full bg-black/8 dark:bg-white/10">
                  <div className="h-full rounded-full transition-all duration-700" style={{ width: `${mod.totals.percent}%`, background: `linear-gradient(90deg, ${accent.from}, ${accent.to})` }} />
                </div>
                {mod.chapters.map((ch) => (
                  <div key={ch.id} className="mb-2 last:mb-0">
                    <p className="px-1 pb-1 text-[10px] font-bold uppercase tracking-wide text-[var(--lms-muted)]">{ch.title}</p>
                    <div className="space-y-0.5">
                      {ch.cards.map((card) => {
                        const active = activeCardId === card.id && !activeQuizModuleId;
                        return (
                          <button
                            key={card.id}
                            type="button"
                            onClick={() => onCard(card.id)}
                            className={`flex w-full items-start gap-2 rounded-xl px-2 py-1.5 text-left text-[11.5px] font-semibold leading-snug transition-colors ${
                              active ? 'bg-[var(--lms-surface-solid)] text-[var(--lms-ink)] shadow-sm ring-1 ring-[var(--lms-accent)]/35' : 'text-[var(--lms-muted)] hover:bg-black/5 hover:text-[var(--lms-ink)] dark:hover:bg-white/5'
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
                    className={`mt-1 flex w-full items-center gap-2 rounded-xl px-2 py-2 text-left text-[11px] font-bold transition-colors ${
                      activeQuizModuleId === mod.id ? 'bg-[var(--lms-surface-solid)] shadow-sm ring-1 ring-[var(--lms-accent)]/35' : 'text-[var(--lms-muted)] hover:bg-black/5 dark:hover:bg-white/5'
                    }`}
                  >
                    {mod.quiz.completed ? <CheckCircle2 size={14} className="text-emerald-500" /> : mod.quiz.answeredCount ? <PlayCircle size={14} className="text-amber-500" /> : <ListChecks size={14} />}
                    <span className="flex-1">Module quiz</span>
                    <span>{mod.quiz.answeredCount}/{mod.quiz.questionCount}</span>
                  </button>
                ) : null}
              </div>
            ))}
          </section>
        );
      })}
    </div>
  );
}
