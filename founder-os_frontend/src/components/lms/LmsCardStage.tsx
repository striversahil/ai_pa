"use client";

// LmsCardStage.tsx — learner card reader with conversation, takeaway and checks.
import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle, ArrowLeft, ArrowRight, Check, CheckCircle2, Clock, Copy, ExternalLink,
  FileText, Image as ImageIcon, PlayCircle, RefreshCw, Target,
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
    return <div className="rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)] p-5"><LmsSkeleton lines={6} /></div>;
  }
  if (cardQuery.error || !data) {
    return (
      <div className="rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)] p-7 text-center">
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
    <article key={card.id} className="lms-stage overflow-hidden rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)] shadow-sm">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-[var(--border-card)] bg-[var(--bg-input)]/35 px-4 py-2.5 text-[11px] text-[var(--text-tertiary)] sm:px-6">
        <span className="font-bold text-indigo-500">{data.section?.title}</span>
        {data.module ? <><span>/</span><span>{data.module.title}</span></> : null}
        <span className="ml-auto flex items-center gap-2">
          {card.estimatedMinutes ? <span className="inline-flex items-center gap-1"><Clock size={11} /> {fmtMinutes(card.estimatedMinutes)}</span> : null}
          <LmsPill tone={completed ? 'good' : card.status === 'in_progress' ? 'info' : 'neutral'}>
            {completed ? <CheckCircle2 size={10} /> : null}{statusLabel(completed ? 'completed' : card.status)}
          </LmsPill>
        </span>
      </div>

      <div className="space-y-5 px-4 py-5 sm:px-6 sm:py-6">
        <header>
          {card.eyebrow ? <p className="mb-1.5 text-[10.5px] font-black uppercase tracking-[.14em] text-indigo-500">{card.eyebrow}</p> : null}
          <h2 className="text-xl font-black leading-tight tracking-tight text-[var(--text-primary)] sm:text-2xl">{card.title}</h2>
        </header>

        {card.description ? (
          <section>
            <div className="lms-md text-[var(--text-secondary)]"><Markdown text={card.description} /></div>
          </section>
        ) : null}

        {card.conversation.length ? <LmsConversation turns={card.conversation} /> : null}

        {card.output ? (
          <section className="rounded-xl border border-indigo-500/20 border-l-4 border-l-indigo-500 bg-indigo-500/5 px-4 py-3.5">
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <h3 className="text-sm font-extrabold text-[var(--text-primary)]">Key takeaway</h3>
              <button type="button" onClick={copyOutput} className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[10px] font-semibold text-[var(--text-tertiary)] hover:bg-indigo-500/10 hover:text-[var(--text-primary)]">
                <Copy size={10} /> {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
            <div className="lms-md text-[var(--text-secondary)]"><Markdown text={card.output} /></div>
          </section>
        ) : null}

        {card.expectedCapture || card.rule ? (
          <div className="grid gap-2.5 sm:grid-cols-2">
            {card.expectedCapture ? (
              <section className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 px-4 py-3">
                <h3 className="flex items-center gap-1.5 text-xs font-extrabold text-emerald-700 dark:text-emerald-300">
                  <Target size={13} /> What to capture in CRM
                </h3>
                <p className="mt-1 text-[13px] leading-relaxed text-[var(--text-secondary)]">{card.expectedCapture}</p>
              </section>
            ) : null}
            {card.rule ? (
              <section className="rounded-xl border border-amber-500/25 bg-amber-500/5 px-4 py-3">
                <h3 className="flex items-center gap-1.5 text-xs font-extrabold text-amber-700 dark:text-amber-300">
                  <AlertTriangle size={13} /> Rule / caution
                </h3>
                <p className="mt-1 text-[13px] leading-relaxed text-[var(--text-secondary)]">{card.rule}</p>
              </section>
            ) : null}
          </div>
        ) : null}

        {card.resources.length ? (
          <section>
            <h3 className="mb-2 text-sm font-extrabold text-[var(--text-primary)]">Resources</h3>
            <div className="grid gap-2 sm:grid-cols-2">
              {card.resources.map((r, i) => {
                const Icon = r.kind === 'video' || r.kind === 'audio' ? PlayCircle : r.kind === 'image' ? ImageIcon : FileText;
                return (
                  <a key={`${r.url}-${i}`} href={r.url} target="_blank" rel="noreferrer"
                    className="flex min-w-0 items-center gap-2.5 rounded-xl border border-[var(--border-card)] bg-[var(--bg-input)]/50 px-3 py-2.5 text-xs font-semibold text-[var(--text-secondary)] transition-colors hover:border-indigo-500/30 hover:text-[var(--text-primary)]">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-indigo-500/10 text-indigo-500"><Icon size={13} /></span>
                    <span className="min-w-0 flex-1 truncate">{r.label}</span>
                    <ExternalLink size={11} className="shrink-0 opacity-50" />
                  </a>
                );
              })}
            </div>
          </section>
        ) : null}

        {!hasBody && data.questions.length ? (
          <p className="rounded-xl border border-dashed border-[var(--border-card)] px-4 py-3 text-[13px] text-[var(--text-secondary)]">
            This is a practice card — answer the questions below to complete it.
          </p>
        ) : null}

        {data.questions.length ? (
          <section className="rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)] p-4 sm:p-5">
            <h3 className="mb-3 text-sm font-extrabold text-[var(--text-primary)]">Check your understanding</h3>
            <LmsQuestionList questions={data.questions} onAnswered={() => { cardQuery.refresh(); onRefreshOutline(); }} />
          </section>
        ) : null}

        {justCompleted ? (
          <p className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 px-4 py-3 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
            Card complete. Pick up the next card whenever you are ready.
          </p>
        ) : null}

        {error ? <p className="rounded-xl border border-rose-500/30 bg-rose-500/5 px-3.5 py-2.5 text-xs font-semibold text-rose-600 dark:text-rose-300">{error}</p> : null}

        {data.module?.quiz.questionCount ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-card)] bg-[var(--bg-input)]/50 px-4 py-3">
            <div className="min-w-0">
              <p className="text-xs font-extrabold text-[var(--text-primary)]">Module quiz · {data.module.title}</p>
              <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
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

      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-card)] bg-[var(--bg-input)]/45 px-4 py-3 sm:px-6">
        <LmsGhostButton disabled={!data.prevCardId} onClick={() => data.prevCardId && onOpenCard(data.prevCardId)}>
          <ArrowLeft size={12} /> Previous
        </LmsGhostButton>
        <div className="flex flex-wrap items-center gap-1.5">
          {completed ? (
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/10 px-3 py-2 text-xs font-bold text-emerald-600 dark:text-emerald-300">
              <CheckCircle2 size={13} /> Completed
            </span>
          ) : (
            <LmsPrimaryButton onClick={complete} disabled={busy}>
              <Check size={13} /> {busy ? 'Saving…' : 'Mark complete'}
            </LmsPrimaryButton>
          )}
          <LmsGhostButton disabled={!data.nextCardId} onClick={() => data.nextCardId && onOpenCard(data.nextCardId)}>
            Next <ArrowRight size={12} />
          </LmsGhostButton>
        </div>
      </footer>
    </article>
  );
}
