// quote-delegation.test.mjs — Guard: quotation escalation (Escalate To /
// Escalated to me). One current delegate per sent quotation, mandatory
// remarks, append-only history, eligible Employee Master recipients, a
// self-scoped open queue, and closure when the quote leaves sent.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BACKEND_DIR, FRONTEND_SRC, bundleWorkerToFile } from './_bundle.mjs';
import { insertRow, sqliteD1 } from './_sqlite-d1.mjs';

const be = (...p) => readFileSync(join(BACKEND_DIR, 'src', ...p), 'utf8');
const fe = (...p) => readFileSync(join(FRONTEND_SRC, ...p), 'utf8');
const m = await import(pathToFileURL(await bundleWorkerToFile([
  ['initD1', 'shared/prisma-d1.ts'],
  ['escalateQuote, closeQuoteDelegation', 'modules/core-quote/delegation.ts'],
  ['eligibleDelegates', 'modules/core-quote/delegation-resolve.ts'],
  ['getQuoteDelegationView, countDelegatedToMe', 'modules/core-quote/delegation-store.ts'],
  ['listQuotes', 'modules/core-quote/store.ts'],
])).href);

const TABLES = [
  'core_quote', 'core_quote_item', 'core_quote_comment', 'core_quote_so_link', 'core_quote_attachment',
  'core_quote_delegation', 'core_quote_delegation_event', 'core_log', 'core_domain_event', 'core_notification', 'Enquiry',
  'Estimate', 'EstimateDetail', 'core_customer', 'ClientTypeRule', 'ClientSegment', 'Setting',
  'ClientLink', 'SalesRegion', 'SalesOrganization', 'CrmSalesOrder',
  'auth_user', 'auth_user_scope', 'auth_user_role', 'auth_scope', 'auth_role', 'auth_role_scope',
  'HumanResourcesMember', 'HumanResourcesShift', 'HumanResourcesSalaryTemplate',
];

function seed() {
  const { sql, db } = sqliteD1(TABLES);
  m.initD1({ DB: db });
  const user = (id, email, name, root = 0) => insertRow(sql, 'auth_user', {
    id, email, name, isRoot: root, createdAt: '2026-12-01T00:00:00.000Z',
  });
  user('u_actor', 'actor@example.com', 'Actor');
  user('u_bob', 'bob@example.com', 'Bob Login');
  user('u_sh', 'head@example.com', 'Sales Head Login');
  user('u_no', 'noperm@example.com', 'No Access Login');
  user('u_inactive', 'inactive@example.com', 'Inactive Login');
  for (const key of ['telecalling', 'sales-head', 'master-data']) {
    insertRow(sql, 'auth_scope', { key, label: key, description: key });
  }
  const scope = (userId, scopeKey) => insertRow(sql, 'auth_user_scope', { userId, scopeKey });
  scope('u_actor', 'telecalling');
  scope('u_bob', 'telecalling');
  scope('u_sh', 'sales-head');
  scope('u_no', 'master-data');
  scope('u_inactive', 'telecalling');

  const member = (id, name, email, active = 1, extra = {}) => insertRow(sql, 'HumanResourcesMember', {
    id, name, email, loginEmail: email, designation: 'Team Member', department: 'Sales',
    active, deleted: 0, order: 1, ...extra,
  });
  member('m_actor', 'Actor Employee', 'actor@example.com', 1, { designation: 'Sales Agent' });
  member('m_bob', 'Bob Employee', 'bob@example.com', 1, { designation: 'Sales Manager' });
  member('m_sh', 'Head Employee', 'head@example.com', 1, { designation: 'Sales Head' });
  member('m_no', 'No Access Employee', 'noperm@example.com', 1);
  member('m_inactive', 'Inactive Employee', 'inactive@example.com', 0);

  insertRow(sql, 'Enquiry', { id: 'e1', enquiryNumber: 'ENQ-1', estNumber: 'EST-1' });
  const base = {
    enquiryId: 'e1', customerId: '', createdAt: '2026-12-28T10:00:00.000Z',
    updatedAt: '2026-12-28T10:00:00.000Z', region: 'R1', org: '', total: 100,
  };
  insertRow(sql, 'core_quote', { id: 'q1', quoteNo: 'EST-26120001', clientName: 'Mill A', status: 'sent', ...base });
  insertRow(sql, 'core_quote', { id: 'q2', quoteNo: 'EST-26120002', clientName: 'Mill B', status: 'sent', ...base });
  return { sql, db };
}

