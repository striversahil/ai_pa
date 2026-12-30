// Guard: Quotes follow-up analyzer — 48h satisfactory rule, 10 reversible KPI
// filters, stored note-version claims/retries, list facets, copy builders,
// background/cron wiring and drawer/card UI.
import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile, bundleWorkerToFile } from './_bundle.mjs';
import { insertRow, sqliteD1 } from './_sqlite-d1.mjs';

const be = (...p) => readFileSync(join(BACKEND_DIR, 'src', ...p), 'utf8');
const fe = (...p) => readFileSync(join(FRONTEND_SRC, ...p), 'utf8');

const pure = await import(pathToFileURL(await bundleToFile(join(BACKEND_DIR, 'src/modules/core-quote/analysis-pure.ts'))).href);
const prompt = await import(pathToFileURL(await bundleToFile(join(BACKEND_DIR, 'src/modules/core-quote/analysis-prompt.ts'))).href);
const feAnalysis = await import(pathToFileURL(await bundleToFile(join(FRONTEND_SRC, 'core-quote/analysis.ts'), { alias: { '@': FRONTEND_SRC } })).href);
const feCopy = await import(pathToFileURL(await bundleToFile(join(FRONTEND_SRC, 'core-quote/copy.ts'), { alias: { '@': FRONTEND_SRC } })).href);

const worker = await import(pathToFileURL(await bundleWorkerToFile([
  ['listQuotes', 'modules/core-quote/store.ts'],
  ['initD1', 'shared/prisma-d1.ts'],
  ['claimQuoteAnalysis', 'modules/core-quote/analysis-store.ts'],
  ['readQuoteAnalysis', 'modules/core-quote/analysis-store.ts'],
  ['saveQuoteAnalysisSuccess', 'modules/core-quote/analysis-store.ts'],
  ['saveQuoteAnalysisFailure', 'modules/core-quote/analysis-store.ts'],
  ['listQuoteAnalysisCandidates', 'modules/core-quote/analysis-store.ts'],
])).href);

const H = 3600_000;
let sql, db;
const TABLES = ['core_quote', 'core_quote_item', 'core_quote_comment', 'core_quote_so_link', 'Enquiry',
  'Estimate', 'EstimateDetail', 'core_customer', 'ClientTypeRule', 'ClientSegment', 'Setting', 'ClientLink', 'SalesRegion',
  'SalesOrganization', 'CrmSalesOrder', 'core_quote_attachment', 'QuoteAnalysis'];

beforeEach(() => {
  ({ sql, db } = sqliteD1(TABLES));
  worker.initD1({ DB: db });
  for (const [id, name] of [['q1', 'Mill A'], ['q2', 'Trader B'], ['q3', 'Unknown C'], ['q4', 'Draft D']]) {
    insertRow(sql, 'Estimate', { estimateId: `cq:${id}`, estimateNumber: `EST-${id}`, customerName: name, status: 'sent' });
  }
});

function seedQuote(id, status, total, ageDays, note, analysis) {
  const now = Date.now();
  const createdAt = new Date(now - ageDays * 24 * H).toISOString();
  insertRow(sql, 'core_quote', {
    id, quoteNo: `EST-${id}`, clientName: `Client ${id}`, status, total, region: 'R1', org: 'BUI',
    enquiryId: '', createdAt, updatedAt: createdAt, createdBy: 'Agent A',
  });
  if (note) {
    insertRow(sql, 'core_quote_comment', {
      id: `n-${id}`, quoteId: id, author: 'Agent A', text: note.text, kind: 'note',
      at: note.at ?? new Date(now - (note.ageHours ?? 1) * H).toISOString(),
    });
    if (analysis) {
      insertRow(sql, 'QuoteAnalysis', {
        quoteId: id, noteId: `n-${id}`, attemptNoteId: `n-${id}`, analyzedAt: new Date(now).toISOString(),
        updatedAt: new Date(now).toISOString(), meaningfulUpdate: analysis.meaningful ? 1 : 0,
        notAnswering: analysis.notAnswering ? 1 : 0, underDiscussion: analysis.underDiscussion ? 1 : 0,
        confirm: analysis.confirm ? 1 : 0, confirmDate: analysis.confirmDate ?? '',
        reasoning: analysis.reasoning ?? 'Reason', summary: analysis.summary ?? 'Summary', intentScore: 6,
        salesAgent: 'Agent A',
      });
    }
  }
}

