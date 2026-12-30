// core-quote/delegation.ts — escalate / re-delegate a sent quotation.
//
// Current delegate + append-only event + core_log commit in ONE D1 batch with
// an optimistic version guard. History and remarks are visible on the quote.
import { logStatement } from '../../shared/core-log';
import { prisma } from '../../shared/prisma';
import { notifyUsers } from '../core/notify';
import { buildQuoteEntry } from './audit';
import { asConflict } from './commit';
import { assertDelegatableQuote, cleanDelegationRemark, delegationAction, delegationConflict } from './delegation-pure';
import { eligibleDelegates } from './delegation-resolve';
import { getQuoteDelegation, getQuoteDelegationView, listQuoteDelegationEvents } from './delegation-store';
import { getQuote } from './store';
import type { QuoteDelegationEvent, QuoteDelegationView } from './delegation-types';

const models = () => prisma as any;
const bind = (d1: any, st: { sql: string; params: any[] }) => d1.prepare(st.sql).bind(...st.params);

export interface DelegationActor {
  userId: string;
  name: string;
}

export async function escalateQuote(
  d1: any,
  input: { quoteId: string; userId?: unknown; memberId?: unknown; remark?: unknown; expectedVersion?: unknown },
  actor: DelegationActor,
): Promise<QuoteDelegationView> {
  const quoteId = String(input.quoteId ?? '').trim();
  const quote = await getQuote(d1, quoteId);
  if (!quote) throw Object.assign(new Error('quotation not found'), { status: 404 });
  assertDelegatableQuote(quote.status);
  const remark = cleanDelegationRemark(input.remark);
  const current = await getQuoteDelegation(d1, quoteId);
  const claimedVersion = input.expectedVersion === undefined
    ? (current?.version ?? 0) : Number(input.expectedVersion);
  if (!Number.isFinite(claimedVersion) || claimedVersion !== (current?.version ?? 0)) {
    throw delegationConflict();
  }
  const userId = String(input.userId ?? '').trim();
  const memberId = String(input.memberId ?? '').trim();
  const target = (await eligibleDelegates(d1)).find((candidate) =>
    userId ? candidate.userId === userId : !!memberId && candidate.memberId === memberId);
  if (!target) {
    throw Object.assign(new Error('Choose an active employee or MD/management login with quotation access'), { status: 400 });
  }
  if (target.userId === String(actor.userId ?? '')) {
    throw Object.assign(new Error('You cannot escalate a quotation to yourself'), { status: 400 });
  }
  if (current && ((!!target.memberId && current.delegateMemberId === target.memberId) || current.delegateUserId === target.userId)) {
    throw Object.assign(new Error(`This quotation is already escalated to ${current.delegateName || target.name}`), { status: 400 });
  }

  const now = new Date().toISOString();
  const action = delegationAction(!!current);
  const next = {
    quoteId,
    delegateMemberId: target.memberId,
    delegateUserId: target.userId,
    delegateName: target.name,
    delegateDesignation: target.designation,
    delegatedByUserId: String(actor.userId ?? ''),
    delegatedByName: String(actor.name ?? ''),
    remark,
    delegatedAt: now,
    version: (current?.version ?? 0) + 1,
    updatedAt: now,
  };
  const event: QuoteDelegationEvent = {
    id: crypto.randomUUID(), quoteId, action,
    fromMemberId: current?.delegateMemberId ?? '', fromUserId: current?.delegateUserId ?? '',
    fromName: current?.delegateName ?? '',
    toMemberId: target.memberId, toUserId: target.userId,
    toName: target.name, toDesignation: target.designation,
    actorUserId: String(actor.userId ?? ''), actorName: String(actor.name ?? ''),
    remark, createdAt: now,
  };
  const guard = current
    ? d1.prepare(
      `SELECT json(CASE WHEN EXISTS (SELECT 1 FROM core_quote_delegation WHERE quoteId = ? AND version = ?)
        THEN '1' ELSE 'quote-delegation-changed' END) AS ok`,
    ).bind(quoteId, current.version)
    : d1.prepare(
      `SELECT json(CASE WHEN NOT EXISTS (SELECT 1 FROM core_quote_delegation WHERE quoteId = ?)
        THEN '1' ELSE 'quote-delegation-changed' END) AS ok`,
    ).bind(quoteId);
  const currentStatement = current
    ? bind(d1, models().coreQuoteDelegation.updateStatement({
      where: { quoteId },
      data: {
        delegateMemberId: next.delegateMemberId, delegateUserId: next.delegateUserId,
        delegateName: next.delegateName, delegateDesignation: next.delegateDesignation,
        delegatedByUserId: next.delegatedByUserId, delegatedByName: next.delegatedByName,
        remark: next.remark, delegatedAt: next.delegatedAt, version: next.version, updatedAt: next.updatedAt,
      },
    }))
    : bind(d1, models().coreQuoteDelegation.createStatement({ data: next }));
  const entry = buildQuoteEntry({
    quoteId, quoteNo: quote.quoteNo,
    eventType: action === 're_delegated' ? 'quote.re_delegated' : 'quote.escalated',
    actorName: actor.name, source: 'UI',
    from: current?.delegateName ?? '', to: target.name, note: remark,
    changes: { delegateMemberId: target.memberId, delegateName: target.name, remark },
  });
  try {
    await d1.batch([
      guard,
      logStatement(d1, entry),
      currentStatement,
      bind(d1, models().coreQuoteDelegationEvent.createStatement({ data: event })),
    ]);
  } catch (e) {
    if (/malformed JSON/i.test(String((e as any)?.message ?? e))) throw delegationConflict();
    throw asConflict(e);
  }

  // Pull-model bell notification for HR-linked recipients (never blocks the write).
  // Rosterless MD logins still receive the live quote event/queue.
  if (target.memberId) {
    await notifyUsers([{
      employeeId: target.memberId,
      title: action === 're_delegated' ? 'Quotation re-delegated to you' : 'Quotation escalated to you',
      body: `${quote.quoteNo} · ${quote.clientName} — ${remark}`,
      entityType: 'quotation', entityId: quoteId,
    }], String(actor.userId ?? '')).catch(() => 0);
  }
  return { current: next, history: await listQuoteDelegationEvents(d1, quoteId) };
}

