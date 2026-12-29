// core-quote/analysis.ts — follow-up analyzer metadata + pure UI helpers.
// Mirror: founder-os_backend/src/modules/core-quote/analysis-pure.ts (field ids,
// token parse/serialize, 48h stale semantics; guard quote-analysis).
import type { AnalysisField, QuoteAnalysisView } from "./types";

export interface AnalysisKpiConfig {
  field: AnalysisField;
  label: string;
  negLabel: string;
  /** Tailwind text/bg accents for the compact KPI tile + active ring. */
  accent: string;
  ring: string;
  /** True = positive tile is good (green); false = negative tile is bad (rose). */
  good: boolean;
}

export const ANALYSIS_KPIS: AnalysisKpiConfig[] = [
  { field: "satisfactory", label: "Satisfactory", negLabel: "Unsatisfactory", accent: "text-emerald-600 dark:text-emerald-400", ring: "border-emerald-400 bg-emerald-500/10 ring-1 ring-emerald-400/40", good: true },
  { field: "notAnswering", label: "Not Answering", negLabel: "Answering", accent: "text-rose-600 dark:text-rose-400", ring: "border-rose-400 bg-rose-500/10 ring-1 ring-rose-400/40", good: false },
  { field: "high_value", label: "High Value (>₹80k)", negLabel: "₹80k & Below", accent: "text-amber-600 dark:text-amber-400", ring: "border-amber-400 bg-amber-500/10 ring-1 ring-amber-400/40", good: true },
  { field: "value_above_50k", label: "Above ₹50k", negLabel: "₹50k & Below", accent: "text-sky-600 dark:text-sky-400", ring: "border-sky-400 bg-sky-500/10 ring-1 ring-sky-400/40", good: true },
  { field: "movingSlow", label: "Moving Slow (>5d)", negLabel: "Moving Fast", accent: "text-orange-600 dark:text-orange-400", ring: "border-orange-400 bg-orange-500/10 ring-1 ring-orange-400/40", good: false },
  { field: "underDiscussion", label: "Under Discussion", negLabel: "Not Discussed", accent: "text-indigo-600 dark:text-indigo-400", ring: "border-indigo-400 bg-indigo-500/10 ring-1 ring-indigo-400/40", good: false },
  { field: "confirm", label: "Confirm Expected", negLabel: "No Confirm", accent: "text-violet-600 dark:text-violet-400", ring: "border-violet-400 bg-violet-500/10 ring-1 ring-violet-400/40", good: true },
  { field: "last_comment_within_5h", label: "Comment ≤5h", negLabel: "Comment >5h", accent: "text-cyan-600 dark:text-cyan-400", ring: "border-cyan-400 bg-cyan-500/10 ring-1 ring-cyan-400/40", good: true },
  { field: "last_comment_within_10h", label: "Comment ≤10h", negLabel: "Comment >10h", accent: "text-blue-600 dark:text-blue-400", ring: "border-blue-400 bg-blue-500/10 ring-1 ring-blue-400/40", good: true },
  { field: "last_comment_older_5h", label: "Comment >5h", negLabel: "Comment ≤5h", accent: "text-teal-600 dark:text-teal-400", ring: "border-teal-400 bg-teal-500/10 ring-1 ring-teal-400/40", good: false },
];

export interface AnalysisFilter {
  field: AnalysisField;
  reverse: boolean;
}

const FIELDS = new Set<string>(ANALYSIS_KPIS.map((k) => k.field));

export function parseAnalysisFilters(raw: unknown): AnalysisFilter[] {
  const parts: unknown[] = Array.isArray(raw)
    ? raw.flatMap((v) => (v && typeof v === "object" ? [v] : String(v ?? "").split(",")))
    : String(raw ?? "").split(",");
  const out = new Map<AnalysisField, boolean>();
  for (const part of parts) {
    if (part && typeof part === "object") {
      const o = part as { field?: unknown; reverse?: unknown };
      const field = String(o.field ?? "");
      if (!FIELDS.has(field)) continue;
      out.set(field as AnalysisField, !!o.reverse);
      continue;
    }
    const token = String(part ?? "").trim();
    if (!token) continue;
    const [field, value = "1"] = token.split(":");
    if (!FIELDS.has(field)) continue;
    out.set(field as AnalysisField, value === "0" || value === "false" || value === "rev");
  }
  return [...out.entries()].map(([field, reverse]) => ({ field, reverse }));
}