describe('analysis rules (pure)', () => {
  it('satisfactory expires after 48h; confirm uses a fresh date; note-age flags follow latest note', () => {
    const now = Date.parse('2026-12-29T12:00:00.000Z');
    const note = (hours) => ({ id: 'n1', author: 'A', text: 'x', at: new Date(now - hours * H).toISOString() });
    const row = { quoteId: 'q1', noteId: 'n1', attemptNoteId: 'n1', attempts: 0, nextRetryAt: '', error: '',
      analyzedAt: new Date(now).toISOString(), updatedAt: '', model: 'm', meaningfulUpdate: 1, notAnswering: 0,
      underDiscussion: 1, confirm: 1, confirmDate: '2026-12-29', reasoning: 'r', summary: 's', intentScore: 7, salesAgent: 'A' };
    const fresh = pure.buildQuoteAnalysisView({ quoteId: 'q1', createdAt: new Date(now - 10 * 24 * H).toISOString(), total: 90000, latestNote: note(2), row }, now);
    assert.equal(fresh.state, 'ready');
    assert.equal(fresh.flags.satisfactory, true);
    assert.equal(fresh.flags.confirm, true);
    assert.equal(fresh.flags.notAnswering, false);
    assert.equal(fresh.flags.underDiscussion, true);
    assert.equal(fresh.flags.high_value, true);
    assert.equal(fresh.flags.value_above_50k, true);
    assert.equal(fresh.flags.movingSlow, true);
    assert.equal(fresh.flags.last_comment_within_5h, true);
    assert.equal(fresh.flags.last_comment_within_10h, true);
    assert.equal(fresh.flags.last_comment_older_5h, false);

    const stale = pure.buildQuoteAnalysisView({ quoteId: 'q1', createdAt: new Date(now - 10 * 24 * H).toISOString(), total: 40000, latestNote: note(49), row }, now);
    assert.equal(stale.state, 'ready');
    assert.equal(stale.stale, true);
    assert.equal(stale.meaningfulUpdate, true, 'raw verdict stays for the stale badge');
    assert.equal(stale.flags.satisfactory, false, 'meaningful update older than 48h is unsatisfactory');
    assert.equal(stale.flags.confirm, false);
    assert.equal(stale.flags.last_comment_within_5h, false);
    assert.equal(stale.flags.last_comment_within_10h, false);
    assert.equal(stale.flags.last_comment_older_5h, true);

    const none = pure.buildQuoteAnalysisView({ quoteId: 'q2', createdAt: new Date(now).toISOString(), total: 1000, latestNote: null, row: null }, now);
    assert.equal(none.state, 'none');
    assert.equal(none.flags.satisfactory, false);
    assert.equal(none.flags.last_comment_older_5h, true, 'no note counts as >5h old');
  });

  it('filter tokens parse/serialize identically on both mirrors; reverse is :0', () => {
    const raw = 'satisfactory:1, notAnswering:0,high_value, bogus:1';
    const parsed = pure.parseAnalysisFilters(raw);
    assert.deepEqual(parsed, [
      { field: 'satisfactory', reverse: false },
      { field: 'notAnswering', reverse: true },
      { field: 'high_value', reverse: false },
    ]);
    assert.equal(pure.serializeAnalysisFilters(parsed), 'satisfactory:1,notAnswering:0,high_value:1');
    assert.deepEqual(feAnalysis.parseAnalysisFilters(raw), parsed);
    assert.deepEqual(feAnalysis.parseAnalysisFilters(parsed), parsed, 'saved-view objects still parse');
    assert.deepEqual(pure.parseAnalysisFilters(parsed), parsed);
    assert.equal(feAnalysis.serializeAnalysisFilters(parsed), pure.serializeAnalysisFilters(parsed));
    assert.equal(feAnalysis.ANALYSIS_KPIS.length, 10);
    assert.deepEqual(feAnalysis.ANALYSIS_KPIS.map((k) => k.field), [...pure.ANALYSIS_FIELDS]);
    assert.equal(feAnalysis.analysisChipLabel({ field: 'satisfactory', reverse: true }), 'Unsatisfactory');
  });

  it('AI JSON validation rejects missing verdicts and expires confirm dates older than 48h', () => {
    const note = { id: 'n1', author: 'Rahul', text: 'PO expected tomorrow', at: '2026-12-29T10:00:00.000Z' };
    const now = Date.parse('2026-12-29T12:00:00.000Z');
    assert.throws(() => prompt.normalizeQuoteAnalysisAi({ summary: 'x' }, note, now), /meaningful_update/);
    const good = prompt.normalizeQuoteAnalysisAi({
      meaningful_update: true, not_answering: false, under_discussion: false, confirm: true,
      confirm_date: '2026-12-29', reasoning: 'PO expected', summary: 'Customer confirmed PO.', intent_score: 9,
    }, note, now);
    assert.equal(good.meaningfulUpdate, true);
    assert.equal(good.confirm, true);
    assert.equal(good.salesAgent, 'Rahul');
    const oldConfirm = prompt.normalizeQuoteAnalysisAi({
      meaningful_update: true, confirm: true, confirm_date: '2026-12-20', summary: 'Old confirmation', intent_score: 4,
    }, note, now);
    assert.equal(oldConfirm.confirm, false);
    assert.equal(oldConfirm.confirmDate, '');
    assert.match(prompt.QUOTE_ANALYSIS_SYSTEM, /Customer-committed next step/i);
    assert.match(prompt.QUOTE_ANALYSIS_SYSTEM, /bare deferral/i);
  });
});

