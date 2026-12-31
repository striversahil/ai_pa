"use client";

// gateway-ui.tsx — presentational atoms shared by the integration workspace.
// Provider marks are the REAL brand files vendored in /public/integrations:
// an <img loading="lazy" decoding="async"> with a monogram fallback, never an approximate lucide shape.

import React, { useEffect, useState } from "react";
import { Check, Copy, Plug, Send, Timer } from "lucide-react";
import { Badge, Button } from "@/components/ui";
import type { Tone } from "@/components/ui";
import { copyText } from "@/integrations/gateway-copy";

export const inputClass = "w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none transition focus:border-[var(--color-brand-indigo)] focus:ring-2 focus:ring-[var(--color-brand-indigo)]/15 disabled:opacity-60";
export const textareaClass = `${inputClass} min-h-[88px] font-mono leading-relaxed`;
export const selectClass = `${inputClass} cursor-pointer`;

/** One entry per manifest provider; the guard asserts coverage. */
const BRAND_FILES: Record<string, string> = {
  openai: "openai.png",
  ap_flow: "ap_flow.svg",
  zoho: "zoho.svg",
  indiamart: "indiamart.png",
  tradeindia: "tradeindia.png",
  justdial: "justdial.png",
  exportersindia: "exportersindia.png",
  alibaba: "alibaba.png",
  whatsapp: "whatsapp.svg",
  facebook: "facebook.svg",
  instagram: "instagram.svg",
  linkedin: "linkedin.png",
  telegram: "telegram.svg",
  google_forms: "google_forms.svg",
  gmail: "gmail.svg",
  google_maps: "google_maps.svg",
  google_search: "google_search.svg",
};

function Monogram({ provider, size }: { provider: string; size: number }) {
  const letter = (provider || "?").replace(/[^a-z0-9]/gi, "").slice(0, 1).toUpperCase() || "?";
  return (
    <span aria-hidden className="flex items-center justify-center rounded-[26%] bg-[var(--color-brand-indigo)]/12 font-heading font-extrabold text-[var(--color-brand-indigo)]"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.46) }}>{letter}</span>
  );
}

/** Real brand mark; unknown/broken files fall back to a monogram, never a
 *  broken-image icon. Decorative only — the provider name is always text. */
export function ProviderGlyph({ provider, size = 20 }: { provider: string; size?: number }) {
  const file = BRAND_FILES[provider];
  const [failed, setFailed] = useState(!file);
  useEffect(() => { setFailed(!file); }, [file]);
  if (failed) return provider === "custom" ? <Plug size={size} strokeWidth={2} /> : <Monogram provider={provider} size={size} />;
  return (
    <img src={`/integrations/${file}`} alt="" width={size} height={size} loading="lazy" decoding="async"
      onError={() => setFailed(true)} style={{ width: size, height: size }} className="object-contain" />
  );
}

/** Tile used on cards and headers: quiet surface, real mark inside. */
export function ProviderMark({ provider, size = 40, iconSize }: { provider: string; size?: number; iconSize?: number }) {
  return (
    <span className="flex shrink-0 items-center justify-center rounded-xl border border-[var(--border-card)] bg-white shadow-[var(--shadow-soft)]"
      style={{ width: size, height: size }}>
      <ProviderGlyph provider={provider} size={iconSize ?? Math.round(size * 0.52)} />
    </span>
  );
}

const categoryTone: Record<string, Tone> = {
  ai: "violet", accounting: "success", b2b_portal: "sky", social: "brand",
  forms: "cyan", email: "warning", geo_enrichment: "info",
  search_enrichment: "purple", custom: "neutral",
};

export function CategoryBadge({ category, label }: { category: string; label: string }) {
  return <Badge tone={categoryTone[category] || "neutral"}>{label}</Badge>;
}

export function DirectionBadge({ direction }: { direction?: string }) {
  const label = direction === "both" ? "Two-way" : direction === "inbound" ? "Inbound" : direction === "outbound" ? "Outbound" : "Connector";
  return <Badge tone={direction === "inbound" ? "sky" : direction === "outbound" ? "violet" : "brand"}>{label}</Badge>;
}

export function DeliveryBadge({ mode }: { mode: string }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-md bg-[var(--bg-input)] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]">
      {mode === "realtime" ? <Send size={10} /> : <Timer size={10} />}
      {mode === "realtime" ? "Real-time" : "5-min batch"}
    </span>
  );
}

const statusToneMap: Record<string, Tone> = {
  processed: "success", pending: "warning", processing: "info", dead_letter: "danger",
};

export function StatusPill({ status }: { status: string }) {
  return <Badge tone={statusToneMap[status] || "neutral"} dot>{status.replace(/_/g, " ")}</Badge>;
}

export function CopyButton({
  value, label = "Copy", size = "sm", onCopied,
}: {
  value: string;
  label?: string;
  size?: "sm" | "md";
  onCopied?: () => void;
}) {
  const [done, setDone] = useState(false);
  useEffect(() => { if (!done) return; const t = setTimeout(() => setDone(false), 1600); return () => clearTimeout(t); }, [done]);
  return (
    <Button size={size} variant="secondary" icon={done ? <Check size={13} /> : <Copy size={13} />}
      onClick={async () => { const ok = await copyText(value); if (ok) { setDone(true); onCopied?.(); } }}>
      {done ? "Copied" : label}
    </Button>
  );
}

export function FieldLabel({ children, required, hint }: { children: React.ReactNode; required?: boolean; hint?: string }) {
  return (
    <div className="mb-1.5 flex items-baseline justify-between gap-2">
      <label className="text-[11px] font-bold uppercase tracking-wide text-[var(--text-secondary)]">
        {children}{required ? <span className="ml-0.5 text-[var(--color-danger)]">*</span> : null}
      </label>
      {hint ? <span className="text-[10px] text-[var(--text-tertiary)]">{hint}</span> : null}
    </div>
  );
}

export function EmptyState({
  icon, title, body, action,
}: { icon: React.ReactNode; title: string; body?: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--border-card)] bg-[var(--bg-card)] px-6 py-12 text-center">
      <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--bg-input)] text-[var(--text-tertiary)]">{icon}</div>
      <p className="text-sm font-bold text-[var(--text-primary)]">{title}</p>
      {body ? <p className="mt-1 max-w-md text-xs text-[var(--text-secondary)]">{body}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}
