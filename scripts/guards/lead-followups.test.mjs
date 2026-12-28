// Guard: Quick Capture lead follow-up thread — validation, SQLite store,
// attachments/next-follow-up, enquiry mirror dedupe, summaries, UI wiring.
import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { bundleWorkerToFile, bundleToFile, BACKEND_DIR, FRONTEND_SRC } from './_bundle.mjs';
import { insertRow, sqliteD1 } from './_sqlite-d1.mjs';

const m = await import(pathToFileURL(await bundleWorkerToFile([
  ['parseFollowupInput', 'modules/lead-followups/parse.ts'],
  ['addLeadFollowup, listFollowups, mirrorLeadFollowupsToEnquiry, getCaptureLeadRef', 'modules/lead-followups/service.ts'],
  ['listFollowupSummaries', 'modules/lead-followups/store.ts'],
  ['canUseCaptureDesk', 'modules/lead-followups/access.ts'],
  ['initD1', 'shared/prisma-d1.ts'],
])).href);
const feFollowups = await import(pathToFileURL(await bundleToFile(join(FRONTEND_SRC, 'lead-engine/followups.ts'), { alias: { '@': FRONTEND_SRC } })).href);
const fe = (...p) => readFileSync(join(FRONTEND_SRC, ...p), 'utf8');
const be = (...p) => readFileSync(join(BACKEND_DIR, 'src', ...p), 'utf8');

let sql, db;
const TABLES = ['core_lead', 'LeadFollowup', 'EnquiryComment', 'Enquiry', 'core_log'];
beforeEach(() => {
  ({ sql, db } = sqliteD1(TABLES));
  m.initD1({ DB: db });
  insertRow(sql, 'core_lead', {
    id: 'lead-new', dedupKey: 'cap:lead-new', leadNo: 'LEAD-261228-01', stage: 'new', enquiryId: '', rawText: 'raw request',
  });
  insertRow(sql, 'Enquiry', { id: 'enq-1', enquiryNumber: 'ENQ-1' });
  insertRow(sql, 'core_lead', {
    id: 'lead-qual', dedupKey: 'cap:lead-qual', leadNo: 'LEAD-261228-02', stage: 'qualified', enquiryId: 'enq-1', rawText: 'raw request',
  });
});

describe('follow-up validation + pure helpers', () => {
  it('requires text or attachments, validates date and attachment URLs', () => {
    assert.equal(m.parseFollowupInput({}).ok, false);
    assert.equal(m.parseFollowupInput({ text: '   ' }).ok, false);
    const badDate = m.parseFollowupInput({ text: 'Call back', nextFollowUpAt: 'not-a-date' });
    assert.equal(badDate.ok, false);
    const badUrl = m.parseFollowupInput({ text: 'x', attachments: [{ name: 'a.pdf', type: 'pdf', url: 'javascript:alert(1)' }] });
    assert.equal(badUrl.ok, false);
    assert.equal(m.parseFollowupInput({ text: 'x', attachments: [{ name: 'a', type: 'pdf', url: 'data:text/html,x' }] }).ok, false);
    const ok = m.parseFollowupInput({
      text: '  call tomorrow  ',
      nextFollowUpAt: '2026-12-29T10:30:00+05:30',
      attachments: [
        { name: 'spec.pdf', type: 'pdf', url: '/api/enquiries/files/enq/a.pdf' },
        { name: 'photo.jpg', type: 'image', url: 'https://example.com/p.jpg' },
      ],
    });
    assert.equal(ok.ok, true);
    assert.equal(ok.value.text, 'call tomorrow');
    assert.equal(ok.value.nextFollowUpAt, '2026-12-29T05:00:00.000Z');
    assert.equal(ok.value.attachments.length, 2);
  });

  it('frontend overdue/next-follow-up rules', () => {
    const now = Date.parse('2026-12-28T10:00:00Z');
    assert.equal(feFollowups.isFollowUpOverdue('2026-12-27T10:00:00Z', now), true);
    assert.equal(feFollowups.isFollowUpOverdue('2026-12-29T10:00:00Z', now), false);
    assert.equal(feFollowups.isFollowUpOverdue('', now), false);
    assert.equal(feFollowups.nextFollowUpOf([
      { nextFollowUpAt: '2026-12-29T10:00:00Z' },
      { nextFollowUpAt: '' },
    ]), '2026-12-29T10:00:00Z');
    assert.equal(feFollowups.nextFollowUpOf([
      { nextFollowUpAt: '2026-12-29T10:00:00Z' },
      { nextFollowUpAt: '2026-12-30T10:00:00Z' },
    ]), '2026-12-30T10:00:00Z');
  });
});

