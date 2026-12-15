/**
 * Dispatch cash ledger — simple in/out cash report for the dispatch floor.
 *
 * One row per movement; the running balance is derived server-side ordered by
 * (day, createdAt). Opening balance = kind 'opening' rows; credits/top-ups =
 * direction 'in'. Writes bust the accounts dashboard KV cache.
 */
import { prisma } from '../../shared/prisma';
import { commitWith } from '../../shared/commit';
import { getD1Database } from '../../shared/prisma-d1';
import { invalidateAccountsCache, istDateStr } from './service';
import { logAccounts, accountsEntry } from './audit';
import {
  CASH_IMPORT_MAX_ROWS, cashDedupeKey, cashEntryFor, parseCashSheet,
} from './cash-import';

export interface CashEntry {
  id: string;
  day: string;
  direction: 'in' | 'out';
  kind: string;
  amount: number;
  party: string;
  purpose: string;
  mode: string;
  ref: string;
  note: string;
  enteredBy: string;
  runningBalance: number;
  createdAt: string;
}

export interface CashSummary {
  opening: number;
  totalIn: number;
  totalOut: number;
  closing: number;
  count: number;
}

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function isDay(s: unknown): boolean {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
}

export function toCashEntry(row: any, running: number): CashEntry {
  return {
    id: String(row?.id ?? ''),
    day: String(row?.day ?? ''),
    direction: String(row?.direction) === 'in' ? 'in' : 'out',
    kind: String(row?.kind ?? 'expense'),
    amount: round2(Number(row?.amount) || 0),
    party: String(row?.party ?? ''),
    purpose: String(row?.purpose ?? ''),
    mode: String(row?.mode ?? ''),
    ref: String(row?.ref ?? ''),
    note: String(row?.note ?? ''),
    enteredBy: String(row?.enteredBy ?? ''),
    runningBalance: round2(running),
    createdAt: row?.createdAt instanceof Date ? row.createdAt.toISOString() : String(row?.createdAt ?? ''),
  };
}

export async function listCashEntries(limit = 1000): Promise<{ entries: CashEntry[]; summary: CashSummary }> {
  const rows: any[] = await (prisma as any).dispatchCashEntry.findMany({
    where: { deleted: false },
    orderBy: [{ day: 'asc' }, { createdAt: 'asc' }],
    take: Math.max(1, Math.min(2000, Math.floor(limit) || 1000)),
  }).catch(() => []);
  let running = 0;
  let opening = 0;
  let totalIn = 0;
  let totalOut = 0;
  const entries = rows.map((r) => {
    const amt = round2(Number(r?.amount) || 0);
    if (String(r?.direction) === 'in') {
      running = round2(running + amt);
      totalIn = round2(totalIn + amt);
      if (String(r?.kind) === 'opening') opening = round2(opening + amt);
    } else {
      running = round2(running - amt);
      totalOut = round2(totalOut + amt);
    }
    return toCashEntry(r, running);
  });
  // Newest first for the UI; running balance stays in chronological order.
  entries.reverse();
  return {
    entries,
    summary: { opening, totalIn, totalOut, closing: running, count: rows.length },
  };
}

function cleanCashInput(input: any, partial: boolean) {
  const data: Record<string, unknown> = {};
  if (input.day !== undefined) {
    const d = String(input.day || '').slice(0, 10);
    if (!isDay(d)) throw new Error('day must be YYYY-MM-DD');
    data.day = d;
  } else if (!partial) {
    data.day = istDateStr();
  }
  if (input.direction !== undefined) {
    const dir = String(input.direction).toLowerCase();
    if (dir !== 'in' && dir !== 'out') throw new Error("direction must be 'in'|'out'");
    data.direction = dir;
  } else if (!partial) {
    data.direction = 'out';
  }
  if (input.kind !== undefined) {
    const k = String(input.kind).toLowerCase().slice(0, 20) || 'expense';
    if (!['opening', 'credit', 'expense', 'other'].includes(k)) throw new Error('kind must be opening|credit|expense|other');
    data.kind = k;
  } else if (!partial) {
    data.kind = 'expense';
  }
  if (input.amount !== undefined) {
    const n = Number(input.amount);
    if (!Number.isFinite(n) || n <= 0) throw new Error('amount must be > 0');
    data.amount = round2(n);
  } else if (!partial) {
    throw new Error('amount is required');
  }
  for (const f of ['party', 'purpose', 'mode', 'ref', 'note'] as const) {
    if ((input as any)[f] !== undefined) data[f] = String((input as any)[f] ?? '').slice(0, 300);
  }
  if (!partial && !String((data.purpose ?? '') || (data.party ?? '')).trim()) {
    throw new Error('purpose or party is required');
  }
  return data;
}

