"use client";

// LmsCardStage.tsx — one card in the reader: description, conversation,
// output, resources, questions and navigation.
import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft, ArrowRight, Check, CheckCircle2, Clock, Copy, ExternalLink, FileText,
  Image as ImageIcon, Lightbulb, PlayCircle, RefreshCw,
} from 'lucide-react';
import Markdown from '@/components/Markdown';
import { markLmsCardProgress } from '@/lms/api';
import { useLmsCard } from '@/lms/hooks';
import { accentOf, fmtMinutes, statusLabel } from '@/lms/format';
import { LmsGhostButton, LmsPill, LmsPrimaryButton, LmsSkeleton } from './LmsBits';
import LmsCelebration from './LmsCelebration';
import LmsConversation from './LmsConversation';
import LmsQuestionList from './LmsQuestionList';

export default function LmsCardStage({ cardId, onOpenCard, onOpenQuiz, onRefreshOutline }: {
  cardId: string;
  onOpenCard: (id: string) => void;
  onOpenQuiz: (moduleId: string) => void;
  onRefreshOutline: () => void;
}) {
  const cardQuery = useLmsCard(cardId);
  const data = cardQuery.data ?? null;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [celebrate, setCelebrate] = useState(false);
  const [copied, setCopied] = useState(false);
  const startedRef = useRef('');

  useEffect(() => {
    if (!cardId || startedRef.current === cardId) return;
    startedRef.current = cardId;
    markLmsCardProgress(cardId, 'in_progress').then(() => onRefreshOutline()).catch(() => {});
  }, [cardId, onRefreshOutline]);

  async function complete() {
    if (!data || busy) return;
    setBusy(true); setError('');
    try {
      await markLmsCardProgress(cardId, 'completed');
      setCelebrate(true);
      cardQuery.refresh();
      onRefreshOutline();
    } catch (e: any) {
      setError(String(e?.message ?? 'Could not complete this card'));
    } finally { setBusy(false); }
  }

  async function copyOutput() {
    if (!data?.card.output) return;
    try {
      await navigator.clipboard.writeText(data.card.output);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch { /* clipboard unavailable */ }
  }

  if (cardQuery.loading && !data) {
    return <div className="lms-surface rounded-3xl p-6"><LmsSkeleton lines={6} /></div>;
  }
  if (cardQuery.error || !data) {
    return (
      <div className="lms-surface rounded-3xl p-6 text-center">
        <p className="text-sm font-bold">Could not load this card.</p>
        <p className="mt-1 text-xs text-[var(--lms-muted)]">{String((cardQuery.error as any)?.message ?? cardQuery.error ?? 'Card unavailable')}</p>
        <div className="mt-3 flex justify-center"><LmsGhostButton onClick={() => cardQuery.refresh()}><RefreshCw size={12} /> Retry</LmsGhostButton></div>
      </div>
    );
  }

  const { card } = data;
  const accent = accentOf(data.section?.accent);
  const completed = card.status === 'completed';
  const hasBody = !!card.description || !!card.conversation.length || !!card.output || !!card.resources.length;

  return (
    <article key={card.id} className="lms-stage-next lms-surface overflow-hidden rounded-3xl">
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--lms-line)] px-4 py-2.5 text-[10px] font-bold text-[var(--lms-muted)] sm:px-6">
        <span className="inline-flex items-center gap-1.5" style={{ color: accent.text }}>
          <span className="h-2 w-2 rounded-full" style={{ background: `linear-gradient(135deg, ${accent.from}, ${accent.to})` }} />
          {data.section?.title}
        </span>
        {data.module ? <><span>/</span><span>{data.module.title}</span></> : null}
        <span className="ml-auto flex flex-wrap items-center gap-2">
          {card.estimatedMinutes ? <span className="inline-flex items-center gap-1"><Clock size={11} /> {fmtMinutes(card.estimatedMinutes)}</span> : null}
          <LmsPill tone={completed ? 'good' : card.status === 'in_progress' ? 'info' : 'neutral'}>
            {completed ? <CheckCircle2 size={11} /> : null}{statusLabel(card.status)}
          </LmsPill>
        </span>
      </div>

      <div className="space-y-6 px-4 py-5 sm:px-6 sm:py-7">
        <header className="lms-enter">
          {card.eyebrow ? (
            <p className="mb-1 text-[11px] font-black uppercase tracking-[.16em]" style={{ color: accent.text }}>{card.eyebrow}</p>
          ) : null}
          <h2 className="text-2xl font-black leading-tight tracking-[-.025em] sm:text-[32px]">{card.title}</h2>
        </header>

        {card.description ? (
          <section className="lms-enter">
            <div className="lms-md text-[14.5px]"><Markdown text={card.description} /></div>
          </section>
        ) : null}

        {card.conversation.length ? <LmsConversation turns={card.conversation} /> : null}

        {card.output ? (
          <section className="lms-enter rounded-2xl border border-[var(--lms-line)] p-4" style={{ background: `linear-gradient(135deg, ${accent.soft}, transparent)` }}>
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-sm font-black tracking-tight">
                <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-[var(--lms-surface-solid)] text-[11px]"><Lightbulb size={13} /></span>
                Key takeaway
              </h3>
              <button type="button" onClick={copyOutput} className="inline-flex items-center gap-1 rounded-full border border-[var(--lms-line)] bg-[var(--lms-surface)] px-2.5 py-1 text-[10px] font-bold text-[var(--lms-muted)] hover:text-[var(--lms-ink)]">
                <Copy size={10} /> {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
            <div className="lms-md text-[13.5px]"><Markdown text={card.output} /></div>
          </section>
        ) : null}

        {card.resources.length ? (
          <section>
            <h3 className="mb-2 text-sm font-black tracking-tight">Resources</h3>
            <div className="grid gap-2 sm:grid-cols-2">
              {card.resources.map((r, i) => {
                const Icon = r.kind === 'video' ? PlayCircle : r.kind === 'image' ? ImageIcon : FileText;
                return (
                  <a key={`${r.url}-${i}`} href={r.url} target="_blank" rel="noreferrer"
                    className="lms-card flex items-start gap-2.5 rounded-2xl border border-[var(--lms-line)] bg-[var(--lms-bg-2)] p-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl" style={{ background: accent.soft, color: accent.text }}><Icon size={15} /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs font-extrabold">{r.label}</span>
                      {r.description ? <span className="mt-0.5 block text-[11px] text-[var(--lms-muted)]">{r.description}</span> : null}
                    </span>
                    <ExternalLink size={13} className="mt-1 shrink-0 opacity-50" />
                  </a>
                );
              })}
            </div>
          </section>
        ) : null}

        {!hasBody && data.questions.length ? (
          <p className="rounded-2xl border border-dashed border-[var(--lms-line)] px-4 py-3 text-xs text-[var(--lms-muted)]">
            This is a practice card — answer the questions below to complete it.
          </p>
        ) : null}

        {data.questions.length ? (
          <section>
            <h3 className="mb-2 text-sm font-black tracking-tight">Check your understanding</h3>
            <LmsQuestionList
              questions={data.questions}
              onAnswered={() => { cardQuery.refresh(); onRefreshOutline(); }}
            />
          </section>
        ) : null}

        {celebrate ? (
          <LmsCelebration show title="Card complete" body="Nice work. Pick up the next card whenever you are ready." onClose={() => setCelebrate(false)} />
        ) : null}

        {error ? <p className="rounded-xl border border-rose-500/30 bg-rose-500/8 px-3 py-2 text-xs font-semibold text-rose-600 dark:text-rose-300">{error}</p> : null}

        {data.module?.quiz.questionCount ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--lms-line)] bg-[var(--lms-bg-2)] px-4 py-3">
            <div>
              <p className="text-xs font-extrabold">Module quiz · {data.module.title}</p>
              <p className="text-[11px] text-[var(--lms-muted)]">
                {data.module.quiz.answeredCount}/{data.module.quiz.questionCount} answered
                {data.module.quiz.requiredForCompletion ? ' · required for module completion' : ' · optional'}
              </p>
            </div>
            <LmsGhostButton onClick={() => onOpenQuiz(data.module!.id)}>
              {data.module.quiz.completed ? <Check size={12} /> : null} Open quiz
            </LmsGhostButton>
          </div>
        ) : null}
      </div>

      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--lms-line)] bg-[var(--lms-bg-2)]/60 px-4 py-3 sm:px-6">
        <LmsGhostButton disabled={!data.prevCardId} onClick={() => data.prevCardId && onOpenCard(data.prevCardId)}>
          <ArrowLeft size={13} /> Previous
        </LmsGhostButton>
        <div className="flex flex-wrap items-center gap-2">
          {completed ? (
            <span className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500/15 px-3 py-2 text-xs font-extrabold text-emerald-600 dark:text-emerald-300">
              <CheckCircle2 size={14} /> Completed
            </span>
          ) : (
            <LmsPrimaryButton onClick={complete} disabled={busy}>
              <Check size={14} /> {busy ? 'Saving…' : 'Mark complete'}
            </LmsPrimaryButton>
          )}
          <LmsGhostButton disabled={!data.nextCardId} onClick={() => data.nextCardId && onOpenCard(data.nextCardId)}>
            Next <ArrowRight size={13} />
          </LmsGhostButton>
        </div>
      </footer>
    </article>
  );
}
