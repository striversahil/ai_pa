"use client";

// LmsConversation.tsx — compact conversation transcript.
import React from 'react';
import type { LmsConversationTurn } from '@/lms/types';

const ROLE_LABEL: Record<string, string> = { customer: 'Customer', agent: 'Sales', coach: 'Coach', system: 'System' };

function initials(name: string, fallback: string) {
  return (name || fallback).split(/\s+/).slice(0, 2).map((x) => x[0]?.toUpperCase()).join('') || '?';
}

export default function LmsConversation({ turns }: { turns: LmsConversationTurn[] }) {
  if (!turns.length) return null;
  return (
    <section>
      <h3 className="mb-2 text-xs font-bold text-[var(--text-primary)]">Conversation</h3>
      <div className="space-y-2">
        {turns.map((t, i) => {
          const role = String(t.role || 'customer').toLowerCase();
          const isAgent = role === 'agent' || role === 'coach';
          const label = ROLE_LABEL[role] ?? role;
          return (
            <div key={i} className={`flex items-start gap-2 ${isAgent ? 'flex-row-reverse' : ''}`}>
              <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[9px] font-bold ${
                isAgent ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300' : 'bg-sky-500/15 text-sky-600 dark:text-sky-300'
              }`}>{initials(t.name, label)}</span>
              <div className={`max-w-[85%] rounded-lg border px-2.5 py-1.5 text-xs leading-relaxed ${
                isAgent ? 'border-indigo-500/25 bg-indigo-500/5' : 'border-[var(--border-card)] bg-[var(--bg-input)]'
              }`}>
                <p className="mb-0.5 text-[9.5px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]">
                  {t.name || label}{t.label ? ` · ${t.label}` : ''}
                </p>
                <p className="whitespace-pre-wrap text-[var(--text-primary)]">{t.text}</p>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