describe('list filters + facets (runtime D1)', () => {
  const filters = (extra = {}) => ({ status: ['sent'], region: '', org: '', segment: '', ...extra });

  it('filters Satisfactory / reversed and combines with other analyzer filters', async () => {
    seedQuote('q1', 'sent', 100000, 10, { text: 'Customer agreed price, PO tomorrow', ageHours: 1 }, { meaningful: true, confirm: true, confirmDate: new Date().toISOString().slice(0, 10) });
    seedQuote('q2', 'sent', 40000, 2, { text: 'Called yesterday, no response', ageHours: 49 }, { meaningful: true });
    seedQuote('q3', 'sent', 10000, 1, null, null);
    seedQuote('q4', 'draft', 20000, 1, { text: 'Draft note', ageHours: 1 }, { meaningful: true });

    const all = await worker.listQuotes(db, { page: 1, limit: 10, offset: 0, q: '' }, filters());
    assert.deepEqual(all.rows.map((r) => r.id).sort(), ['q1', 'q2', 'q3']);
    const satisfied = await worker.listQuotes(db, { page: 1, limit: 10, offset: 0, q: '' }, filters({ analysis: pure.parseAnalysisFilters('satisfactory:1') }));
    assert.deepEqual(satisfied.rows.map((r) => r.id), ['q1']);
    const unsat = await worker.listQuotes(db, { page: 1, limit: 10, offset: 0, q: '' }, filters({ analysis: pure.parseAnalysisFilters('satisfactory:0') }));
    assert.deepEqual(unsat.rows.map((r) => r.id).sort(), ['q2', 'q3']);
    const combo = await worker.listQuotes(db, { page: 1, limit: 10, offset: 0, q: '' }, filters({
      analysis: pure.parseAnalysisFilters('satisfactory:1,value_above_50k:1'),
    }));
    assert.deepEqual(combo.rows.map((r) => r.id), ['q1']);
    const reversed = await worker.listQuotes(db, { page: 1, limit: 10, offset: 0, q: '' }, filters({
      analysis: pure.parseAnalysisFilters('value_above_50k:0'),
    }));
    assert.deepEqual(reversed.rows.map((r) => r.id).sort(), ['q3', 'q2'].sort());
    assert.equal(all.facets.analysisCounts.high_value.yes, 1);
    assert.equal(all.facets.analysisCounts.high_value.no, 2);
    // Each tile's count omits only its own field filter, but honours the others.
    assert.equal(combo.facets.analysisCounts.high_value.yes, 1);
    assert.equal(combo.facets.analysisCounts.high_value.no, 0);
  });

  it('analysis tile counts only SENT quotes and follow region/search/value filters', async () => {
    seedQuote('q1', 'sent', 100000, 10, { text: 'Meaningful', ageHours: 1 }, { meaningful: true });
    seedQuote('q2', 'sent', 60000, 2, { text: 'No answer', ageHours: 1 }, { meaningful: false, notAnswering: true });
    seedQuote('q3', 'sent', 10000, 1, null, null);
    seedQuote('q4', 'draft', 100000, 1, { text: 'Draft', ageHours: 1 }, { meaningful: true });
    const res = await worker.listQuotes(db, { page: 1, limit: 10, offset: 0, q: '' }, filters({ region: 'R1', valueMin: 50000 }));
    assert.deepEqual(res.rows.map((r) => r.id).sort(), ['q1', 'q2']);
    assert.equal(res.facets.analysisCounts.satisfactory.yes, 1);
    assert.equal(res.facets.analysisCounts.satisfactory.no, 1);
    assert.equal(res.facets.analysisCounts.notAnswering.yes, 1);
    assert.equal(res.facets.analysisCounts.high_value.yes, 1, 'q4 draft is excluded');
    assert.equal(res.facets.analysisCounts.last_comment_older_5h.yes, 0);
    const noNote = await worker.listQuotes(db, { page: 1, limit: 10, offset: 0, q: '' }, filters({ analysis: pure.parseAnalysisFilters('last_comment_older_5h:1') }));
    assert.deepEqual(noNote.rows.map((r) => r.id), ['q3']);
  });
});