describe('follow-up store + enquiry mirror (runtime SQLite)', () => {
  it('adds a thread on a New lead and returns a list summary', async () => {
    const lead = await m.getCaptureLeadRef(db, 'lead-new');
    assert.equal(lead.stage, 'new');
    const r1 = await m.addLeadFollowup(db, lead, { text: 'First call — client asked for price', nextFollowUpAt: '2026-12-29T10:00:00Z' }, { id: 'u1', name: 'Asha' });
    assert.equal(r1.ok, true);
    assert.equal(r1.result.followup.authorName, 'Asha');
    assert.equal(r1.result.followup.enquiryCommentId, '');
    const r2 = await m.addLeadFollowup(db, lead, { text: 'Photo of sample', attachments: [{ name: 'sample.jpg', type: 'image', url: '/api/enquiries/files/enq/s.jpg' }] }, { id: 'u2', name: 'Ravi' });
    assert.equal(r2.ok, true);
    const list = await m.listFollowups(db, 'lead-new');
    assert.deepEqual(list.map((f) => f.authorName), ['Asha', 'Ravi']);
    assert.equal(list[0].nextFollowUpAt, '2026-12-29T10:00:00.000Z');
    assert.equal(list[1].attachments[0].name, 'sample.jpg');
    const sums = await m.listFollowupSummaries(db, ['lead-new']);
    const sum = sums.get('lead-new');
    assert.equal(sum.followupCount, 2);
    assert.equal(sum.nextFollowUpAt, '2026-12-29T10:00:00.000Z', 'newest follow-up that has a date');
    assert.ok(sum.lastFollowupAt);
    assert.equal(sql.prepare(`SELECT COUNT(*) AS n FROM EnquiryComment`).get().n, 0, 'new lead does not mirror');
    assert.ok(sql.prepare(`SELECT COUNT(*) AS n FROM core_log WHERE eventType = 'lead.followup_added'`).get().n >= 2);
  });

  it('mirrors follow-ups into EnquiryComment on qualified leads without duplicates', async () => {
    const lead = await m.getCaptureLeadRef(db, 'lead-qual');
    assert.equal(lead.enquiryId, 'enq-1');
    const r1 = await m.addLeadFollowup(db, lead, {
      text: 'Follow up after sending',
      nextFollowUpAt: '2026-12-29T10:00:00Z',
      attachments: [{ name: 'drawing.pdf', type: 'pdf', url: '/api/enquiries/files/enq/d.pdf' }],
    }, { id: 'u1', name: 'Asha' });
    assert.equal(r1.ok, true);
    assert.equal(r1.result.mirroredCommentIds.length, 1);
    assert.ok(r1.result.followup.enquiryCommentId);
    const comments = sql.prepare(`SELECT * FROM EnquiryComment WHERE enquiryId = 'enq-1' ORDER BY createdAt ASC`).all();
    assert.equal(comments.length, 1);
    assert.equal(comments[0].visibility, 'sales');
    assert.match(comments[0].content, /Asha/);
    assert.match(comments[0].content, /Follow up after sending/);
    assert.match(comments[0].content, /drawing\.pdf/);
    // A repeated mirror call must not duplicate the comment.
    const again = await m.mirrorLeadFollowupsToEnquiry(db, 'lead-qual', 'enq-1');
    assert.equal(again.length, 0);
    assert.equal(sql.prepare(`SELECT COUNT(*) AS n FROM EnquiryComment WHERE enquiryId = 'enq-1'`).get().n, 1);
    // Next follow-up added later mirrors too.
    const r2 = await m.addLeadFollowup(db, lead, { text: 'Second follow-up' }, { id: 'u2', name: 'Ravi' });
    assert.equal(r2.result.mirroredCommentIds.length, 1);
    assert.equal(sql.prepare(`SELECT COUNT(*) AS n FROM EnquiryComment WHERE enquiryId = 'enq-1'`).get().n, 2);
  });

  it('shared capture desk access gate allows sales roles only', () => {
    assert.equal(m.canUseCaptureDesk({ isRoot: true }), true);
    assert.equal(m.canUseCaptureDesk({ scopes: ['sales'] }), true);
    assert.equal(m.canUseCaptureDesk({ scopes: ['sales-head'] }), true);
    assert.equal(m.canUseCaptureDesk({ scopes: ['procurement'] }), false);
    assert.equal(m.canUseCaptureDesk(null), false);
  });
});

