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
  user('u_mgmt', 'mgmt@example.com', 'Management Login');
  user('u_md', 'md@example.com', 'MD Login');
  for (const key of ['telecalling', 'sales-head', 'master-data', 'enquiry-management']) {
    insertRow(sql, 'auth_scope', { key, label: key, description: key });
  }
  const scope = (userId, scopeKey) => insertRow(sql, 'auth_user_scope', { userId, scopeKey });
  scope('u_actor', 'telecalling');
  scope('u_bob', 'telecalling');
  scope('u_sh', 'sales-head');
  scope('u_no', 'master-data');
  scope('u_inactive', 'telecalling');
  scope('u_mgmt', 'enquiry-management');
  insertRow(sql, 'auth_role', { key: 'mdrole', label: 'MD', description: 'Managing Director', position: 'MD' });
  insertRow(sql, 'auth_role_scope', { roleKey: 'mdrole', scopeKey: 'enquiry-management' });
  insertRow(sql, 'auth_user_role', { userId: 'u_md', roleKey: 'mdrole' });

  const member = (id, name, email, active = 1, extra = {}) => insertRow(sql, 'HumanResourcesMember', {
    id, name, email, loginEmail: email, designation: 'Team Member', department: 'Sales',
    active, deleted: 0, order: 1, ...extra,
  });
  member('m_actor', 'Actor Employee', 'actor@example.com', 1, { designation: 'Sales Agent' });
  member('m_bob', 'Bob Employee', 'bob@example.com', 1, { designation: 'Sales Manager' });
  member('m_sh', 'Head Employee', 'head@example.com', 1, { designation: 'Sales Head' });
  member('m_no', 'No Access Employee', 'noperm@example.com', 1);
  member('m_inactive', 'Inactive Employee', 'inactive@example.com', 0);
  member('m_mgmt', 'Management Employee', 'mgmt@example.com', 1, { designation: 'Management' });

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
  it('lists quotation/management employees plus rosterless MD logins', async () => {
    const { db } = seed();
    const list = await m.eligibleDelegates(db, 'u_actor');
    assert.deepEqual(list.map((d) => d.userId).sort(), ['u_bob', 'u_md', 'u_mgmt', 'u_sh']);
    assert.equal(list.find((d) => d.userId === 'u_bob').designation, 'Sales Manager');
    assert.equal(list.find((d) => d.userId === 'u_mgmt').memberId, 'm_mgmt');
    const md = list.find((d) => d.userId === 'u_md');
    assert.equal(md.memberId, '', 'MD may have no Employee Master row');
    assert.equal(md.designation, 'MD');
    assert.ok(!list.some((d) => d.userId === 'u_no'), 'no quotation/management access');
    assert.ok(!list.some((d) => d.userId === 'u_inactive'), 'inactive employee');
    assert.ok(!list.some((d) => d.userId === 'u_actor'), 'caller is never offered');
  });

  it('escalates to a rosterless MD and a management-only employee by user id', async () => {
    const { sql, db } = seed();
    const md = await m.escalateQuote(db, {
      quoteId: 'q1', userId: 'u_md', remark: 'MD review needed before the final commitment.', expectedVersion: 0,
    }, actor);
    assert.equal(md.current.delegateUserId, 'u_md');
    assert.equal(md.current.delegateMemberId, '');
    assert.equal(md.current.delegateName, 'MD Login');
    assert.equal(await m.countDelegatedToMe(db, 'u_md'), 1);
    assert.equal(sql.prepare(`SELECT COUNT(*) AS c FROM core_notification`).get().c, 0, 'no roster bell for a rosterless MD');

    const mgmt = await m.escalateQuote(db, {
      quoteId: 'q2', userId: 'u_mgmt', remark: 'Management follow-up on the buyer query.', expectedVersion: 0,
    }, actor);
    assert.equal(mgmt.current.delegateMemberId, 'm_mgmt');
    assert.equal(await m.countDelegatedToMe(db, 'u_mgmt'), 1);
    assert.equal(sql.prepare(`SELECT COUNT(*) AS c FROM core_notification WHERE employeeId = 'm_mgmt'`).get().c, 1);
  });

  it('escalates with a mandatory remark, queues only for the delegate, and re-delegates with full history', async () => {
    const { sql, db } = seed();
    await assert.rejects(
      m.escalateQuote(db, { quoteId: 'q1', memberId: 'm_bob', remark: '   ', expectedVersion: 0 }, actor),
      /delegation remark/i,
    );
    await assert.rejects(
      m.escalateQuote(db, { quoteId: 'q1', memberId: 'm_no', remark: 'Need help', expectedVersion: 0 }, actor),
      /quotation access/i,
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
    assert.match(route, /'\/api\/core-quotes\/delegated-to-me\/count'/);
    assert.match(route, /'\/api\/core-quotes\/:id\/escalate'/);
    assert.match(route, /await viewerReadOr403\(c\)/);
    const scopes = be('modules/core-quote/scopes.ts');
    assert.match(scopes, /canReadQuotes[\s\S]*has\('enquiry-management'\)/);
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
    assert.match(drawer, /<QuoteDelegationIndicator/);
    assert.doesNotMatch(drawer, /<QuoteDelegationHistory/, 'history never sits above the document');
    assert.match(drawer, /<EscalateQuoteModal/);
    assert.match(drawer, /canWrite/);
    const indicator = fe('components/core-quote/QuoteDelegationIndicator.tsx');
    assert.match(indicator, /<Modal/);
    assert.match(indicator, /<QuoteDelegationHistory/);
    const modal = fe('components/core-quote/EscalateQuoteModal.tsx');
    assert.match(modal, /fetchEligibleDelegates/);
    assert.match(modal, /Delegation remark/);
    assert.match(modal, /escalateQuote\(quoteId/);
    assert.match(modal, /userId: targetUserId/);
  });

  it('shows the live delegated count on the main Quotes tab and opens Management quotes on it', () => {
    const tabs = fe('sales/tabs.ts');
    assert.match(tabs, /useDelegatedToMeCount/);
    assert.match(tabs, /key: "quotation"[\s\S]*count: delegatedToMe/);
    assert.match(fe('components/SalesWorkspace.tsx'), /count: t\.count/);
    assert.match(fe('views/workspace/SalesHeadDashboard.tsx'), /count: t\.count/);
    const panel = fe('components/management-panel/ManagementPanel.tsx');
    assert.match(panel, /useDelegatedToMeCount/);
    assert.match(panel, /key: "quotes"[\s\S]*count: delegatedToMe/);
    assert.match(panel, /<QuotationBoard preferEscalated/);
    const board = fe('components/core-quote/QuotationBoard.tsx');
    assert.match(board, /preferEscalated/);
    assert.match(board, /setTab\("delegated"\)/);
    assert.match(fe('core-quote/useDelegatedToMeCount.ts'), /fetchDelegatedToMeCount/);
  });
});