describe('claim + retry persistence (runtime D1)', () => {
  it('claims one note version at a time; old responses cannot overwrite a new note', async () => {
    seedQuote('q1', 'sent', 10000, 1, { text: 'hello', ageHours: 1 }, null);
    const now = Date.now();
    const c1 = await worker.claimQuoteAnalysis(db, 'q1', 'n-q1', now);
    assert.deepEqual(c1, { claimed: true, attempts: 1 });
    const c2 = await worker.claimQuoteAnalysis(db, 'q1', 'n-q1', now);
    assert.equal(c2.claimed, false, 'lease prevents duplicate provider spend');
    const result = { meaningfulUpdate: true, notAnswering: false, underDiscussion: false, confirm: false, confirmDate: '', reasoning: 'r', summary: 's', intentScore: 5, salesAgent: 'A' };
    assert.equal(await worker.saveQuoteAnalysisSuccess(db, 'q1', 'n-q1', result, 'model', now), true);
    const stored = await worker.readQuoteAnalysis(db, 'q1');
    assert.equal(stored.noteId, 'n-q1');
    assert.equal(stored.meaningfulUpdate, 1);
    // A new comment gets a fresh claim immediately, even with a prior row.
    insertRow(sql, 'core_quote_comment', {
      id: 'n-q1-new', quoteId: 'q1', author: 'A', text: 'new note', kind: 'note',
      at: new Date(now).toISOString(),
    });
    assert.equal((await worker.claimQuoteAnalysis(db, 'q1', 'n-q1-new', now)).claimed, true);
    assert.equal(await worker.saveQuoteAnalysisSuccess(db, 'q1', 'n-q1', result, 'model', now), false, 'stale note response discarded');
    const failUntil = await worker.saveQuoteAnalysisFailure(db, 'q1', 'n-q1-new', new Error('rate limit'), 1, now);
    assert.ok(Date.parse(failUntil) > now);
    const retry = await worker.listQuoteAnalysisCandidates(db, now, 5);
    assert.equal(retry.some((r) => r.quoteId === 'q1'), false, 'future retry is not picked yet');
    const later = await worker.listQuoteAnalysisCandidates(db, Date.parse(failUntil) + 1000, 5);
    assert.equal(later.some((r) => r.quoteId === 'q1' && r.noteId === 'n-q1-new'), true);
  });
});