describe('follow-up API + UI wiring', () => {
  it('routes are shared-desk gated and wired in worker.ts', () => {
    const route = be('worker', 'routes', 'lead-followups.ts');
    assert.match(be('worker.ts'), /registerLeadFollowupRoutes/);
    assert.match(route, /app\.get\('\/api\/leads\/capture\/:id\/followups'/);
    assert.match(route, /app\.post\('\/api\/leads\/capture\/:id\/followups'/);
    assert.match(route, /canUseCaptureDesk/);
    assert.doesNotMatch(route, /app\.(patch|delete|put)\('\/api\/leads\/capture\/:id\/followups/);
    const mig = readFileSync(join(BACKEND_DIR, 'migrations', '0284_lead_followups.sql'), 'utf8');
    assert.match(mig, /CREATE TABLE IF NOT EXISTS "LeadFollowup"/);
    assert.match(mig, /"enquiryCommentId"/);
  });

  it('conversion paths mirror existing follow-ups into the enquiry thread', () => {
    const leads = be('worker', 'routes', 'leads.ts');
    assert.match(leads, /mirrorLeadFollowupsToEnquiry\(c\.env\.DB, leadId, enquiryId\)/);
    const enq = be('worker', 'routes', 'enquiries.ts');
    assert.match(enq, /mirrorLeadFollowupsToEnquiry\(c\.env\.DB, capId, newId\)/);
    const catalog = be('shared', 'audit-catalog.ts');
    assert.match(catalog, /lead\.followup_added/);
    assert.match(be('modules', 'lead-followups', 'audit.ts'), /lead\.followup_added/);
  });

  it('lead modal renders the thread on every tab; row shows overdue/count badges', () => {
    const modal = fe('components', 'lead-engine', 'LeadDetailModal.tsx');
    assert.match(modal, /<LeadFollowupThread leadId=\{lead\.id\}/);
    const thread = fe('components', 'lead-engine', 'LeadFollowupThread.tsx');
    assert.match(thread, /Follow-ups/);
    assert.match(thread, /Add follow-up/);
    assert.match(thread, /Next follow-up/);
    assert.match(thread, /type="datetime-local"/);
    assert.match(thread, /type="file"/);
    assert.match(thread, /Follow-up overdue/);
    assert.match(thread, /useLeadFollowups/);
    const row = fe('components', 'lead-engine', 'LeadRow.tsx');
    assert.match(row, /Follow-up overdue/);
    assert.match(row, /followupCount/);
    assert.match(row, /nextFollowUpAt/);
    const api = fe('lead-engine', 'api.ts');
    assert.match(api, /fetchLeadFollowups/);
    assert.match(api, /addLeadFollowup/);
    const types = fe('lead-engine', 'types.ts');
    assert.match(types, /followupCount\?: number/);
    assert.match(types, /nextFollowUpAt\?: string/);
  });
});