export async function createCashEntry(input: any, enteredBy: string | null): Promise<CashEntry> {
  const data = cleanCashInput(input || {}, false);
  const full: any = {
    id: crypto.randomUUID(),
    ...(data as any),
    party: String((data as any).party ?? ''),
    purpose: String((data as any).purpose ?? ''),
    enteredBy: String(enteredBy || '').slice(0, 200),
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  const logInput = {
    entityType: 'cash' as const, entityId: String(full.id), refLabel: String(full.party ?? ''),
    eventType: 'accounts.cash_posted' as const, actorName: String(enteredBy || ''), source: 'UI' as const,
    note: String(full.purpose ?? '') || undefined,
    to: String(full.direction === 'in' ? 'in' : 'out'),
    changes: { amount: full.amount ?? null, kind: full.kind ?? '' },
  };
  const model: any = (prisma as any).dispatchCashEntry;
  const db = getD1Database();
  if (db && typeof model.createStatement === 'function') {
    // Log-first (P1-3): the cash row and its core_log entry commit in ONE batch.
    const ins = model.createStatement({ data: full });
    await commitWith({ DB: db }, [accountsEntry(logInput)], [db.prepare(ins.sql).bind(...ins.params)], {});
  } else {
    // Postgres/Express or a shim without the helper: same write, best-effort log.
    await model.create({ data: full });
    await logAccounts(logInput).catch(() => {});
  }
  await invalidateAccountsCache();
  const { entries } = await listCashEntries();
  return entries.find((e) => e.id === String(full.id)) ?? toCashEntry(full, 0);
}

export async function updateCashEntry(id: string, input: any): Promise<CashEntry> {
  const existing: any = await (prisma as any).dispatchCashEntry.findUnique({
    where: { id: String(id) },
  }).catch(() => null);
  if (!existing || existing.deleted) throw new Error('cash entry not found');
  const data = cleanCashInput(input || {}, true);
  if (Object.keys(data).length === 0) throw new Error('nothing to update');
  const model: any = (prisma as any).dispatchCashEntry;
  const db = getD1Database();
  const logInput = {
    entityType: 'cash' as const, entityId: String(existing.id), refLabel: String((existing as any).party ?? ''),
    eventType: 'accounts.cash_updated' as const, source: 'UI' as const,
    changes: { fields: Object.keys(data) },
  };
  if (db && typeof model.updateStatement === 'function') {
    const u = model.updateStatement({ where: { id: String(existing.id) }, data: { ...data, updatedAt: new Date() } });
    await commitWith({ DB: db }, [accountsEntry(logInput)], [db.prepare(u.sql).bind(...u.params)], {});
  } else {
    await model.update({ where: { id: String(existing.id) }, data: { ...data, updatedAt: new Date() } });
    await logAccounts(logInput).catch(() => {});
  }
  await invalidateAccountsCache();
  const { entries } = await listCashEntries();
  const found = entries.find((e) => e.id === String(existing.id));
  if (!found) throw new Error('cash entry not found');
  return found;
}

export async function deleteCashEntry(id: string): Promise<void> {
  const existing: any = await (prisma as any).dispatchCashEntry.findUnique({
    where: { id: String(id) },
  }).catch(() => null);
  if (!existing || existing.deleted) throw new Error('cash entry not found');
  const model: any = (prisma as any).dispatchCashEntry;
  const db = getD1Database();
  const logInput = {
    entityType: 'cash' as const, entityId: String(existing.id), refLabel: String((existing as any).party ?? ''),
    eventType: 'accounts.cash_voided' as const, source: 'UI' as const,
  };
  if (db && typeof model.updateStatement === 'function') {
    const u = model.updateStatement({ where: { id: String(existing.id) }, data: { deleted: true, updatedAt: new Date() } });
    await commitWith({ DB: db }, [accountsEntry(logInput)], [db.prepare(u.sql).bind(...u.params)], {});
  } else {
    await model.update({ where: { id: String(existing.id) }, data: { deleted: true, updatedAt: new Date() } });
    await logAccounts(logInput).catch(() => {});
  }
  await invalidateAccountsCache();
}

export interface CashImportResult {
  created: number;
  skippedExisting: number;
  total: number;
  skipped: Array<{ line: number; reason: string }>;
}

/**
 * Book a pasted expense sheet (Excel copy) on ONE day. Every parsed row becomes
 * one `out`/`expense` entry whose amount is the sheet's SUB TOTAL — the charge
 * heads never add money. Rows identical to something already booked that day
 * are skipped, so a re-paste (or a retry after a partial failure) can never
 * double-book the cash. There is no import batch to undo; void an entry like
 * any other ledger row.
 */
export async function importCashExpenses(input: any, enteredBy: string | null): Promise<CashImportResult> {
  const day = String(input?.day || '').slice(0, 10);
  if (!isDay(day)) throw new Error('day must be YYYY-MM-DD');
  const text = String(input?.text ?? '');
  if (!text.trim()) throw new Error('Paste the expense sheet first');
  if (text.length > 1_000_000) throw new Error('Paste is too large — split the sheet');
  const preview = parseCashSheet(text);
  if (preview.problem) throw new Error(preview.problem);
  if (preview.rows.length === 0) throw new Error('No expense rows found in the paste');
  if (preview.rows.length > CASH_IMPORT_MAX_ROWS) {
    throw new Error(`This paste has ${preview.rows.length} expense rows — the cap is ${CASH_IMPORT_MAX_ROWS}. Split the sheet.`);
  }
  // Validate every row BEFORE writing any, so a bad line never leaves half a sheet booked.
  const drafts: Array<Record<string, unknown>> = preview.rows.map((row) => cleanCashInput(cashEntryFor(row, day), false));
  const existing: any[] = await (prisma as any).dispatchCashEntry.findMany({
    where: { deleted: false, day },
    take: 5000,
  }).catch(() => []);
  const booked = new Set(existing.map((row) => cashDedupeKey(row)));
  let created = 0;
  let skippedExisting = 0;
  let total = 0;
  for (const draft of drafts) {
    if (booked.has(cashDedupeKey(draft))) {
      skippedExisting += 1;
      continue;
    }
    await (prisma as any).dispatchCashEntry.create({
      data: {
        id: crypto.randomUUID(),
        ...draft,
        mode: '',
        party: String(draft.party ?? ''),
        purpose: String(draft.purpose ?? ''),
        enteredBy: String(enteredBy || '').slice(0, 200),
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });
    created += 1;
    total = round2(total + Number(draft.amount));
  }
  if (created > 0) await invalidateAccountsCache();
  return { created, skippedExisting, total, skipped: preview.skipped };
}