const actor = { userId: 'u_actor', name: 'Actor Employee' };

describe('quotation escalation lifecycle', () => {
  it('lists only active Employee Master people whose existing login can view quotations', async () => {
    const { db } = seed();
    const list = await m.eligibleDelegates(db, 'u_actor');
    assert.deepEqual(list.map((d) => d.memberId).sort(), ['m_bob', 'm_sh']);
    assert.equal(list.find((d) => d.memberId === 'm_bob').designation, 'Sales Manager');
    assert.ok(!list.some((d) => d.memberId === 'm_no'), 'no quotation access');
    assert.ok(!list.some((d) => d.memberId === 'm_inactive'), 'inactive employee');
    assert.ok(!list.some((d) => d.userId === 'u_actor'), 'caller is never offered');
  });

  it('escalates with a mandatory remark, queues only for the delegate, and re-delegates with full history', async () => {
    const { sql, db } = seed();
    await assert.rejects(
      m.escalateQuote(db, { quoteId: 'q1', memberId: 'm_bob', remark: '   ', expectedVersion: 0 }, actor),
      /delegation remark/i,
    );
    await assert.rejects(
      m.escalateQuote(db, { quoteId: 'q1', memberId: 'm_no', remark: 'Need help', expectedVersion: 0 }, actor),
      /already has quotation access/i,
    );
    await assert.rejects(
      m.escalateQuote(db, { quoteId: 'q1', memberId: 'm_actor', remark: 'Mine', expectedVersion: 0 }, actor),
      /cannot escalate a quotation to yourself/i,
    );

    const first = await m.escalateQuote(db, {
      quoteId: 'q1', memberId: 'm_bob', remark: 'Client asked for revised freight terms; please follow up today.', expectedVersion: 0,
    }, actor);
    assert.equal(first.current.delegateMemberId, 'm_bob');
    assert.equal(first.current.version, 1);
    assert.equal(first.history[0].action, 'escalated');
    assert.equal(first.history[0].remark, 'Client asked for revised freight terms; please follow up today.');
    assert.equal(await m.countDelegatedToMe(db, 'u_bob'), 1);
    assert.equal(await m.countDelegatedToMe(db, 'u_actor'), 0);
    const bell = sql.prepare(`SELECT title, body FROM core_notification WHERE employeeId = 'm_bob'`).get();
    assert.equal(bell.title, 'Quotation escalated to you');
    assert.match(bell.body, /EST-26120001/);

    const queue = await m.listQuotes(db, { page: 1, limit: 10, offset: 0, q: '' }, {
      status: ['sent'], region: '', org: '', segment: '', delegatedToUserId: 'u_bob',
    }, 'u_bob');
    assert.deepEqual(queue.rows.map((r) => r.id), ['q1']);
    assert.equal(queue.rows[0].delegation.delegateName, 'Bob Employee');
    assert.equal(queue.delegatedToMeCount, 1);
    assert.equal(queue.facets.statusCounts.sent, 2, 'queue view never shrinks the global Sent tab count');

    await assert.rejects(
      m.escalateQuote(db, { quoteId: 'q1', memberId: 'm_sh', remark: 'Stale retry', expectedVersion: 0 }, actor),
      /changed at the same moment/i,
    );
    const second = await m.escalateQuote(db, {
      quoteId: 'q1', memberId: 'm_sh', remark: 'MD review needed before dispatch commitment.', expectedVersion: 1,
    }, { userId: 'u_bob', name: 'Bob Employee' });
    assert.equal(second.current.delegateMemberId, 'm_sh');
    assert.equal(second.current.version, 2);
    assert.equal(second.history.length, 2);
    assert.equal(second.history[0].action, 're_delegated');
    assert.equal(second.history[0].fromName, 'Bob Employee');
    assert.equal(second.history[0].toName, 'Head Employee');
    assert.equal(await m.countDelegatedToMe(db, 'u_bob'), 0);
    assert.equal(await m.countDelegatedToMe(db, 'u_sh'), 1);
    const audit = sql.prepare(`SELECT eventType FROM core_log WHERE entityId = 'q1' ORDER BY createdAt`).all().map((r) => r.eventType);
    assert.deepEqual(audit, ['quote.escalated', 'quote.re_delegated']);
  });

  it('closes the active delegation on completion and refuses new escalations after sent', async () => {
    const { sql, db } = seed();
    await m.escalateQuote(db, { quoteId: 'q1', memberId: 'm_bob', remark: 'Follow up with buyer.', expectedVersion: 0 }, actor);
    assert.equal(await m.closeQuoteDelegation(db, 'q1', 'Actor Employee', 'Quotation accepted'), true);
    const view = await m.getQuoteDelegationView(db, 'q1');
    assert.equal(view.current, null);
    assert.equal(view.history[0].action, 'closed');
    assert.equal(view.history[0].remark, 'Quotation accepted');
    assert.equal(await m.countDelegatedToMe(db, 'u_bob'), 0);

    await m.escalateQuote(db, { quoteId: 'q2', memberId: 'm_bob', remark: 'Follow up with buyer.', expectedVersion: 0 }, actor);
    sql.prepare(`UPDATE core_quote SET status = 'declined' WHERE id = 'q2'`).run();
    await assert.rejects(
      m.escalateQuote(db, { quoteId: 'q2', memberId: 'm_sh', remark: 'Too late', expectedVersion: 1 }, actor),
      /Only active sent quotations can be escalated/,
    );
  });
});

