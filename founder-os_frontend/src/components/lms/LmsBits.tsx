"use client";

// LmsBits.tsx — small presentation pieces shared by LMS screens.
import React, { useEffect, useId, useRef, useState } from 'react';
import { accentOf } from '@/lms/format';

export function LmsProgressRing({ value, size = 64, stroke = 6, accent = 'indigo', label }: {
  value: number; size?: number; stroke?: number; accent?: string; label?: string;
}) {
  const id = useId().replace(/:/g, '');
  const p = Math.max(0, Math.min(100, Number(value) || 0));
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const a = accentOf(accent);
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-label={label ?? `${p}% complete`} role="img" className="shrink-0">
      <defs>
        <linearGradient id={`lg-${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={a.from} />
          <stop offset="100%" stopColor={a.to} />
        </linearGradient>
      </defs>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="currentColor" strokeWidth={stroke} className="opacity-10" />
      <circle
        cx={size / 2} cy={size / 2} r={r} fill="none" stroke={`url(#lg-${id})`} strokeWidth={stroke}
        strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - p / 100)}
        transform={`rotate(-90 ${size / 2} ${size / 2})`} className="lms-ring-fill"
      />
      <text x="50%" y="52%" dominantBaseline="middle" textAnchor="middle" fontSize={size * 0.23}
        fontWeight="800" fill="currentColor">{p}%</text>
    </svg>
  );
}

export function LmsCountUp({ value, suffix = '', className = '' }: { value: number; suffix?: string; className?: string }) {
  const [display, setDisplay] = useState(0);
  const prev = useRef(0);
  useEffect(() => {
    const target = Number.isFinite(Number(value)) ? Number(value) : 0;
    const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduce) { setDisplay(target); prev.current = target; return; }
    const from = prev.current;
    const start = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / 520);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(Math.round(from + (target - from) * eased));
      if (t < 1) frame = requestAnimationFrame(tick);
      else prev.current = target;
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return <span className={className}>{display}{suffix}</span>;
}

export function LmsStat({ label, value, suffix = '', hint, accent = 'indigo' }: {
  label: string; value: number; suffix?: string; hint?: string; accent?: string;
}) {
  const a = accentOf(accent);
  return (
    <div className="lms-surface lms-card rounded-2xl p-3.5" style={{ borderTop: `3px solid ${a.from}` }}>
      <p className="text-[10px] font-extrabold uppercase tracking-[.12em] text-[var(--lms-muted)]">{label}</p>
      <p className="mt-1 text-2xl font-black tracking-tight" style={{ color: a.text }}>
        <LmsCountUp value={value} suffix={suffix} />
      </p>
      {hint ? <p className="mt-0.5 text-[11px] text-[var(--lms-muted)]">{hint}</p> : null}
    </div>
  );
}

export function LmsSkeleton({ lines = 4 }: { lines?: number }) {
  return (
    <div className="space-y-2.5" aria-label="Loading LMS">
      {Array.from({ length: lines }).map((_, i) => (
        <div key={i} className="lms-shimmer h-11 rounded-xl" style={{ width: `${100 - (i % 3) * 8}%` }} />
      ))}
    </div>
  );
}

export function LmsEmpty({ title, body, action }: { title: string; body: string; action?: React.ReactNode }) {
  return (
    <div className="lms-surface rounded-3xl p-10 text-center">
      <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--lms-glow)] text-2xl">✦</div>
      <h3 className="text-lg font-black tracking-tight">{title}</h3>
      <p className="mx-auto mt-1 max-w-md text-sm text-[var(--lms-muted)]">{body}</p>
      {action ? <div className="mt-4 flex justify-center">{action}</div> : null}
    </div>
  );
}

export function LmsPill({ children, tone = 'neutral' }: { children: React.ReactNode; tone?: 'neutral' | 'good' | 'warn' | 'info' }) {
  const cls = tone === 'good' ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
    : tone === 'warn' ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
      : tone === 'info' ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300'
        : 'bg-black/5 text-[var(--lms-muted)] dark:bg-white/10';
  return <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-extrabold ${cls}`}>{children}</span>;
}

export function LmsPrimaryButton({ children, onClick, disabled, type = 'button', className = '' }: {
  children: React.ReactNode; onClick?: () => void; disabled?: boolean; type?: 'button' | 'submit'; className?: string;
}) {
  return (
    <button
      type={type} onClick={onClick} disabled={disabled}
      className={`inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-500 to-violet-500 px-3.5 py-2 text-xs font-extrabold text-white shadow-lg shadow-indigo-500/20 transition-transform hover:-translate-y-0.5 active:translate-y-0 disabled:cursor-not-allowed disabled:opacity-45 ${className}`}
    >{children}</button>
  );
}

export function LmsGhostButton({ children, onClick, disabled, className = '' }: {
  children: React.ReactNode; onClick?: () => void; disabled?: boolean; className?: string;
}) {
  return (
    <button
      type="button" onClick={onClick} disabled={disabled}
      className={`inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--lms-line)] bg-[var(--lms-surface)] px-3 py-2 text-xs font-bold text-[var(--lms-ink)] transition-colors hover:bg-black/5 disabled:cursor-not-allowed disabled:opacity-40 dark:hover:bg-white/10 ${className}`}
    >{children}</button>
  );
}
