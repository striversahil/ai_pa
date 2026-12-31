"use client";

// LmsOverviewTab.tsx — Academy landing: continue learning, stats, path.
import React from 'react';
import { ArrowRight, BookOpen, Sparkles, Trophy } from 'lucide-react';
import type { LmsOutline } from '@/lms/types';
import { accentOf } from '@/lms/format';
import { LmsEmpty, LmsPill, LmsProgressRing, LmsPrimaryButton, LmsStat } from './LmsBits';

function findCard(outline: LmsOutline, cardId: string) {
  for (const s of outline.sections) for (const m of s.modules) for (const c of m.chapters) {
    const card = c.cards.find((k) => k.id === cardId);
    if (card) return { section: s, module: m, chapter: c, card };
  }
  return null;
}

function firstCardOfSection(sec: LmsOutline['sections'][number]): string {
  for (const m of sec.modules) for (const c of m.chapters) {
    const next = c.cards.find((k) => k.status !== 'completed') || c.cards[0];
    if (next) return next.id;
  }
  return '';
}

export default function LmsOverviewTab({ outline, onOpenCard, onOpenTab, isRoot, onOpenImport }: {
  outline: LmsOutline;
  onOpenCard: (id: string) => void;
  onOpenTab: (tab: 'leaderboard' | 'progress') => void;
  isRoot: boolean;
  onOpenImport: () => void;
}) {
  if (!outline.version || !outline.stats) {
    return (
      <LmsEmpty
        title="The academy is ready for its first curriculum"
        body={isRoot ? 'Import a JSON course to publish modules, chapters, cards and questionnaires.' : 'Your admin has not published a learning curriculum yet. Check back soon.'}
        action={isRoot ? <LmsPrimaryButton onClick={onOpenImport}><Sparkles size={13} /> Import JSON</LmsPrimaryButton> : undefined}
      />
    );
  }
  const stats = outline.stats;
  const resumeId = outline.resumeCardId || outline.nextCardId;
  const resume = resumeId ? findCard(outline, resumeId) : null;
  const accent = accentOf(resume?.section.accent);

  return (
    <div className="space-y-4">
      <section className="lms-enter relative overflow-hidden rounded-3xl border border-[var(--lms-line)] p-5 sm:p-7"
        style={{ background: `linear-gradient(135deg, ${accent.soft}, transparent 58%), var(--lms-surface)` }}>
        <div className="relative grid gap-5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 text-[11px] font-black uppercase tracking-[.18em]" style={{ color: accent.text }}>
              <BookOpen size={13} /> Sales Academy
            </p>
            <h2 className="mt-2 max-w-2xl text-2xl font-black leading-tight tracking-[-.03em] sm:text-4xl">{outline.version.title}</h2>
            {outline.version.description ? <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[var(--lms-muted)]">{outline.version.description}</p> : null}

            {resume ? (
              <div className="mt-5 max-w-xl rounded-2xl border border-[var(--lms-line)] bg-[var(--lms-bg-2)]/80 p-3.5">
                <p className="text-[10px] font-extrabold uppercase tracking-[.14em] text-[var(--lms-muted)]">
                  {resume.card.status === 'in_progress' ? 'Continue where you left off' : 'Up next'}
                </p>
                <p className="mt-1 text-sm font-black">{resume.card.title}</p>
                <p className="mt-0.5 text-[11px] text-[var(--lms-muted)]">{resume.section.title} · {resume.module.title}</p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <LmsPrimaryButton onClick={() => onOpenCard(resume.card.id)}>
                    {resume.card.status === 'in_progress' ? 'Continue learning' : 'Start learning'} <ArrowRight size={13} />
                  </LmsPrimaryButton>
                  <span className="text-[11px] text-[var(--lms-muted)]">{outline.version.counts.cards} cards · {outline.version.counts.modules} modules</span>
                </div>
              </div>
            ) : (
              <div className="mt-5 inline-flex items-center gap-2 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm font-extrabold text-emerald-700 dark:text-emerald-200">
                <Sparkles size={16} /> Every card is complete — revisit any section anytime.
              </div>
            )}
          </div>
          <div className="flex items-center justify-center">
            <div className="rounded-[28px] border border-[var(--lms-line)] bg-[var(--lms-bg-2)]/75 p-4">
              <LmsProgressRing value={stats.percent} size={116} stroke={9} accent={resume?.section.accent} label={`${stats.percent}% course complete`} />
              <p className="mt-2 text-center text-[11px] font-extrabold text-[var(--lms-muted)]">{stats.doneUnits}/{stats.totalUnits} units complete</p>
            </div>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <LmsStat label="Completed cards" value={stats.completedCards} hint={`of ${stats.totalCards} cards`} accent="indigo" />
        <LmsStat label="Overall progress" value={stats.percent} suffix="%" hint="required units" accent="violet" />
        <LmsStat label="Current streak" value={stats.streakDays} suffix={stats.streakDays === 1 ? ' day' : ' days'} hint="consecutive completion days" accent="emerald" />
        <LmsStat label="Quiz accuracy" value={stats.quizAccuracy} suffix="%" hint={`${stats.gradableAnswered} graded answers`} accent="amber" />
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-black tracking-tight">Learning path</h3>
            <button type="button" onClick={() => onOpenTab('progress')} className="text-[11px] font-bold text-[var(--lms-accent)] hover:underline">View detailed progress</button>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            {outline.sections.map((sec, i) => {
              const a = accentOf(sec.accent);
              return (
                <button
                  key={sec.id} type="button" onClick={() => { const id = firstCardOfSection(sec); if (id) onOpenCard(id); }}
                  className="lms-card lms-stagger lms-surface rounded-3xl p-4 text-left"
                  style={{ '--lms-i': i, borderTop: `3px solid ${a.from}` } as React.CSSProperties}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[10px] font-black uppercase tracking-[.14em]" style={{ color: a.text }}>Section {String(i + 1).padStart(2, '0')}</p>
                      <h4 className="mt-1 text-base font-black leading-tight">{sec.title}</h4>
                    </div>
                    <LmsProgressRing value={sec.totals.percent} size={46} stroke={5} accent={sec.accent} />
                  </div>
                  {sec.description ? <p className="mt-2 line-clamp-2 text-xs text-[var(--lms-muted)]">{sec.description}</p> : null}
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <LmsPill>{sec.modules.length} module{sec.modules.length === 1 ? '' : 's'}</LmsPill>
                    <LmsPill>{sec.totals.completedCards}/{sec.totals.cards} cards</LmsPill>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {sec.modules.slice(0, 4).map((m) => (
                      <span key={m.id} className="max-w-full truncate rounded-lg bg-black/5 px-2 py-0.5 text-[10px] font-bold text-[var(--lms-muted)] dark:bg-white/10">{m.title}</span>
                    ))}
                    {sec.modules.length > 4 ? <span className="text-[10px] font-bold text-[var(--lms-muted)]">+{sec.modules.length - 4} more</span> : null}
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        <aside className="space-y-3">
          <div className="lms-surface lms-card rounded-3xl p-4">
            <div className="flex items-center gap-2">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/15 text-amber-500"><Trophy size={17} /></span>
              <div>
                <p className="text-xs font-black">Learning leaderboard</p>
                <p className="text-[10px] text-[var(--lms-muted)]">See where the team stands</p>
              </div>
            </div>
            <LmsPrimaryButton onClick={() => onOpenTab('leaderboard')} className="mt-3 w-full">Open leaderboard <ArrowRight size={13} /></LmsPrimaryButton>
          </div>
          <div className="lms-surface rounded-3xl p-4">
            <p className="text-xs font-black">This curriculum</p>
            <dl className="mt-2 space-y-1.5 text-[11px]">
              {[
                ['Sections', outline.version.counts.sections], ['Modules', outline.version.counts.modules],
                ['Chapters', outline.version.counts.chapters], ['Cards', outline.version.counts.cards],
                ['Questions', outline.version.counts.questions],
              ].map(([label, value]) => (
                <div key={String(label)} className="flex items-center justify-between gap-2">
                  <dt className="text-[var(--lms-muted)]">{label}</dt><dd className="font-black">{value}</dd>
                </div>
              ))}
            </dl>
          </div>
        </aside>
      </div>
    </div>
  );
}
