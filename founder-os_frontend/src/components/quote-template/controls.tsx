"use client";

// Shared, dense controls for the template builder drawer. Keeps the six
// sections visually identical (labels, accordions, segmented switches).
import React from "react";
import { ChevronDown } from "lucide-react";
import ToggleSwitch from "@/components/ToggleSwitch";

export const INPUT = "w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--color-brand-indigo)]";
export const INPUT_SM = "w-full rounded-md border border-[var(--border-card)] bg-[var(--bg-input)] px-2 py-1 text-[11px] text-[var(--text-primary)] outline-none focus:border-[var(--color-brand-indigo)]";

export function Field({ label, hint, children, className = "" }: { label: React.ReactNode; hint?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <label className={`block min-w-0 space-y-1 ${className}`}>
      <span className="block text-[10px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]">{label}</span>
      {children}
      {hint ? <span className="block text-[10px] leading-snug text-[var(--text-tertiary)]">{hint}</span> : null}
    </label>
  );
}

export function TextInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={`${INPUT} ${props.className ?? ""}`} />;
}

export function NumberInput({ value, onChange, min, max, step = 1, suffix, className = "" }: { value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; suffix?: string; className?: string }) {
  return (
    <div className={`flex items-center rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] ${className}`}>
      <input type="number" value={Number.isFinite(value) ? value : 0} min={min} max={max} step={step} onChange={(e) => onChange(Number(e.target.value))} className="min-w-0 flex-1 bg-transparent px-2.5 py-1.5 text-xs text-[var(--text-primary)] outline-none" />
      {suffix ? <span className="pr-2 text-[10px] text-[var(--text-tertiary)]">{suffix}</span> : null}
    </div>
  );
}

export function ColorInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex items-center gap-1.5 rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] p-1">
      <input type="color" value={/^#[0-9a-f]{6}$/i.test(value) ? value : "#000000"} onChange={(e) => onChange(e.target.value.toUpperCase())} className="h-6 w-7 cursor-pointer rounded border-0 bg-transparent p-0" aria-label="Colour picker" />
      <input value={value} onChange={(e) => onChange(e.target.value)} className="min-w-0 flex-1 bg-transparent font-mono text-[10px] uppercase text-[var(--text-primary)] outline-none" aria-label="Colour hex" />
    </div>
  );
}

export function ToggleRow({ label, description, checked, onChange, disabled }: { label: React.ReactNode; description?: React.ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <div className={`flex items-start justify-between gap-3 py-1.5 ${disabled ? "opacity-50" : ""}`}>
      <div className="min-w-0">
        <div className="text-xs font-semibold text-[var(--text-primary)]">{label}</div>
        {description ? <div className="mt-0.5 text-[10px] leading-snug text-[var(--text-tertiary)]">{description}</div> : null}
      </div>
      <ToggleSwitch checked={checked} onChange={disabled ? () => {} : onChange} />
    </div>
  );
}

export function Accordion({ title, subtitle, children, defaultOpen = false, right }: { title: React.ReactNode; subtitle?: React.ReactNode; children: React.ReactNode; defaultOpen?: boolean; right?: React.ReactNode }) {
  return (
    <details open={defaultOpen} className="group rounded-lg border border-[var(--border-card)] bg-[var(--bg-card)]">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2.5 [&::-webkit-details-marker]:hidden">
        <ChevronDown size={13} className="flex-shrink-0 text-[var(--text-tertiary)] transition-transform group-open:rotate-0 -rotate-90" />
        <span className="min-w-0 flex-1">
          <span className="block text-xs font-bold text-[var(--text-primary)]">{title}</span>
          {subtitle ? <span className="mt-0.5 block text-[10px] text-[var(--text-tertiary)]">{subtitle}</span> : null}
        </span>
        {right}
      </summary>
      <div className="space-y-3 border-t border-[var(--border-card)] px-3 py-3">{children}</div>
    </details>
  );
}

export function Segmented<T extends string>({ value, onChange, options, size = "sm" }: { value: T; onChange: (v: T) => void; options: Array<{ value: T; label: React.ReactNode }>; size?: "sm" | "xs" }) {
  return (
    <div className="inline-flex w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] p-0.5">
      {options.map((o) => (
        <button key={o.value} type="button" onClick={() => onChange(o.value)} className={`flex-1 rounded-md font-semibold transition-colors ${size === "xs" ? "px-2 py-1 text-[10px]" : "px-2.5 py-1.5 text-[11px]"} ${value === o.value ? "bg-[var(--bg-card)] text-[var(--text-primary)] shadow-sm" : "text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"}`}>{o.label}</button>
      ))}
    </div>
  );
}

export function Select({ value, onChange, children }: { value: string; onChange: (v: string) => void; children: React.ReactNode }) {
  return <select value={value} onChange={(e) => onChange(e.target.value)} className={INPUT}>{children}</select>;
}

export function SectionIntro({ title, text }: { title: string; text: string }) {
  return (
    <div>
      <h3 className="text-sm font-extrabold text-[var(--text-primary)]">{title}</h3>
      <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--text-tertiary)]">{text}</p>
    </div>
  );
}