// notifications — the bell INBOX contract + the retirement of the old engine.
//
// P3-8 deleted the SQL notification engine (rule authoring, metric SQL, the
// sweep, the hlp_notification_* sidecars). What survives is the inbox the bell
// reads (`core_notification`) and the 1..5 palette that colours it. This guard
// pins both, and pins that the engine cannot creep back.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BACKEND_DIR, FRONTEND_SRC, REPO_ROOT, bundleToFile } from './_bundle.mjs';

const fe = (p) => readFileSync(join(FRONTEND_SRC, p), 'utf8');
const be = (p) => readFileSync(join(BACKEND_DIR, p), 'utf8');

/** Drop comments so a header that NAMES a retired table is not mistaken for a
 *  reader of it — the check is about code, not prose. */
const code = (src) => String(src)
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/^\s*\/\/.*$/gm, '')
  .replace(/^\s*--.*$/gm, '');

const inboxLevels = await import(pathToFileURL(bundleToFile(join(BACKEND_DIR, 'src/modules/inbox/levels.ts'))).href);
const inboxRead = await import(pathToFileURL(bundleToFile(join(BACKEND_DIR, 'src/modules/inbox/read.ts'))).href);
const feLevels = await import(pathToFileURL(bundleToFile(join(FRONTEND_SRC, 'notifications/levels.ts'))).href);