export function serializeAnalysisFilters(filters: readonly AnalysisFilter[]): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const f of filters ?? []) {
    if (!FIELDS.has(f.field) || seen.has(f.field)) continue;
    seen.add(f.field);
    out.push(`${f.field}:${f.reverse ? "0" : "1"}`);
  }
  return out.join(",");
}

export function analysisKpi(field: AnalysisField): AnalysisKpiConfig {
  return ANALYSIS_KPIS.find((k) => k.field === field) ?? ANALYSIS_KPIS[0];
}

export function analysisChipLabel(filter: AnalysisFilter): string {
  const meta = analysisKpi(filter.field);
  return filter.reverse ? meta.negLabel : meta.label;
}

export interface VerdictView {
  tone: "emerald" | "rose" | "sky" | "amber" | "zinc";
  label: string;
  detail: string;
}

/** Card/panel headline for a sent quote's latest-note verdict. */
export function quoteVerdict(analysis?: QuoteAnalysisView | null): VerdictView {
  const a = analysis;
  if (!a || a.state === "none") {
    return { tone: "zinc", label: "Unsatisfactory · No note", detail: "No follow-up note recorded yet." };
  }
  if (a.state === "pending") {
    return { tone: "sky", label: "Analysing latest note…", detail: "The latest follow-up is queued for classification." };
  }
  if (a.state === "failed") {
    return { tone: "amber", label: "Analysis retrying", detail: "The AI verdict is temporarily unavailable; this note will retry automatically." };
  }
  if (a.flags.satisfactory) {
    return { tone: "emerald", label: "Satisfactory", detail: a.reasoning || "Latest follow-up records a meaningful customer update." };
  }
  if (a.stale && a.meaningfulUpdate) {
    return { tone: "rose", label: "Unsatisfactory · Stale >48h", detail: "The last meaningful update is older than 48 hours — needs a fresh follow-up." };
  }
  return { tone: "rose", label: "Unsatisfactory", detail: a.reasoning || "Latest follow-up has no meaningful customer update." };
}

export interface AnalysisChip { label: string; tone: "rose" | "indigo" | "violet" | "amber" | "zinc" }

export function analysisChips(analysis?: QuoteAnalysisView | null): AnalysisChip[] {
  if (!analysis || analysis.state !== "ready") return [];
  const chips: AnalysisChip[] = [];
  if (analysis.flags.notAnswering) chips.push({ label: "Not answering", tone: "rose" });
  if (analysis.flags.underDiscussion) chips.push({ label: "Under discussion", tone: "indigo" });
  if (analysis.flags.confirm) chips.push({ label: "Confirmation expected", tone: "violet" });
  if (analysis.flags.movingSlow) chips.push({ label: "Moving slow (>5d)", tone: "amber" });
  if (analysis.flags.high_value) chips.push({ label: "High value (>₹80k)", tone: "amber" });
  return chips;
}

export const CHIP_TONE: Record<AnalysisChip["tone"], string> = {
  rose: "border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400",
  indigo: "border-indigo-500/30 bg-indigo-500/10 text-indigo-600 dark:text-indigo-400",
  violet: "border-violet-500/30 bg-violet-500/10 text-violet-600 dark:text-violet-400",
  amber: "border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400",
  zinc: "border-zinc-300 bg-zinc-500/10 text-zinc-600 dark:border-zinc-700 dark:text-zinc-300",
};

export const VERDICT_TONE: Record<VerdictView["tone"], string> = {
  emerald: "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  rose: "border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-400",
  sky: "border-sky-500/35 bg-sky-500/10 text-sky-700 dark:text-sky-400",
  amber: "border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-400",
  zinc: "border-zinc-300 bg-zinc-500/10 text-zinc-600 dark:border-zinc-700 dark:text-zinc-300",
};