describe('copy builders (pure)', () => {
  const now = new Date('2026-12-29T10:00:00.000Z');
  const base = {
    quoteNo: 'EST-26120001', clientName: 'Mill A', status: 'sent', total: 100000, createdAt: new Date(now.getTime() - 10 * 24 * H).toISOString(),
    createdBy: 'Agent A', latestNote: { id: 'n1', author: 'Agent A', text: 'Customer agreed price, PO tomorrow', at: new Date(now.getTime() - H).toISOString() },
    analysis: {
      state: 'ready', stale: false, analyzedAt: new Date(now).toISOString(), model: 'm', meaningfulUpdate: true,
      confirmDate: '2026-12-29', reasoning: 'PO expected', summary: 'Customer confirmed the price and expects to issue a PO.',
      intentScore: 8, salesAgent: 'Agent A', error: '', note: null,
      flags: { satisfactory: true, notAnswering: false, high_value: true, value_above_50k: true, movingSlow: true,
        underDiscussion: true, confirm: true, last_comment_within_5h: true, last_comment_within_10h: true, last_comment_older_5h: false },
    },
  };
  it('builds prompt placeholders, filtered quote blocks, analytics and prompt+quotes', () => {
    assert.match(feCopy.DEFAULT_QUOTE_PROMPT, /\{\{TODAY_DATE\}\}[\s\S]*\{\{TODAY_DAY\}\}/);
    assert.match(feCopy.DEFAULT_QUOTE_PROMPT, /\{\{TOTAL_ESTIMATES\}\}[\s\S]*\{\{TOTAL_VALUE\}\}/);
    const promptText = feCopy.buildQuotePrompt(feCopy.DEFAULT_QUOTE_PROMPT, [base], now);
    assert.match(promptText, /29 December 2026 Tuesday/);
    assert.match(promptText, /Active sent quotations in scope: 1/);
    assert.match(promptText, /Total quoted value in scope: ₹1,00,000/);
    const filtered = feCopy.buildFilteredQuotesText([base]);
    assert.match(filtered, /EST-26120001 - Mill A \[Agent: Agent A\] \(₹1,00,000\)/);
    assert.match(filtered, /Satisfactory/);
    assert.match(filtered, /High Value \(₹80k\+\)/);
    assert.match(filtered, /Summary: Customer confirmed the price/);
    const analytics = feCopy.buildAnalyticsText([base], now);
    assert.match(analytics, /Total Sent Quotes: 1/);
    assert.match(analytics, /Satisfactory \(Meaningful Update\): 1/);
    assert.match(analytics, /Under Discussion: 1/);
    const combined = feCopy.buildPromptPlusQuotesText(feCopy.DEFAULT_QUOTE_PROMPT, [base], now);
    assert.match(combined, /PRIORITY CALL LIST[\s\S]*---[\s\S]*## Quotes:/);
  });
});

describe('dashboard, store and worker wiring', () => {
  it('Sent tab renders the 10-tile strip with single/double click and reversible chips', () => {
    const board = fe('components', 'core-quote', 'QuotationBoard.tsx');
    const strip = fe('components', 'core-quote', 'QuoteAnalysisStrip.tsx');
    assert.doesNotMatch(board, /All open/);
    assert.match(board, /useState<QuoteListTab>\("sent"\)/);
    assert.match(board, /aria-label="Quote status"[\s\S]*<QuoteAnalysisStrip/);
    assert.match(board, /analysis: analysisParam/);
    assert.match(board, /meta: \{ valueFilter, from, to, sort, analysis: analysisParam, followUpDue \}/);
    assert.match(board, /setAnalysis\(parseAnalysisFilters\(meta\.analysis\)\)/);
    assert.match(board, /analysisChipLabel\(f\)/);
    assert.match(strip, /PRIMARY_FIELDS\.map/);
    assert.match(strip, /MORE_FIELDS\.map/);
    assert.match(strip, /Pipeline value/);
    assert.match(strip, /More analysis/);
    assert.match(strip, /onDoubleClick/);
    assert.match(strip, /setTimeout\(\(\) => \{ timer\.current = null; onToggle\(meta\.field\); \}, 220\)/);
    assert.match(strip, /Copy Prompt/);
    assert.match(strip, /Copy Filtered Quotes/);
    assert.match(strip, /Copy Analytics/);
    assert.match(strip, /Copy Prompt \+ Quotes/);
    assert.match(strip, /useQuoteAnalysisCopy/);
    assert.match(board, /useCampaignAccess/);
    assert.match(board, /hasSalesManagerAccess/);
    assert.match(board, /canCopy=\{canCopyAnalysis\}/);
    assert.match(strip, /canCopy = false/);
    assert.match(strip, /\{canCopy \? \(/);
  });

  it('table + drawer show verdict, latest note, reasoning and summary', () => {
    const table = fe('components', 'core-quote', 'QuotationTable.tsx');
    const drawer = fe('components', 'core-quote', 'QuotationDrawer.tsx');
    const panel = fe('components', 'core-quote', 'QuoteAnalysisPanel.tsx');
    assert.match(table, /quoteVerdict\(quote\.analysis\)/);
    assert.match(table, /lastText/);
    assert.match(table, /InlineFollowUp/);
    assert.match(drawer, /<QuoteAnalysisPanel/);
    assert.match(panel, /Conversation summary/);
    assert.match(panel, /Effort \{analysis\.intentScore\}\/10/);
  });

  it('backend: note/send background, cron drain, export route, migration capture triggers, dynamic flags', () => {
    const route = be('worker', 'routes', 'core-quotes.ts');
    const cron = be('worker', 'cron.ts');
    const service = be('modules', 'core-quote', 'service.ts');
    const analysis = be('modules', 'core-quote', 'analysis.ts');
    const mig = readFileSync(join(BACKEND_DIR, 'migrations', '0290_quote_analysis.sql'), 'utf8');
    assert.match(route, /app\.get\('\/api\/core-quotes\/export'/);
    assert.match(route, /canCopyQuoteAnalysis/);
    assert.match(route, /campaignAccess/);
    assert.match(route, /Team lead or sales head only/);
    assert.match(route, /parseAnalysisFilters\(c\.req\.query\('analysis'\)\)/);
    assert.match(route, /background\(c, analyzeQuoteIfNeeded\(c\.env, r\.comment\.quoteId\)\)/);
    assert.match(route, /action === 'send'[\s\S]*analyzeQuoteIfNeeded/);
    assert.match(cron, /drainQuoteAnalysis\(env, \{ limit: 2 \}\)/);
    assert.match(service, /quoteAnalysisViewForDetail/);
    assert.match(analysis, /listQuoteAnalysisCandidates/);
    assert.match(analysis, /broadcastToEnv\(env, 'core-quotes', \{ action: 'analysis'/);
    assert.match(mig, /CREATE TABLE IF NOT EXISTS "QuoteAnalysis"/);
    assert.match(mig, /fos_capture_QuoteAnalysis_created/);
    assert.match(mig, /fos_capture_QuoteAnalysis_updated/);
    assert.match(mig, /fos_capture_QuoteAnalysis_deleted/);
  });
});