/** A quotation accepted or declined closes its active delegation (history stays). */
export async function closeQuoteDelegation(
  d1: any, quoteId: string, actorName: string, reason: string,
): Promise<boolean> {
  const current = await getQuoteDelegation(d1, quoteId);
  if (!current) return false;
  const now = new Date().toISOString();
  const event: QuoteDelegationEvent = {
    id: crypto.randomUUID(), quoteId, action: 'closed',
    fromMemberId: current.delegateMemberId, fromUserId: current.delegateUserId, fromName: current.delegateName,
    toMemberId: '', toUserId: '', toName: '', toDesignation: '',
    actorUserId: '', actorName: String(actorName ?? ''), remark: String(reason ?? ''), createdAt: now,
  };
  const guard = d1.prepare(
    `SELECT json(CASE WHEN EXISTS (SELECT 1 FROM core_quote_delegation WHERE quoteId = ? AND version = ?)
      THEN '1' ELSE 'quote-delegation-changed' END) AS ok`,
  ).bind(quoteId, current.version);
  const quote = await getQuote(d1, quoteId).catch(() => null);
  const entry = buildQuoteEntry({
    quoteId, quoteNo: quote?.quoteNo ?? '', eventType: 'quote.delegation_closed',
    actorName: String(actorName ?? ''), source: 'SYSTEM',
    from: current.delegateName, note: String(reason ?? ''),
  });
  try {
    await d1.batch([
      guard,
      logStatement(d1, entry),
      bind(d1, models().coreQuoteDelegationEvent.createStatement({ data: event })),
      bind(d1, models().coreQuoteDelegation.deleteManyStatement({ where: { quoteId } })),
    ]);
    return true;
  } catch {
    return false;
  }
}

export { getQuoteDelegationView };
