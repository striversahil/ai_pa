"use client";

// LmsCardStage.tsx — compact card reader.
import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft, ArrowRight, Check, CheckCircle2, Clock, Copy, ExternalLink, FileText,
  Image as ImageIcon, PlayCircle, RefreshCw,
} from 'lucide-react';
import Markdown from '@/components/Markdown';
import { markLmsCardProgress } from '@/lms/api';
import { useLmsCard } from '@/lms/hooks';
import { fmtMinutes, statusLabel } from '@/lms/format';
import { LmsGhostButton, LmsPill, LmsPrimaryButton, LmsSkeleton } from './LmsBits';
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
  const [justCompleted, setJustCompleted] = useState(false);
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
      setJustCompleted(true);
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
      window.setTimeout(() => setCopied(false), 1200);
    } catch { /* clipboard unavailable */ }
  }

  if (cardQuery.loading && !data) {
    return <div className="rounded-lg border border-[var(--border-card)] bg-[var(--bg-card)] p-4"><LmsSkeleton lines={5} /></div>;
  }
  if (cardQuery.error || !data) {
    return (
      <div className="rounded-lg border border-[var(--border-card)] bg-[var(--bg-card)] p-6 text-center">
        <p className="text-sm font-bold text-[var(--text-primary)]">Could not load this card.</p>
        <p className="mt-1 text-xs text-[var(--text-secondary)]">{String((cardQuery.error as any)?.message ?? cardQuery.error ?? 'Card unavailable')}</p>
        <div className="mt-3 flex justify-center"><LmsGhostButton onClick={() => cardQuery.refresh()}><RefreshCw size={11} /> Retry</LmsGhostButton></div>
      </div>
    );
  }

  const { card } = data;
  const completed = card.status === 'completed' || justCompleted;
  const hasBody = !!card.description || !!card.conversation.length || !!card.output || !!card.resources.length;

  return (
    <article key={card.id} className="lms-stage overflow-hidden rounded-lg border border-[var(--border-card)] bg-[var(--bg-card)]">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-[var(--border-card)] px-3 py-2 text-[10px] text-[var(--text-tertiary)]">
        <span className="font-bold text-indigo-500">{data.section?.title}</span>
        {data.module ? <><span>/</span><span>{data.module.title}</span></> : null}
        <span className="ml-auto flex items-center gap-2">
          {card.estimatedMinutes ? <span className="inline-flex items-center gap-1"><Clock size={10} /> {fmtMinutes(card.estimatedMinutes)}</span> : null}
          <LmsPill tone={completed ? 'good' : card.status === 'in_progress' ? 'info' : 'neutral'}>
            {completed ? <CheckCircle2 size={10} /> : null}{statusLabel(completed ? 'completed' : card.status)}
          </LmsPill>
        </span>
      </div>

      <div className="space-y-4 px-4 py-4 sm:px-5">
        <header>
          {card.eyebrow ? <p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-indigo-500">{card.eyebrow}</p> : null}
          <h2 className="text-lg font-extrabold leading-snug tracking-tight text-[var(--text-primary)] sm:text-xl">{card.title}</h2>
        </header>

        {card.description ? (
          <section>
            <div className="lms-md text-[13px] text-[var(--text-secondary)]"><Markdown text={card.description} /></div>
          </section>
        ) : null}

        {card.conversation.length ? <LmsConversation turns={card.conversation} /> : null}

        {card.output ? (
          <section className="rounded-md border-l-2 border-indigo-500 bg-indigo-500/5 px-3 py-2.5">
            <div className="mb-1 flex items-center justify-between gap-2">
              <h3 className="text-xs font-bold text-[var(--text-primary)]">Key takeaway</h3>
              <button type="button" onClick={copyOutput} className="inline-flex items-center gap-1 text-[10px] font-semibold text-[var(--text-tertiary)] hover:text-[var(--text-primary)]">
                <Copy size={10} /> {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
            <div className="lms-md text-xs text-[var(--text-secondary)]"><Markdown text={card.output} /></div>
          </section>
        ) : null}

        {card.resources.length ? (
          <section>
            <h3 className="mb-1.5 text-xs font-bold text-[var(--text-primary)]">Resources</h3>
            <div className="flex flex-wrap gap-1.5">
              {card.resources.map((r, i) => {
                const Icon = r.kind === 'video' ? PlayCircle : r.kind === 'image' ? ImageIcon : FileText;
                return (
                  <a key={`${r.url}-${i}`} href={r.url} target="_blank" rel="noreferrer"
                    className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-[var(--border-card)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
                    <Icon size={12} className="shrink-0" />
                    <span className="truncate">{r.label}</span>
                    <ExternalLink size={10} className="shrink-0 opacity-50" />
                  </a>
                );
              })}
            </div>
          </section>
        ) : null}

        {!hasBody && data.questions.length ? (
          <p className="rounded-md border border-dashed border-[var(--border-card)] px-3 py-2 text-xs text-[var(--text-secondary)]">
            This is a practice card — answer the questions below to complete it.
          </p>
        ) : null}

        {data.questions.length ? (
          <section>
            <h3 className="mb-2 text-xs font-bold text-[var(--text-primary)]">Check your understanding</h3>
            <LmsQuestionList questions={data.questions} onAnswered={() => { cardQuery.refresh(); onRefreshOutline(); }} />
          </section>
        ) : null}

        {justCompleted ? (
          <p className="rounded-md border border-emerald-500/30 bg-emerald-500/5 px-3 py-2 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
            Card complete. Pick up the next card whenever you are ready.
          </p>
        ) : null}

        {error ? <p className="rounded-md border border-rose-500/30 bg-rose-500/5 px-2.5 py-2 text-[11px] font-semibold text-rose-600 dark:text-rose-300">{error}</p> : null}

        {data.module?.quiz.questionCount ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--border-card)] bg-[var(--bg-input)] px-3 py-2">
            <div className="min-w-0">
              <p className="text-[11px] font-bold text-[var(--text-primary)]">Module quiz · {data.module.title}</p>
              <p className="text-[10px] text-[var(--text-secondary)]">
                {data.module.quiz.answeredCount}/{data.module.quiz.questionCount} answered
                {data.module.quiz.requiredForCompletion ? ' · required' : ' · optional'}
              </p>
            </div>
            <LmsGhostButton onClick={() => onOpenQuiz(data.module!.id)}>
              {data.module.quiz.completed ? <Check size={11} /> : null} Open quiz
            </LmsGhostButton>
          </div>
        ) : null}
      </div>

      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-card)] bg-[var(--bg-input)]/60 px-3 py-2">
        <LmsGhostButton disabled={!data.prevCardId} onClick={() => data.prevCardId && onOpenCard(data.prevCardId)}>
          <ArrowLeft size={11} /> Previous
        </LmsGhostButton>
        <div className="flex flex-wrap items-center gap-1.5">
          {completed ? (
            <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-bold text-emerald-600 dark:text-emerald-300">
              <CheckCircle2 size={12} /> Completed
            </span>
          ) : (
            <LmsPrimaryButton onClick={complete} disabled={busy}>
              <Check size={12} /> {busy ? 'Saving…' : 'Mark complete'}
            </LmsPrimaryButton>
          )}
          <LmsGhostButton disabled={!data.nextCardId} onClick={() => data.nextCardId && onOpenCard(data.nextCardId)}>
            Next <ArrowRight size={11} />
          </LmsGhostButton>
        </div>
      </footer>
    </article>
  );
}