describe('quotation escalation wiring', () => {
  it('accept and decline close the delegation and the API is behind the quote access gate', () => {
    const svc = be('modules/core-quote/service.ts');
    assert.match(svc, /closeQuoteDelegation\(d1, id, actor, 'Quotation accepted'\)/);
    assert.match(svc, /closeQuoteDelegation\(d1, id, actor, 'Quotation declined'\)/);
    const route = be('worker/routes/core-quotes-admin.ts');
    assert.match(route, /'\/api\/core-quotes\/delegates'/);
    assert.match(route, /'\/api\/core-quotes\/:id\/escalate'/);
    assert.match(route, /await viewerOr403\(c\)/);
  });

  it('Quotes exposes the personal tab, shared modal and history, and list rows carry the delegate', () => {
    const board = fe('components/core-quote/QuotationBoard.tsx');
    assert.match(board, /label: "Escalated to me"/);
    assert.match(board, /delegatedToMe: tab === "delegated"/);
    assert.match(board, /<EscalateQuoteModal/);
    assert.match(board, /queueMode=\{tab === "delegated"\}/);
    const table = fe('components/core-quote/QuotationTable.tsx');
    assert.match(table, /Escalate To/);
    assert.match(table, /Re-delegate/);
    assert.match(table, /Delegated \/ reason/);
    const drawer = fe('components/core-quote/QuotationDrawer.tsx');
    assert.match(drawer, /<QuoteDelegationHistory/);
    assert.match(drawer, /<EscalateQuoteModal/);
    const modal = fe('components/core-quote/EscalateQuoteModal.tsx');
    assert.match(modal, /fetchEligibleDelegates/);
    assert.match(modal, /Delegation remark/);
    assert.match(modal, /escalateQuote\(quoteId/);
  });
});
