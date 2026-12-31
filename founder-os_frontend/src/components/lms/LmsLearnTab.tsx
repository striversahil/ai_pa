"use client";

// LmsLearnTab.tsx — curriculum rail + card/quiz stage.
import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen, Menu } from 'lucide-react';
import { Drawer } from '@/components/ui';
import type { LmsOutline } from '@/lms/types';
import LmsCardStage from './LmsCardStage';
import LmsCurriculumRail from './LmsCurriculumRail';
import LmsQuizStage from './LmsQuizStage';

function firstCardId(outline: LmsOutline): string {
  for (const s of outline.sections) for (const m of s.modules) for (const c of m.chapters) {
    if (c.cards.length) return c.cards[0].id;
  }
  return '';
}

export default function LmsLearnTab({ outline, focusCardId, onRefreshOutline }: {
  outline: LmsOutline; focusCardId: string; onRefreshOutline: () => void;
}) {
  const fallback = useMemo(() => outline.resumeCardId || outline.nextCardId || firstCardId(outline), [outline]);
  const [cardId, setCardId] = useState(focusCardId || fallback);
  const [quizModuleId, setQuizModuleId] = useState('');
  const [railOpen, setRailOpen] = useState(false);

  useEffect(() => {
    if (focusCardId) { setCardId(focusCardId); setQuizModuleId(''); }
  }, [focusCardId]);

  useEffect(() => {
    const exists = outline.sections.some((s) => s.modules.some((m) => m.chapters.some((c) => c.cards.some((k) => k.id === cardId))));
    if (!exists && fallback) { setCardId(fallback); setQuizModuleId(''); }
  }, [outline, cardId, fallback]);

  if (!outline.version || !outline.sections.length) return null;

  function pickCard(id: string) {
    setCardId(id);
    setQuizModuleId('');
    setRailOpen(false);
  }
  function pickQuiz(moduleId: string) {
    setQuizModuleId(moduleId);
    setRailOpen(false);
  }

  const rail = (
    <LmsCurriculumRail
      outline={outline}
      activeCardId={cardId}
      activeQuizModuleId={quizModuleId}
      onCard={pickCard}
      onQuiz={pickQuiz}
    />
  );

  return (
    <div className="grid gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
      <aside className="lms-surface hidden rounded-3xl p-3 lg:block">
        <div className="mb-2 flex items-center gap-2 px-1">
          <BookOpen size={14} className="text-[var(--lms-accent)]" />
          <h3 className="text-xs font-black uppercase tracking-[.12em] text-[var(--lms-muted)]">Curriculum</h3>
        </div>
        {rail}
      </aside>

      <div className="min-w-0 space-y-3">
        <div className="flex items-center justify-between gap-2 lg:hidden">
          <button
            type="button" onClick={() => setRailOpen(true)}
            className="inline-flex items-center gap-2 rounded-xl border border-[var(--lms-line)] bg-[var(--lms-surface)] px-3 py-2 text-xs font-extrabold"
          >
            <Menu size={14} /> Curriculum
          </button>
          <span className="truncate text-[11px] font-semibold text-[var(--lms-muted)]">{outline.version.title}</span>
        </div>

        {quizModuleId ? (
          <LmsQuizStage
            key={quizModuleId}
            moduleId={quizModuleId}
            onBack={() => setQuizModuleId('')}
            onOpenCard={(id) => { pickCard(id); }}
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
          <div className="lms-surface rounded-3xl p-8 text-center text-sm text-[var(--lms-muted)]">This curriculum has no cards yet.</div>
        )}
      </div>

      {railOpen ? (
        <Drawer title="Curriculum" subtitle={outline.version.title} onClose={() => setRailOpen(false)} width="max-w-md">
          {rail}
        </Drawer>
      ) : null}
    </div>
  );
}
