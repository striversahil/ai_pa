"use client";

// LmsProgressTab.tsx — personal learning progress report.
import React from 'react';
import { CheckCircle2, Circle, CircleDot } from 'lucide-react';
import type { LmsOutline } from '@/lms/types';
import { accentOf } from '@/lms/format';
import { LmsEmpty, LmsPill, LmsProgressRing, LmsStat } from './LmsBits';

export default function LmsProgressTab({ outline }: { outline: LmsOutline }) {
  if (!outline.version || !outline.stats) {
    return <LmsEmpty title="No progress yet" body="Your progress report appears once a curriculum is published and you start learning." />;
  }
  const stats = outline.stats;
  const remMinutes = outline.sections.reduce((sum, sec) => {
    let total = 0;
    // estimated minutes are card-level only on card payloads; derive from module estimates where available
    for (const mod of sec.modules) {
      if (!mod.totals.cards) continue;
      const remainingRatio = (mod.totals.cards - mod.totals.completedCards) / mod.totals.cards;
      total += Math.round((mod.estimatedMinutes || 0) * remainingRatio);
    }
    return sum + total;
  }, 0);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <LmsStat label="Overall progress" value={stats.percent} suffix="%" hint={`${stats.doneUnits}/${stats.totalUnits} required units`} accent="indigo" />
        <LmsStat label="Cards completed" value={stats.completedCards} hint={`of ${stats.totalCards} cards`} accent="violet" />
        <LmsStat label="Quiz accuracy" value={stats.quizAccuracy} suffix="%" hint={`${stats.gradableAnswered}/${stats.gradableQuestions} graded answers`} accent="amber" />
        <LmsStat label="Questions answered" value={stats.answeredQuestions} hint={`of ${stats.totalQuestions} total`} accent="emerald" />
      </div>

      <div className="lms-surface rounded-3xl p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-black tracking-tight">Learning journey</h3>
            <p className="mt-0.5 text-[11px] text-[var(--lms-muted)]">
              {outline.version.title}{remMinutes ? ` · about ${remMinutes} min of estimates remaining` : ''}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <LmsPill tone="good">{stats.streakDays} day streak</LmsPill>
            <LmsProgressRing value={stats.percent} size={58} stroke={6} accent="indigo" />
          </div>
        </div>
      </div>

      <div className="space-y-3">
        {outline.sections.map((sec, si) => {
          const a = accentOf(sec.accent);
          return (
            <section key={sec.id} className="lms-surface lms-enter overflow-hidden rounded-3xl" style={{ animationDelay: `${si * 50}ms` }}>
              <div className="flex flex-wrap items-center gap-3 border-b border-[var(--lms-line)] px-4 py-3 sm:px-5">
                <LmsProgressRing value={sec.totals.percent} size={52} stroke={6} accent={sec.accent} />
                <div className="min-w-0 flex-1">
                  <h4 className="text-base font-black tracking-tight" style={{ color: a.text }}>{sec.title}</h4>
                  <p className="text-[11px] text-[var(--lms-muted)]">
                    {sec.totals.completedCards}/{sec.totals.cards} cards · {sec.totals.doneUnits}/{sec.totals.totalUnits} required units
                  </p>
                </div>
                <span className="text-2xl font-black" style={{ color: a.text }}>{sec.totals.percent}%</span>
              </div>
              <div className="divide-y divide-[var(--lms-line)]">
                {sec.modules.map((mod) => (
                  <div key={mod.id} className="px-4 py-3 sm:px-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-extrabold">{mod.title}</p>
                        <p className="text-[11px] text-[var(--lms-muted)]">
                          {mod.totals.completedCards}/{mod.totals.cards} cards
                          {mod.quiz.questionCount ? ` · quiz ${mod.quiz.answeredCount}/${mod.quiz.questionCount} answered` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        {mod.quiz.requiredForCompletion ? (
                          <LmsPill tone={mod.quiz.completed ? 'good' : 'warn'}>{mod.quiz.completed ? 'Quiz done' : 'Quiz required'}</LmsPill>
                        ) : null}
                        <span className="text-xs font-black">{mod.totals.percent}%</span>
                      </div>
                    </div>
                    <div className="mt-2 h-2 overflow-hidden rounded-full bg-black/8 dark:bg-white/10">
                      <div className="h-full rounded-full transition-all duration-700" style={{ width: `${mod.totals.percent}%`, background: `linear-gradient(90deg, ${a.from}, ${a.to})` }} />
                    </div>
                    <div className="mt-3 grid gap-2 sm:grid-cols-2">
                      {mod.chapters.flatMap((ch) => ch.cards).map((card) => (
                        <div key={card.id} className="flex items-start gap-2 rounded-xl border border-[var(--lms-line)] bg-[var(--lms-bg-2)]/60 px-2.5 py-2">
                          {card.status === 'completed' ? <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-emerald-500" />
                            : card.status === 'in_progress' ? <CircleDot size={14} className="mt-0.5 shrink-0 text-[var(--lms-accent)]" />
                              : <Circle size={14} className="mt-0.5 shrink-0 opacity-35" />}
                          <div className="min-w-0">
                            <p className="text-[11.5px] font-bold leading-snug">{card.title}</p>
                            <p className="mt-0.5 text-[10px] text-[var(--lms-muted)]">
                              {card.status === 'completed' ? 'Completed' : card.status === 'in_progress' ? 'In progress' : 'Not started'}
                              {card.requiredQuestionCount ? ` · ${card.answeredRequiredCount}/${card.requiredQuestionCount} required Q` : ''}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
