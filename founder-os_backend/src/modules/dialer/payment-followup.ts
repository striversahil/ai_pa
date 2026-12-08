// ── Auto dialer: payment follow-up picking ──────────────────────────────────
// The Controller's payment window is retired (2026-12-08): a Payment Follow up
// is now a dialer campaign (modules/campaigns). This file keeps the one rule
// set that decides WHO a payment run calls, so the campaign engine and the
// guard read the same predicate.
import { last10 } from './pure';
import type { CustomerAgeingRow } from '../../automations/debtors-tracker/types';

type Db = D1Database;

export function isDisputed(row: CustomerAgeingRow): boolean {
  return row.situation === 'DISPUTED' || /\bdisput(?:e|ed)\b/i.test(String(row.situationRemarks ?? ''));
}

/** Overdue clients for one region, promised-today/oldest due first, one row per number. */
export function pickPaymentRows(rows: CustomerAgeingRow[], region: string, today: string): CustomerAgeingRow[] {
  const seen = new Set<string>();
  const picked: CustomerAgeingRow[] = [];
  for (const row of rows) {
    const key = last10(row.phone);
    if (!key || seen.has(key)) continue;
    if (String(row.region || '') !== region) continue;
    if (Number(row.grossDue ?? 0) <= 0.005) continue;
    if (isDisputed(row)) continue;
    seen.add(key);
    picked.push(row);
  }
  const todayRank = (row: CustomerAgeingRow): number => {
    const p = String(row.promisedDate || '');
    if (!p) return 2;
    return p <= today ? 0 : 1;
  };
  return picked.sort((a, b) => {
    const rank = todayRank(a) - todayRank(b);
    if (rank !== 0) return rank;
    const pa = String(a.promisedDate || '9999-12-31');
    const pb = String(b.promisedDate || '9999-12-31');
    if (pa !== pb) return pa < pb ? -1 : 1;
    return Number(b.grossDue ?? 0) - Number(a.grossDue ?? 0);
  });
}

/** Debtors customerKey → Customer Master id (the call log + drawer link). */
export async function masterIdsFor(db: Db, keys: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (let i = 0; i < keys.length; i += 50) {
    const slice = keys.slice(i, i + 50);
    const res: any = await db.prepare(
      `SELECT customerKey, masterCustomerId FROM PaymentCustomer WHERE customerKey IN (${slice.map(() => '?').join(',')})`,
    ).bind(...slice).all().catch(() => ({ results: [] }));
    for (const row of (res?.results ?? []) as any[]) out.set(String(row.customerKey), String(row.masterCustomerId ?? ''));
  }
  return out;
}
