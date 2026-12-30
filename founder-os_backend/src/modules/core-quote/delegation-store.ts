// core-quote/delegation-store.ts — reads for current delegate + append-only history.
import type { QuoteDelegation, QuoteDelegationEvent, QuoteDelegationView } from './delegation-types';

type Db = D1Database;

const s = (v: unknown) => String(v ?? '');
const n = (v: unknown) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };

export function toDelegation(r: any): QuoteDelegation {
  return {
    quoteId: s(r.quoteId),
    delegateMemberId: s(r.delegateMemberId),
    delegateUserId: s(r.delegateUserId),
    delegateName: s(r.delegateName),
    delegateDesignation: s(r.delegateDesignation),
    delegatedByUserId: s(r.delegatedByUserId),
    delegatedByName: s(r.delegatedByName),
    remark: s(r.remark),
    delegatedAt: s(r.delegatedAt),
    version: n(r.version),
    updatedAt: s(r.updatedAt),
  };
}

function toEvent(r: any): QuoteDelegationEvent {
  return {
    id: s(r.id), quoteId: s(r.quoteId),
    action: s(r.action) === 're_delegated' ? 're_delegated' : s(r.action) === 'closed' ? 'closed' : 'escalated',
    fromMemberId: s(r.fromMemberId), fromUserId: s(r.fromUserId), fromName: s(r.fromName),
    toMemberId: s(r.toMemberId), toUserId: s(r.toUserId), toName: s(r.toName),
    toDesignation: s(r.toDesignation), actorUserId: s(r.actorUserId), actorName: s(r.actorName),
    remark: s(r.remark), createdAt: s(r.createdAt),
  };
}

export async function getQuoteDelegation(db: Db | undefined, quoteId: string): Promise<QuoteDelegation | null> {
  if (!db?.prepare || !quoteId) return null;
  try {
    const row: any = await db.prepare(
      `SELECT * FROM core_quote_delegation WHERE quoteId = ? LIMIT 1`,
    ).bind(quoteId).first();
    return row ? toDelegation(row) : null;
  } catch {
    return null;
  }
}

export async function listQuoteDelegationEvents(db: Db | undefined, quoteId: string): Promise<QuoteDelegationEvent[]> {
  if (!db?.prepare || !quoteId) return [];
  try {
    const res: any = await db.prepare(
      `SELECT * FROM core_quote_delegation_event WHERE quoteId = ? ORDER BY createdAt DESC, id DESC`,
    ).bind(quoteId).all();
    return ((res?.results ?? []) as any[]).map(toEvent);
  } catch {
    return [];
  }
}

export async function getQuoteDelegationView(db: Db | undefined, quoteId: string): Promise<QuoteDelegationView> {
  const [current, history] = await Promise.all([
    getQuoteDelegation(db, quoteId),
    listQuoteDelegationEvents(db, quoteId),
  ]);
  return { current, history };
}

/** Current delegates for a page of quotations (one query, never N+1). */
export async function currentDelegationsForQuotes(
  db: Db | undefined, quoteIds: string[],
): Promise<Map<string, QuoteDelegation>> {
  const ids = [...new Set((quoteIds ?? []).filter(Boolean))];
  const out = new Map<string, QuoteDelegation>();
  if (!db?.prepare || !ids.length) return out;
  try {
    const res: any = await db.prepare(
      `SELECT * FROM core_quote_delegation WHERE quoteId IN (${ids.map(() => '?').join(',')})`,
    ).bind(...ids).all();
    for (const row of (res?.results ?? []) as any[]) {
      const rowId = s(row.quoteId);
      if (rowId) out.set(rowId, toDelegation(row));
    }
  } catch { /* pre-migration fallback */ }
  return out;
}

/** The signed-in user's open queue count (sent quotations only). */
export async function countDelegatedToMe(db: Db | undefined, userId: string): Promise<number> {
  if (!db?.prepare || !userId) return 0;
  try {
    const row: any = await db.prepare(
      `SELECT COUNT(*) AS c
         FROM core_quote_delegation d
         JOIN core_quote cq ON cq.id = d.quoteId
        WHERE d.delegateUserId = ? AND cq.status = 'sent'`,
    ).bind(userId).first();
    return n(row?.c);
  } catch {
    return 0;
  }
}
