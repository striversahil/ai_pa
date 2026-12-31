"use client";

// LmsCelebration.tsx — non-blocking completion burst (CSS only).
import React from 'react';
import { Sparkles } from 'lucide-react';

const COLORS = ['#6366f1', '#8b5cf6', '#10b981', '#f59e0b', '#f43f5e', '#0ea5e9'];

export default function LmsCelebration({ show, title, body, onClose }: {
  show: boolean; title: string; body?: string; onClose: () => void;
}) {
  if (!show) return null;
  return (
    <div className="lms-pop relative overflow-hidden rounded-2xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-3">
      <div className="pointer-events-none absolute inset-0" aria-hidden="true">
        {Array.from({ length: 14 }).map((_, i) => (
          <span
            key={i}
            className="lms-particle"
            style={{
              '--lms-i': i, '--lms-a': `${i * (360 / 14)}deg`,
              background: COLORS[i % COLORS.length], left: `${15 + (i * 17) % 70}%`, top: '55%',
            } as React.CSSProperties}
          />
        ))}
      </div>
      <div className="relative flex items-start gap-2.5">
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-500">
          <Sparkles size={16} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-black text-emerald-700 dark:text-emerald-200">{title}</p>
          {body ? <p className="mt-0.5 text-[11px] text-emerald-700/80 dark:text-emerald-200/75">{body}</p> : null}
        </div>
        <button type="button" onClick={onClose} className="shrink-0 rounded-lg px-2 py-1 text-[10px] font-bold text-emerald-700/75 hover:bg-emerald-500/10 dark:text-emerald-200/75">Dismiss</button>
      </div>
    </div>
  );
}
