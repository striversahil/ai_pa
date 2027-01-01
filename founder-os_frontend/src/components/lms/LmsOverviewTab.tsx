"use client";

// LmsOverviewTab.tsx — Sales Academy landing: continue learning, progress stats and path.
import React from 'react';
import { ArrowRight, BookOpen, Layers, Sparkles, Trophy } from 'lucide-react';
import type { LmsOutline } from '@/lms/types';
import { accentOf, fmtMinutes } from '@/lms/format';
import { LmsBar, LmsGhostButton, LmsPill, LmsPrimaryButton, LmsProgressRing, LmsStat } from './LmsBits';

function findCard(outline: LmsOutline, cardId: string) {
  for (const s of outline.sections) for (const m of s.modules) for (const c of m.chapters) {
    const card = c.cards.find((k) => k.id === cardId);
    if (card) return { section: s, module: m, chapter: c, card };
  }
  return null;
}

export default function LmsOverviewTab({ outline, onOpenCard, onOpenLearn, onOpenProgress }: {
  outline: LmsOutline;
  onOpenCard: (cardId: string) => void;
  onOpenLearn: () => void;
  onOpenProgress: () => void;
}) {
  if (!outline.version || !outline.stats) return null;
  const stats = outline.stats;
  const resumeId = outline.resumeCardId || outline.nextCardId;
  const resume = resumeId ? findCard(outline, resumeId) : null;
  const accent = accentOf(resume?.section.accent);
  const totalModules = outline.sections.reduce((n, s) => n + s.modules.length, 0);

  return (
    <div className="space-y-3 sm:space-y-4">
      <section
        className="relative overflow-hidden rounded-2xl border border-[var(--border-card)] p-5 sm:p-6"
        style={{ background: `linear-gradient(135deg, ${accent.soft}, transparent 60%), var(--bg-card)` }}
      >
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 text-[10.5px] font-black uppercase tracking-[.16em] text-indigo-500">
              <BookOpen size={13} /> Sales Academy
            </p>
            <h2 className="mt-2 max-w-2xl text-2xl font-black leading-tight tracking-[-.03em] text-[var(--text-primary)] sm:text-3xl">
              {outline.version.title}
            </h2>
            {outline.version.description ? (
              <p className="mt-2 max-w-2xl text-[13px] leading-relaxed text-[var(--text-secondary)]">{outline.version.description}</p>
            ) : null}

            {resume ? (
              <div className="mt-4 max-w-xl rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)]/80 p-3.5">
                <p className="text-[10px] font-extrabold uppercase tracking-[.14em] text-[var(--text-tertiary)]">
                  {resume.card.status === 'in_progress' ? 'Continue where you left off' : 'Up next'}
                </p>
                <p className="mt-1 text-sm font-black text-[var(--text-primary)]">{resume.card.title}</p>
                <p className="mt-0.5 text-[11px] text-[var(--text-tertiary)]">
                  {resume.section.title} · {resume.module.title}
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <LmsPrimaryButton onClick={() => onOpenCard(resume.card.id)}>
                    {resume.card.status === 'in_progress' ? 'Continue learning' : 'Start learning'} <ArrowRight size={12} />
                  </LmsPrimaryButton>
                  <span className="text-[11px] text-[var(--text-tertiary)]">
                    {outline.version.counts.cards} cards · {outline.version.counts.modules} modules
                  </span>
                </div>
              </div>
            ) : (
              <div className="mt-4 inline-flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs font-extrabold text-emerald-700 dark:text-emerald-300">
                <Sparkles size={15} /> Every card is complete — revisit any module anytime.
              </div>
            )}
          </div>
          <div className="flex items-center justify-center">
            <div className="rounded-2xl border border-[var(--border-card)] bg-[var(--bg-card)]/75 p-4">
              <LmsProgressRing value={stats.percent} size={124} stroke={10} accent={resume?.section.accent} label="course complete" />
              <p className="mt-2 text-center text-[11px] font-extrabold text-[var(--text-secondary)]">
                {stats.doneUnits}/{stats.totalUnits} units complete
              </p>
            </div>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <LmsStat label="Completed cards" value={stats.completedCards} hint={`of ${stats.totalCards} cards`} />
        <LmsStat label="Overall progress" value={stats.percent} suffix="%" hint="required units" />
        <LmsStat label="Current streak" value={stats.streakDays} suffix={stats.streakDays === 1 ? ' day' : ' days'} hint="consecutive completion days" />
        <LmsStat label="Quiz accuracy" value={stats.quizAccuracy} suffix="%" hint={`${stats.gradableAnswered} graded answers`} />
      </div>

      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_280px]">
        <section className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-black tracking-tight text-[var(--text-primary)]">Learning path</h3>
            <button type="button" onClick={onOpenProgress} className="text-[11px] font-bold text-indigo-500 hover:underline">
              View detailed progress
            </button>
          </div>
          <div className="grid gap-2.5 md:grid-cols-2">
            {outline.sections.map((sec) => {
              const secAccent = accentOf(sec.accent);
              return (
                <article key={sec.id} className="rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)] p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[10px] font-extrabold uppercase tracking-wide" style={{ color: secAccent.text }}>{sec.title}</p>
                      <p className="mt-0.5 line-clamp-2 text-xs font-bold text-[var(--text-primary)]">{sec.description || `${sec.modules.length} module${sec.modules.length === 1 ? '' : 's'}`}</p>
                    </div>
                    <span className="shrink-0 rounded-md bg-[var(--bg-input)] px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-[var(--text-secondary)]">{sec.totals.percent}%</span>
                  </div>
                  <LmsBar value={sec.totals.percent} className="mt-2" />
                  <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px] text-[var(--text-tertiary)]">
                    <span>{sec.modules.length} module{sec.modules.length === 1 ? '' : 's'}</span>
                    <span>·</span>
                    <span>{sec.totals.completedCards}/{sec.totals.cards} cards</span>
                    {sec.estimatedMinutes ? <><span>·</span><span>{fmtMinutes(sec.estimatedMinutes)}</span></> : null}
                  </div>
                  <div className="mt-2 space-y-1">
                    {sec.modules.slice(0, 4).map((mod) => (
                      <div key={mod.id} className="flex items-center justify-between gap-2 text-[10.5px]">
                        <span className="truncate font-semibold text-[var(--text-secondary)]">{mod.title}</span>
                        <span className="shrink-0 tabular-nums text-[var(--text-tertiary)]">{mod.totals.percent}%</span>
                      </div>
                    ))}
                    {sec.modules.length > 4 ? <p className="text-[10px] text-[var(--text-tertiary)]">+{sec.modules.length - 4} more modules</p> : null}
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        <aside className="space-y-2.5">
          <article className="rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)] p-3.5">
            <p className="flex items-center gap-1.5 text-xs font-black text-[var(--text-primary)]"><Layers size={14} className="text-indigo-500" /> Academy at a glance</p>
            <dl className="mt-3 grid grid-cols-2 gap-2 text-center">
              <div className="rounded-lg bg-[var(--bg-input)] p-2">
                <dt className="text-[9.5px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]">Modules</dt>
                <dd className="text-lg font-black tabular-nums text-[var(--text-primary)]">{totalModules}</dd>
              </div>
              <div className="rounded-lg bg-[var(--bg-input)] p-2">
                <dt className="text-[9.5px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]">Chapters</dt>
                <dd className="text-lg font-black tabular-nums text-[var(--text-primary)]">{outline.version.counts.chapters}</dd>
              </div>
              <div className="rounded-lg bg-[var(--bg-input)] p-2">
                <dt className="text-[9.5px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]">Cards</dt>
                <dd className="text-lg font-black tabular-nums text-[var(--text-primary)]">{outline.version.counts.cards}</dd>
              </div>
              <div className="rounded-lg bg-[var(--bg-input)] p-2">
                <dt className="text-[9.5px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]">Questions</dt>
                <dd className="text-lg font-black tabular-nums text-[var(--text-primary)]">{outline.version.counts.questions}</dd>
              </div>
            </dl>
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              <LmsPill tone={stats.completedCards === stats.totalCards ? 'good' : 'info'}>
                {stats.completedCards === stats.totalCards ? 'Completed' : 'In progress'}
              </LmsPill>
              <LmsPill>{stats.answeredQuestions}/{stats.totalQuestions} answered</LmsPill>
            </div>
            <div className="mt-3 flex flex-col gap-1.5">
              <LmsGhostButton onClick={onOpenLearn} className="w-full justify-center"><BookOpen size={12} /> Open curriculum</LmsGhostButton>
              <LmsGhostButton onClick={onOpenProgress} className="w-full justify-center"><Trophy size={12} /> My progress report</LmsGhostButton>
            </div>
          </article>
          <article className="rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)] p-3.5">
            <p className="text-[10px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]">Current version</p>
            <p className="mt-1 truncate text-xs font-bold text-[var(--text-primary)]">{outline.version.title}</p>
            <p className="mt-0.5 text-[10px] text-[var(--text-tertiary)]">
              Published {outline.version.activatedAt ? new Date(outline.version.activatedAt).toLocaleDateString('en-IN', { dateStyle: 'medium' }) : 'recently'}
            </p>
          </article>
        </aside>
      </div>
    </div>
  );
}
