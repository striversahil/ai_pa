"use client";

// LmsLearnTab.tsx — curriculum sidebar + card/quiz reader.
// Fills the full-screen LMS dialog: desktop is a two-pane workspace where the
// curriculum rail and reader scroll independently inside the modal body.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Menu } from 'lucide-react';
import { Drawer } from '@/components/ui';
import type { LmsOutline } from '@/lms/types';
import LmsCardStage from './LmsCardStage';
import LmsCurriculumRail from './LmsCurriculumRail';
import { LmsGhostButton } from './LmsBits';
import LmsQuizStage from './LmsQuizStage';

function firstCardId(outline: LmsOutline): string {
  for (const s of outline.sections) for (const m of s.modules) for (const c of m.chapters) {
    if (c.cards.length) return c.cards[0].id;
  }
  return '';
}
function findCard(outline: LmsOutline, id: string) {
  for (const s of outline.sections) for (const m of s.modules) for (const c of m.chapters) {
    const card = c.cards.find((k) => k.id === id);
    if (card) return { section: s, module: m, card };
  }
  return null;
}

export default function LmsLearnTab({ outline, focusCardId, onRefreshOutline }: {
  outline: LmsOutline; focusCardId: string; onRefreshOutline: () => void;
}) {
  const fallback = useMemo(() => outline.resumeCardId || outline.nextCardId || firstCardId(outline), [outline]);
  const [cardId, setCardId] = useState(focusCardId || fallback);
  const [quizModuleId, setQuizModuleId] = useState('');
  const [railOpen, setRailOpen] = useState(false);
  const readerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (focusCardId) { setCardId(focusCardId); setQuizModuleId(''); }
  }, [focusCardId]);

  useEffect(() => {
    const exists = outline.sections.some((s) => s.modules.some((m) => m.chapters.some((c) => c.cards.some((k) => k.id === cardId))));
    if (!exists && fallback) { setCardId(fallback); setQuizModuleId(''); }
  }, [outline, cardId, fallback]);

  useEffect(() => {
    readerRef.current?.scrollTo({ top: 0 });
  }, [cardId, quizModuleId]);

  if (!outline.version || !outline.sections.length) return null;

  const resumeId = outline.resumeCardId || outline.nextCardId;
  const resume = resumeId ? findCard(outline, resumeId) : null;

  function pickCard(id: string) { setCardId(id); setQuizModuleId(''); setRailOpen(false); }
  function pickQuiz(moduleId: string) { setQuizModuleId(moduleId); setRailOpen(false); }

  const rail = (
    <LmsCurriculumRail
      outline={outline}
      activeCardId={cardId}
      activeQuizModuleId={quizModuleId}
      onCard={pickCard}
      onQuiz={pickQuiz}
    />
  );

  const resumeStrip = resume && outline.stats ? (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-card)] bg-[var(--bg-card)] px-3 py-2">
      <div className="min-w-0">
        <p className="text-[10px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]">
          {resume.card.status === 'in_progress' ? 'Continue learning' : 'Up next'}
        </p>
        <p className="truncate text-xs font-bold text-[var(--text-primary)]">
          {resume.card.title}
          <span className="ml-1.5 font-normal text-[var(--text-tertiary)]">{resume.section.title} · {resume.module.title}</span>
        </p>
      </div>
      <LmsGhostButton onClick={() => pickCard(resume.card.id)}>
        {resume.card.status === 'in_progress' ? 'Continue' : 'Start'} <ArrowRight size={11} />
      </LmsGhostButton>
    </div>
  ) : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex shrink-0 items-center justify-between gap-2 lg:hidden">
        <button
          type="button" onClick={() => setRailOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-card)] bg-[var(--bg-card)] px-2.5 py-1.5 text-[11px] font-bold text-[var(--text-primary)]"
        >
          <Menu size={13} /> Curriculum
        </button>
        <span className="truncate text-[10px] font-semibold text-[var(--text-tertiary)]">{outline.version.title}</span>
      </div>

      <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] gap-3 lg:grid-cols-[320px_minmax(0,1fr)]">
        <aside className="lms-sidebar-pane hidden min-h-0 lg:block">
          <div className="flex h-full min-h-0 flex-col rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)] p-2.5">
            <p className="shrink-0 px-1.5 pb-2 text-[11px] font-extrabold uppercase tracking-[.12em] text-[var(--text-tertiary)]">Curriculum</p>
            <div className="lms-scroll min-h-0 flex-1 overflow-y-scroll overscroll-contain pr-1.5">{rail}</div>
          </div>
        </aside>

        <div ref={readerRef} className="lms-reader-pane lms-scroll min-h-0 min-w-0 space-y-2 overflow-y-scroll overscroll-contain pr-1">
          {resumeStrip}
          {quizModuleId ? (
            <LmsQuizStage
              key={quizModuleId}
              moduleId={quizModuleId}
              onBack={() => setQuizModuleId('')}
              onOpenCard={(id) => pickCard(id)}
              onRefreshOutline={onRefreshOutline}
            />
          ) : cardId ? (
            <LmsCardStage
              key={cardId}
              cardId={cardId}
              onOpenCard={(id) => { setCardId(id); setQuizModuleId(''); }}
              onOpenQuiz={(id) => setQuizModuleId(id)}
              onRefreshOutline={onRefreshOutline}
            />
          ) : (
            <div className="rounded-lg border border-[var(--border-card)] bg-[var(--bg-card)] p-6 text-center text-xs text-[var(--text-secondary)]">No cards yet.</div>
          )}
        </div>
      </div>

      {railOpen ? (
        <Drawer title="Curriculum" subtitle={outline.version.title} onClose={() => setRailOpen(false)} width="max-w-xs">
          {rail}
        </Drawer>
      ) : null}
    </div>
  );
}
