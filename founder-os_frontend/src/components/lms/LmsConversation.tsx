"use client";

// LmsConversation.tsx — conversation turns with a replay-only stagger.
import React, { useState } from 'react';
import { Play, RotateCcw } from 'lucide-react';
import type { LmsConversationTurn } from '@/lms/types';

const ROLE_TONE: Record<string, { bubble: string; avatar: string; label: string }> = {
  customer: { bubble: 'border-sky-500/25 bg-sky-500/8', avatar: 'bg-sky-500/15 text-sky-600 dark:text-sky-300', label: 'Customer' },
  agent: { bubble: 'border-indigo-500/30 bg-indigo-500/10', avatar: 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300', label: 'Sales' },
  coach: { bubble: 'border-emerald-500/25 bg-emerald-500/8', avatar: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300', label: 'Coach' },
  system: { bubble: 'border-amber-500/25 bg-amber-500/8', avatar: 'bg-amber-500/15 text-amber-700 dark:text-amber-300', label: 'System' },
};

function initials(name: string, fallback: string) {
  return (name || fallback).split(/\s+/).slice(0, 2).map((x) => x[0]?.toUpperCase()).join('') || '?';
}

export default function LmsConversation({ turns }: { turns: LmsConversationTurn[] }) {
  const [replay, setReplay] = useState(0);
  const [playing, setPlaying] = useState(false);
  if (!turns.length) return null;

  function doReplay() {
    setReplay((n) => n + 1);
    setPlaying(true);
    const ms = Math.min(1800, turns.length * 120 + 450);
    window.setTimeout(() => setPlaying(false), ms);
  }

  return (
    <section>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-black tracking-tight">
          <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-[var(--lms-glow)] text-[11px]">💬</span>
          Conversation
        </h3>
        <button
          type="button" onClick={doReplay}
          className="inline-flex items-center gap-1 rounded-full border border-[var(--lms-line)] px-2.5 py-1 text-[10px] font-bold text-[var(--lms-muted)] transition-colors hover:text-[var(--lms-ink)]"
        >
          {playing ? <Play size={10} /> : <RotateCcw size={10} />} Replay
        </button>
      </div>
      <div key={replay} className="space-y-2.5">
        {turns.map((t, i) => {
          const tone = ROLE_TONE[t.role] ?? ROLE_TONE.customer;
          const isAgent = t.role === 'agent' || t.role === 'coach';
          return (
            <div
              key={`${replay}-${i}`}
              className={`lms-conv-turn flex items-end gap-2 ${isAgent ? 'flex-row-reverse' : ''}`}
              style={{ '--lms-i': i } as React.CSSProperties}
            >
              <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-[10px] font-black ${tone.avatar}`}>
                {initials(t.name, tone.label)}
              </span>
              <div className={`max-w-[82%] rounded-2xl border px-3.5 py-2.5 text-[13px] leading-relaxed ${tone.bubble} ${isAgent ? 'rounded-br-md' : 'rounded-bl-md'}`}>
                <p className="mb-0.5 text-[10px] font-extrabold uppercase tracking-wide opacity-65">
                  {t.name || tone.label}{t.label ? ` · ${t.label}` : ''}
                </p>
                <p className="whitespace-pre-wrap">{t.text}</p>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
