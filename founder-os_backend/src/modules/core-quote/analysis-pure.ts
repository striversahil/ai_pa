// core-quote/analysis-pure.ts — pure model for the Quotes follow-up analyzer.
//
// Mirrors the retired Zoho Sent Analyzer's ten KPI fields, but reads local
// quotation follow-up notes (core_quote_comment kind='note'). Latest note
// controls the verdict; a meaningful update expires after 48 hours. Raw stored
// rows keep the AI verdict; effective flags are derived at read time so age
// (48h stale, 5h/10h notes) is always current without rewriting rows.
//
// Mirror: founder-os_frontend/src/core-quote/analysis.ts (field ids / labels).

export const ANALYSIS_FIELDS = [
  'satisfactory', 'notAnswering', 'high_value', 'value_above_50k', 'movingSlow',
  'underDiscussion', 'confirm', 'last_comment_within_5h', 'last_comment_within_10h',
  'last_comment_older_5h',
] as const;
export type AnalysisField = typeof ANALYSIS_FIELDS[number];

export interface AnalysisFilter {
  field: AnalysisField;
  reverse: boolean;
}

export interface QuoteNotePreview {
  id: string;
  author: string;
  text: string;
  at: string;
  /** Next follow-up promised on this note (ISO); '' = none. */
  nextFollowUpAt?: string;
}

/** Stored QuoteAnalysis row (D1 booleans are 0/1 integers). */
export interface DbQuoteAnalysis {
  quoteId: string;
  noteId: string;
  attemptNoteId: string;
  attempts: number;
  nextRetryAt: string;
  error: string;
  analyzedAt: string;
  updatedAt: string;
  model: string;
  meaningfulUpdate: number;
  notAnswering: number;
  underDiscussion: number;
  confirm: number;
  confirmDate: string;
  reasoning: string;
  summary: string;
  intentScore: number;
  salesAgent: string;
}

export type AnalysisState = 'none' | 'pending' | 'ready' | 'failed';

export type AnalysisFlags = Record<AnalysisField, boolean>;

export interface QuoteAnalysisView {
  state: AnalysisState;
  stale: boolean;
  analyzedAt: string;
  model: string;
  /** Stored raw meaningful verdict (for a "stale update" badge). */
  meaningfulUpdate: boolean;
  confirmDate: string;
  reasoning: string;
  summary: string;
  intentScore: number;
  salesAgent: string;
  error: string;
  note: (QuoteNotePreview & { ageHours: number }) | null;
  flags: AnalysisFlags;
}

export const ANALYSIS_HOUR_MS = 3_600_000;
export const ANALYSIS_STALE_MS = 48 * ANALYSIS_HOUR_MS;
export const ANALYSIS_SLOW_MS = 5 * 86_400_000;
export const ANALYSIS_HIGH_VALUE = 80_000;
export const ANALYSIS_ABOVE_50K = 50_000;

const FIELD_SET = new Set<string>(ANALYSIS_FIELDS);
const IST_OFFSET_MS = 330 * 60_000;
const istDay = (ms: number) => new Date(ms + IST_OFFSET_MS).toISOString().slice(0, 10);

/** `field` or `field:1` = positive, `field:0` = reversed. Unknown tokens are
 *  ignored; the last token for a field wins. */
export function parseAnalysisFilters(raw: unknown): AnalysisFilter[] {
  const parts: unknown[] = Array.isArray(raw)
    ? raw.flatMap((v) => (v && typeof v === 'object' ? [v] : String(v ?? '').split(',')))
    : String(raw ?? '').split(',');
  const out = new Map<AnalysisField, boolean>();
  for (const part of parts) {
    if (part && typeof part === 'object') {
      const o = part as { field?: unknown; reverse?: unknown };
      const field = String(o.field ?? '');
      if (!FIELD_SET.has(field)) continue;
      out.set(field as AnalysisField, !!o.reverse);
      continue;
    }
    const token = String(part ?? '').trim();
    if (!token) continue;
    const [field, value = '1'] = token.split(':');
    if (!FIELD_SET.has(field)) continue;
    const reverse = value === '0' || value === 'false' || value === 'rev';
    out.set(field as AnalysisField, reverse);
  }
  return [...out.entries()].map(([field, reverse]) => ({ field, reverse }));
}

export function serializeAnalysisFilters(filters: readonly AnalysisFilter[]): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const f of filters ?? []) {
    if (!FIELD_SET.has(f.field) || seen.has(f.field)) continue;
    seen.add(f.field);
    out.push(`${f.field}:${f.reverse ? '0' : '1'}`);
  }
  return out.join(',');
}

