"use client";

// LmsConversation.tsx — conversation transcript with clear speaker roles.
import React from 'react';
import type { LmsConversationTurn } from '@/lms/types';

const ROLE_LABEL: Record<string, string> = {
  customer: 'Customer', agent: 'Sales', coach: 'Coach', trainer: 'Trainer',
  expert: 'Expert', system: 'System',
};

function initials(name: string, fallback: string) {
  return (name || fallback).split(/\s+/).slice(0, 2).map((x) => x[0]?.toUpperCase()).join('') || '?';
}

export default function LmsConversation({ turns }: { turns: LmsConversationTurn[] }) {
  if (!turns.length) return null;
  return (
    <section>
      <h3 className="mb-2.5 text-sm font-extrabold text-[var(--text-primary)]">Conversation</h3>
      <div className="space-y-2.5">
        {turns.map((t, i) => {
          const role = String(t.role || 'customer').toLowerCase();
          const isSales = role === 'agent' || role === 'coach';
          const isSystem = role === 'system';
          const label = ROLE_LABEL[role] ?? role;
          if (isSystem) {
            return (
              <p key={i} className="rounded-lg border border-dashed border-[var(--border-card)] bg-[var(--bg-input)] px-3 py-2 text-center text-xs font-medium text-[var(--text-secondary)]">
                {t.text}
              </p>
            );
          }
          return (
            <div key={i} className={`flex items-start gap-2.5 ${isSales ? 'flex-row-reverse' : ''}`}>
              <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[10px] font-black ${
                isSales ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300' : 'bg-sky-500/15 text-sky-600 dark:text-sky-300'
              }`}>{initials(t.name, label)}</span>
              <div className={`max-w-[85%] rounded-xl border px-3.5 py-2.5 text-[13px] leading-relaxed shadow-sm ${
                isSales ? 'border-indigo-500/25 bg-indigo-500/5' : 'border-[var(--border-card)] bg-[var(--bg-input)]'
              }`}>
                <p className="mb-0.5 text-[10px] font-extrabold uppercase tracking-wide text-[var(--text-tertiary)]">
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
