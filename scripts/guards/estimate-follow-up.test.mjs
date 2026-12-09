// estimate-follow-up.test.mjs — Sales → Follow up comments feed the Analyzer AI.
//
// 2026-12-07: Zoho comments are no longer synced. Notes are written in-app
// (POST /api/estimates/:id/comments) into the same `Comment` table, and the
// 15-min zoho-sent runner reads them back for the AI pass. Invariants:
//   1. an app note survives sync-core's sales-comment filter and its IST stamp
//      parses (so "latest comment" + the age chip are right);
//   2. app notes order newest-first among themselves;
//   3. the runner reads comments from the Worker — it never calls Zoho for them;
//   4. runner contract path == the Worker route; the tab exists next to Analyzer.
//
// Run: node --test scripts/guards/estimate-follow-up.test.mjs
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { bundleToFile, BACKEND_DIR, FRONTEND_SRC, REPO_ROOT } from './_bundle.mjs';

const require = createRequire(import.meta.url);
const core = require(join(BACKEND_DIR, 'src', 'shared', 'sync-core', 'zoho-comments.js'));
const { API } = require(join(BACKEND_DIR, 'src', 'shared', 'sync-core', 'contract.js'));
const pure = await import(pathToFileURL(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'estimates', 'follow-up-pure.ts'))).href);
const read = (...p) => readFileSync(join(...p), 'utf8');

describe('app comment shape', () => {
  const now = new Date('2026-12-07T09:35:00Z'); // 15:05 IST
  const row = pure.buildAppComment({ estimateId: 'E1', text: 'Client asked for revised rate — Deepak', author: 'Deepak', now, rand: 'abc123' });

  it('stamps IST in the Zoho format sync-core parses', () => {
    assert.equal(row.date, '2026-12-07');
    assert.equal(row.dateFormatted, '07/12/2026 03:05 PM');
    assert.equal(core.commentTsMs(pure.toRunnerComment(row)), now.getTime());
  });

  it('is a real sales comment for the AI pass', () => {
    const sales = core.extractSalesComments([pure.toRunnerComment(row)]);
    assert.equal(sales.length, 1);
    assert.equal(sales[0].author, 'Deepak');
    assert.match(sales[0].text, /revised rate/);
  });

  it('orders newest first and sorts by id like the payload', () => {
    const later = pure.buildAppComment({ estimateId: 'E1', text: 'Follow up done', author: 'Deepak', now: new Date(now.getTime() + 60_000), rand: 'aaaaaa' });
    const list = [pure.toRunnerComment(row), pure.toRunnerComment(later)].sort(core.latestFirst);
    assert.equal(list[0].comment_id, later.commentId);
    assert.ok(later.commentId > row.commentId, 'id order is chronological');
    assert.ok(row.commentId > '9999999999999999999', 'app ids sort after numeric Zoho ids');
  });

  it('rejects empty and oversize notes', () => {
    assert.throws(() => pure.cleanCommentText('   '), /required/);
    assert.throws(() => pure.cleanCommentText('x'.repeat(pure.MAX_COMMENT_CHARS + 1)), /longer/);
  });
});

describe('runner reads comments from the Worker, never Zoho', () => {
  const runner = read(REPO_ROOT, 'scripts', 'zoho-sent-runner.js');
  const fetchJs = read(REPO_ROOT, 'scripts', 'zoho-sync', 'fetch.js');
  const persist = read(REPO_ROOT, 'scripts', 'zoho-sync', 'persist.js');
  const route = read(BACKEND_DIR, 'src', 'worker', 'routes', 'estimate-comments.ts');

  it('no Zoho comment fetch remains', () => {
    assert.doesNotMatch(runner, /fetchCommentsFor|fetch\.fetchComments/);
    assert.doesNotMatch(fetchJs, /\/comments\?organization_id/);
    assert.doesNotMatch(persist, /postComments/);
    assert.match(runner, /persist\.getStoredComments\(/);
  });

  it('contract path matches the Worker route', () => {
    assert.equal(API.zohoCommentsRead, '/api/runner/zoho/comments/read');
    assert.ok(route.includes(`app.post('${API.zohoCommentsRead}'`));
    assert.equal(API.zohoComments, undefined);
  });
});

// 2026-12-09: Follow up was renamed Quotation and moved first (Qutation_Plan.md);
// the same audience still writes the notes the Analyzer reads.
describe('Quotation tab (was Follow up)', () => {
  it('is the first tab, with the Analyzer audience, and the old key migrates', () => {
    const tabs = read(FRONTEND_SRC, 'sales', 'tabs.ts');
    const qt = tabs.indexOf('key: "quotation"');
    const a = tabs.indexOf('key: "analyzer"');
    assert.ok(qt > 0 && qt < a, 'quotation tab sits before analyzer');
    assert.match(tabs, /canView\(me, "telecalling"\)\) out\.push\(\{ key: "quotation"/);
    assert.match(tabs, /followup: "quotation"/);
  });
});