function confirmFresh(date: unknown, now: number): boolean {
  const d = String(date ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  const today = istDay(now);
  const earliest = istDay(now - 2 * 86_400_000);
  return d >= earliest && d <= today;
}

const EMPTY_FLAGS = (): AnalysisFlags => ({
  satisfactory: false, notAnswering: false, high_value: false, value_above_50k: false,
  movingSlow: false, underDiscussion: false, confirm: false,
  last_comment_within_5h: false, last_comment_within_10h: false, last_comment_older_5h: false,
});

/** Effective read-time view: verdict matched to the latest note, age-aware. */
export function buildQuoteAnalysisView(input: {
  quoteId: string;
  status?: string;
  createdAt: string;
  total: number;
  latestNote?: QuoteNotePreview | null;
  row?: DbQuoteAnalysis | null;
}, now = Date.now()): QuoteAnalysisView {
  const note = input.latestNote && input.latestNote.id ? input.latestNote : null;
  const row = input.row ?? null;
  const noteMs = note ? Date.parse(note.at) : NaN;
  const ageMs = Number.isFinite(noteMs) ? Math.max(0, now - noteMs) : Infinity;
  const ready = !!note && !!row && row.noteId === note.id;
  const stale = !!note && ageMs > ANALYSIS_STALE_MS;
  const failed = !!note && !ready && !!row && row.attemptNoteId === note.id && !!row.error;
  const state: AnalysisState = !note ? 'none' : ready ? 'ready' : failed ? 'failed' : 'pending';

  const flags = EMPTY_FLAGS();
  const total = Number(input.total) || 0;
  const createdMs = Date.parse(String(input.createdAt ?? ''));
  flags.high_value = total > ANALYSIS_HIGH_VALUE;
  flags.value_above_50k = total > ANALYSIS_ABOVE_50K;
  flags.movingSlow = Number.isFinite(createdMs) && now - createdMs > ANALYSIS_SLOW_MS;
  flags.last_comment_within_5h = !!note && ageMs <= 5 * ANALYSIS_HOUR_MS;
  flags.last_comment_within_10h = !!note && ageMs <= 10 * ANALYSIS_HOUR_MS;
  flags.last_comment_older_5h = !note || ageMs > 5 * ANALYSIS_HOUR_MS;

  if (ready && row) {
    flags.satisfactory = !!row.meaningfulUpdate && !stale;
    flags.notAnswering = !!row.notAnswering;
    flags.underDiscussion = !!row.underDiscussion;
    flags.confirm = !!row.confirm && !stale && confirmFresh(row.confirmDate, now);
  }

  return {
    state, stale,
    analyzedAt: ready ? row!.analyzedAt || '' : '',
    model: ready ? row!.model || '' : '',
    meaningfulUpdate: ready ? !!row!.meaningfulUpdate : false,
    confirmDate: ready && flags.confirm ? row!.confirmDate || '' : '',
    reasoning: ready ? row!.reasoning || '' : '',
    summary: ready ? row!.summary || '' : '',
    intentScore: ready ? Number(row!.intentScore) || 0 : 0,
    salesAgent: ready && row!.salesAgent ? row!.salesAgent : note?.author || 'Unassigned',
    error: failed ? row!.error || '' : '',
    note: note ? { ...note, ageHours: Number.isFinite(ageMs) ? ageMs / ANALYSIS_HOUR_MS : 0 } : null,
    flags,
  };
}

interface AnalysisMetaShape {
  total: number;
  createdAt: string;
  latestNote?: QuoteNotePreview | null;
  analysis?: QuoteAnalysisView;
}

/** Flags for a quote-list meta row. Falls back for legacy/manual rows that
 *  predate the analysis fields (no note = no meaningful update). */
export function quoteMetaAnalysisFlags(row: AnalysisMetaShape, now = Date.now()): AnalysisFlags {
  if (row.analysis?.flags) return row.analysis.flags;
  const total = Number(row.total) || 0;
  const createdMs = Date.parse(String(row.createdAt ?? ''));
  const noteMs = row.latestNote?.at ? Date.parse(row.latestNote.at) : NaN;
  const ageMs = Number.isFinite(noteMs) ? Math.max(0, now - noteMs) : Infinity;
  const flags = EMPTY_FLAGS();
  flags.high_value = total > ANALYSIS_HIGH_VALUE;
  flags.value_above_50k = total > ANALYSIS_ABOVE_50K;
  flags.movingSlow = Number.isFinite(createdMs) && now - createdMs > ANALYSIS_SLOW_MS;
  flags.last_comment_within_5h = !!row.latestNote?.id && ageMs <= 5 * ANALYSIS_HOUR_MS;
  flags.last_comment_within_10h = !!row.latestNote?.id && ageMs <= 10 * ANALYSIS_HOUR_MS;
  flags.last_comment_older_5h = !row.latestNote?.id || ageMs > 5 * ANALYSIS_HOUR_MS;
  return flags;
}

/** Every active analysis rule must match. `omitField` lets one tile's count
 *  ignore its own filter while still honouring the others. */
export function analysisMatches(
  row: AnalysisMetaShape,
  filters: readonly AnalysisFilter[] | undefined,
  now = Date.now(),
  omitField?: AnalysisField,
): boolean {
  if (!filters || filters.length === 0) return true;
  const flags = quoteMetaAnalysisFlags(row, now);
  for (const f of filters) {
    if (f.field === omitField) continue;
    if (f.field === 'satisfactory' && (row.analysis?.state === 'pending' || row.analysis?.state === 'failed')) {
      return false; // awaiting verdict is neither Satisfactory nor Unsatisfactory
    }
    const value = flags[f.field];
    if (f.reverse ? value : !value) return false;
  }
  return true;
}

