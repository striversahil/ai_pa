"use client";

// LmsBits.tsx — compact shared presentation pieces for LMS panels.
import React from 'react';

export function LmsBar({ value, className = '', tone = 'indigo' }: { value: number; className?: string; tone?: 'indigo' | 'emerald' | 'amber' }) {
  const p = Math.max(0, Math.min(100, Number(value) || 0));
  const color = tone === 'emerald' ? 'bg-emerald-500' : tone === 'amber' ? 'bg-amber-500' : 'bg-indigo-500';
  return (
    <div className={`h-1.5 overflow-hidden rounded-full bg-black/10 dark:bg-white/10 ${className}`}>
      <div className={`lms-bar h-full rounded-full ${color}`} style={{ width: `${p}%` }} />
    </div>
  );
}

export function LmsStat({ label, value, suffix = '', hint }: {
  label: string; value: number; suffix?: string; hint?: string;
}) {
  return (
    <div className="rounded-lg border border-[var(--border-card)] bg-[var(--bg-card)] px-3 py-2">
      <p className="text-[10px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]">{label}</p>
      <p className="mt-0.5 text-lg font-extrabold tabular-nums text-[var(--text-primary)]">{value}{suffix}</p>
      {hint ? <p className="text-[10px] text-[var(--text-tertiary)]">{hint}</p> : null}
    </div>
  );
}

export function LmsSkeleton({ lines = 4 }: { lines?: number }) {
  return (
    <div className="space-y-2" aria-label="Loading LMS">
      {Array.from({ length: lines }).map((_, i) => (
        <div key={i} className="lms-shimmer h-8 rounded-md" style={{ width: `${100 - (i % 3) * 10}%` }} />
      ))}
    </div>
  );
}

export function LmsEmpty({ title, body, action }: { title: string; body: string; action?: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-[var(--border-card)] bg-[var(--bg-card)] px-5 py-8 text-center">
      <p className="text-sm font-bold text-[var(--text-primary)]">{title}</p>
      <p className="mx-auto mt-1 max-w-md text-xs text-[var(--text-secondary)]">{body}</p>
      {action ? <div className="mt-3 flex justify-center">{action}</div> : null}
    </div>
  );
}

export function LmsPill({ children, tone = 'neutral' }: { children: React.ReactNode; tone?: 'neutral' | 'good' | 'warn' | 'info' }) {
  const cls = tone === 'good' ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
    : tone === 'warn' ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
      : tone === 'info' ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300'
        : 'bg-[var(--bg-input)] text-[var(--text-secondary)]';
  return <span className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-bold ${cls}`}>{children}</span>;
}

export function LmsPrimaryButton({ children, onClick, disabled, type = 'button', className = '' }: {
  children: React.ReactNode; onClick?: () => void; disabled?: boolean; type?: 'button' | 'submit'; className?: string;
}) {
  return (
    <button
      type={type} onClick={onClick} disabled={disabled}
      className={`inline-flex items-center justify-center gap-1 rounded-lg bg-[var(--color-brand-indigo)] px-2.5 py-1.5 text-[11px] font-bold text-white transition-colors hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45 ${className}`}
    >{children}</button>
  );
}

export function LmsGhostButton({ children, onClick, disabled, className = '' }: {
  children: React.ReactNode; onClick?: () => void; disabled?: boolean; className?: string;
}) {
  return (
    <button
      type="button" onClick={onClick} disabled={disabled}
      className={`inline-flex items-center justify-center gap-1 rounded-lg border border-[var(--border-card)] bg-[var(--bg-card)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-input)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40 ${className}`}
    >{children}</button>
  );
}