describe('notification levels (the palette that outlives the engine)', () => {
  it('ships the founder palette: one definition per level, valid hex', () => {
    const levels = inboxLevels.DEFAULT_LEVELS;
    assert.equal(levels.length, 5);
    assert.deepEqual(levels.map((l) => l.level), [1, 2, 3, 4, 5]);
    for (const l of levels) {
      assert.match(l.hexColor, /^#[0-9A-F]{6}$/, `bad hex for level ${l.level}`);
      assert.ok(l.label && l.colorName && l.description, `level ${l.level} is incomplete`);
    }
  });

  it('falls back to the founder palette on garbage and normalises a bare hex', () => {
    const fallback = inboxLevels.normalizeLevels(null);
    assert.deepEqual(fallback.map((l) => l.hexColor), inboxLevels.DEFAULT_LEVELS.map((l) => l.hexColor));
    const custom = inboxLevels.normalizeLevels(JSON.stringify([{ level: 3, hexColor: 'ff0000', label: 'Spike' }]));
    assert.equal(custom[2].hexColor, '#FF0000');
    assert.equal(custom[2].label, 'Spike');
    assert.equal(custom[0].label, inboxLevels.DEFAULT_LEVELS[0].label, 'missing entries keep the founder default');
  });

  it('never leaves the 1..5 range', () => {
    assert.equal(inboxLevels.clampLevel(-3), 1);
    assert.equal(inboxLevels.clampLevel(0), 1);
    assert.equal(inboxLevels.clampLevel(9), 5);
    assert.equal(inboxLevels.clampLevel('nope'), 2);
  });

  it('keeps the frontend fallback palette identical to the backend (mirror)', () => {
    assert.deepEqual(
      feLevels.DEFAULT_LEVELS.map((l) => [l.level, l.hexColor, l.label]),
      inboxLevels.DEFAULT_LEVELS.map((l) => [l.level, l.hexColor, l.label]),
    );
  });
});

describe('the inbox reads ONE table', () => {
  it('queries core_notification and never the retired sidecar', () => {
    const src = code(be('src/modules/inbox/read.ts'));
    assert.match(src, /FROM "core_notification"/);
    assert.doesNotMatch(src, /hlp_notification/);
    // The canonical inbox is written only by the locked core notifier.
    assert.doesNotMatch(src, /INSERT\s+INTO\s+"?core_notification/i);
    // The route still serves the panel; it no longer serves the rule console.
    const route = be('src/worker/routes/notifications.ts');
    assert.match(route, /app\.get\('\/api\/notifications'/);
    assert.doesNotMatch(route, /notification-rules|notification-options|notification-schema|notification-prompt/);
    assert.doesNotMatch(route, /evaluateRule|runNotificationSweep/);
  });

  it('reads newest-first, maps read state, and counts unread', async () => {
    let DatabaseSync;
    try {
      ({ DatabaseSync } = await import('node:sqlite'));
    } catch {
      return; // no engine in this runtime — skipped, never faked
    }
    const db = new DatabaseSync(':memory:');
    db.exec(
      `CREATE TABLE core_notification (id TEXT PRIMARY KEY, employeeId TEXT, channel TEXT, title TEXT, body TEXT,
         entityType TEXT, entityId TEXT, actionId TEXT, status TEXT, createdAt TEXT, sentAt TEXT)`,
    );
    const insert = db.prepare(
      `INSERT INTO core_notification (id, employeeId, channel, title, body, status, createdAt)
       VALUES (?, ?, 'IN_APP', ?, '', ?, ?)`,
    );
    insert.run('n1', 'emp-1', 'Old', 'QUEUED', '2026-12-14T01:00:00.000Z');
    insert.run('n2', 'emp-1', 'Newest', 'QUEUED', '2026-12-14T03:00:00.000Z');
    insert.run('n3', 'emp-1', 'Middle', 'READ', '2026-12-14T02:00:00.000Z');
    insert.run('n4', 'emp-2', 'Other person', 'QUEUED', '2026-12-14T04:00:00.000Z');

    const handle = {
      prepare(sql) {
        const stmt = db.prepare(sql);
        const api = {
          _v: [],
          bind(...v) {
            api._v = v;
            return api;
          },
          async all() {
            return { results: stmt.all(...api._v) };
          },
          async first() {
            return stmt.get(...api._v) ?? null;
          },
          async run() {
            return { meta: { changes: stmt.run(...api._v).changes } };
          },
        };
        return api;
      },
    };

    const panel = await inboxRead.readPanel(handle, 'emp-1', { status: 'all', limit: 200 });
    assert.deepEqual(panel.map((n) => n.id), ['n2', 'n3', 'n1'], 'newest first, only this employee');
    assert.equal(panel[0].status, 'QUEUED');
    assert.equal(panel[1].status, 'READ');
    assert.equal(panel[0].level, 2, 'engine metadata is gone; rows render the default level');
    assert.equal(panel[0].ruleKey, '', 'the bell labels an empty rule as system');

    assert.equal(await inboxRead.unreadCount(handle, 'emp-1'), 2);
    const unread = await inboxRead.readPanel(handle, 'emp-1', { status: 'unread', limit: 200 });
    assert.deepEqual(unread.map((n) => n.id), ['n2', 'n1']);
    assert.deepEqual(await inboxRead.readPanel(handle, 'emp-1', { level: 3 }), [], 'level filter is honoured');
    assert.deepEqual(await inboxRead.getNotificationRow(handle, 'n3'), { id: 'n3', employeeId: 'emp-1', status: 'READ' });
  });
});

describe('the SQL notification engine is retired (P3-8)', () => {
  it('the engine module, its guard, and its schema generator are gone', () => {
    assert.equal(existsSync(join(BACKEND_DIR, 'src/modules/notifications')), false, 'modules/notifications must stay deleted');
    assert.equal(existsSync(join(REPO_ROOT, 'scripts/gen-schema-relations.mjs')), false, 'the AI schema generator went with the engine');
  });

  it('the cron no longer sweeps rules', () => {
    const cron = be('src/worker/cron.ts');
    assert.doesNotMatch(cron, /runNotificationSweep/);
    assert.match(cron, /drainOps/, 'the ledger drain replaced it');
  });

  it('the drop migration removes the helper tables and the engine-only settings', () => {
    const sql = code(be('migrations/0236_drop_notification_engine.sql'));
    for (const t of ['hlp_notification_delivery', 'hlp_notification_rule', 'hlp_notification_state']) {
      assert.match(sql, new RegExp(`DROP TABLE IF EXISTS ${t}\\b`), `missing drop for ${t}`);
    }
    assert.match(sql, /DELETE FROM "Setting" WHERE "key" IN \('notifications:settings', 'notifications:prompt'\)/);
    // The inbox and the ledger are never touched by a retirement.
    assert.doesNotMatch(sql, /core_notification/);
    assert.doesNotMatch(sql, /core_log/);
    assert.doesNotMatch(sql, /notifications:levels/, 'the palette Setting stays — the bell still reads it');
  });

  it('no backend code still speaks to the retired tables', () => {
    const hits = [];
    const walk = (d) => {
      for (const f of readdirSync(d)) {
        const full = join(d, f);
        if (statSync(full).isDirectory()) walk(full);
        else if (/\.ts$/.test(f) && /hlp_notification/.test(code(readFileSync(full, 'utf8')))) hits.push(full);
      }
    };
    walk(join(BACKEND_DIR, 'src'));
    assert.deepEqual(hits, []);
  });

  it('the frontend api no longer calls the rule console', () => {
    const api = fe('notifications/api.ts');
    assert.match(api, /\/notifications\?/);
    assert.doesNotMatch(api, /notification-rules|notification-options|notification-schema|notification-prompt/);
  });
});

describe('bell panel: hook order + error boundary', () => {
  it('never calls a hook after the open/closed early return', () => {
    // The bug: `if (!panelOpen) return null` followed by useMemo → opening the
    // panel threw "Rendered more hooks than during the previous render".
    const src = fe('components/notifications/NotificationDrawer.tsx');
    const early = src.indexOf('if (!panelOpen) return null');
    assert.ok(early > 0, 'the early return must exist');
    for (const hook of ['useMemo(', 'useState(', 'useEffect(', 'useCallback(']) {
      const first = src.indexOf(hook);
      if (first === -1) continue;
      assert.ok(first < early, `${hook} must run before the early return`);
    }
  });

  it('keeps the overlay inside an error boundary', () => {
    const page = fe('app/page.tsx');
    assert.match(page, /<ErrorBoundary>\s*<NotificationOverlay \/>\s*<\/ErrorBoundary>/);
  });
});