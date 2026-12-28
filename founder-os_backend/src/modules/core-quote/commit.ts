// core-quote/commit.ts — a quotation change is ONE D1 batch (2026-12-23).
//
// The header, its lines, the status note and the audit row used to be separate
// writes: a failure between them left a quotation with no lines, or a Sales
// Order whose quotation still read "sent". Everything now commits together or
// not at all. core_quote* statements are built by the model layer (core-guard).
import { logStatement, type LogEntry } from '../../shared/core-log';
import { prisma } from '../../shared/prisma';
import { httpError } from './pure';
import { itemRow } from './store';
import type { CoreQuote, CoreQuoteItem, QuoteComment } from './types';

const models = () => prisma as any;
const bind = (d1: any, st: { sql: string; params: any[] }) => d1.prepare(st.sql).bind(...st.params);

export const insertHeader = (d1: any, header: CoreQuote & { itemsJson: string }) =>
  bind(d1, models().coreQuote.createStatement({ data: header }));

export const updateHeader = (d1: any, id: string, data: Record<string, unknown>) =>
  bind(d1, models().coreQuote.updateStatement({ where: { id }, data }));

export const insertItems = (d1: any, quoteId: string, items: CoreQuoteItem[], now: string): any[] =>
  items.map((it) => bind(d1, models().coreQuoteItem.createStatement({ data: itemRow(quoteId, it, now) })));

/** Replace the live line rows (the whole list is the edit unit). */
export const replaceItems = (d1: any, quoteId: string, items: CoreQuoteItem[], now: string): any[] => [
  bind(d1, models().coreQuoteItem.deleteManyStatement({ where: { quoteId } })),
  ...insertItems(d1, quoteId, items, now),
];

export const insertComment = (d1: any, c: QuoteComment) =>
  bind(d1, models().coreQuoteComment.createStatement({ data: c }));

/** Aborts the whole batch (json() raises on the text) unless `check` holds. */
const required = (d1: any, check: string, ...binds: unknown[]) =>
  d1.prepare(`SELECT json(CASE WHEN ${check} THEN '1' ELSE 'quote-changed' END) AS ok`).bind(...binds);

/** The quotation is still the version this change was computed from. */
export const stillCurrent = (d1: any, q: CoreQuote) =>
  required(d1, '(SELECT updatedAt FROM core_quote WHERE id = ?) = ?', q.id, q.updatedAt);

/** Nobody raised a quotation for this enquiry in the meantime. */
export const stillUnquoted = (d1: any, enquiryId: string) =>
  required(d1, `NOT EXISTS (SELECT 1 FROM core_quote WHERE enquiryId = ? AND status <> 'declined' AND COALESCE(zohoEstimateId, '') = '')`, enquiryId);

/** A create with no precondition (e.g. cloning an existing quotation). */
export const noGuard = (d1: any) => d1.prepare(`SELECT 1 AS ok`);

export async function commitQuote(d1: any, guard: any, entry: LogEntry, statements: any[]): Promise<void> {
  try {
    await d1.batch([guard, logStatement(d1, entry), ...statements]);
  } catch (e) { throw asConflict(e); }
}

export function asConflict(e: any): unknown {
  return /malformed JSON/i.test(String(e?.message ?? e))
    ? httpError('Someone else changed this quotation at the same moment — nothing was saved. Please reload and try again.', 409)
    : e;
}
