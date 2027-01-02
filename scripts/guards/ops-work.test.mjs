// ops-work — the Work engine's views + lifecycle contract (Phase 4, P4-3).
//
// Pins the parts that are easy to get wrong and expensive to get wrong: who may
// see which queue, who may move a task, which moves are legal, and that the
// sidecar records the lifecycle without ever becoming the task master.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { bundleToFile } from './_bundle.mjs';

// importing overdue.ts pulls logger → config, which exits without shape-valid
// env; set dummy values BEFORE any dynamic import (config never dials out).
Object.assign(process.env, {
  NODE_ENV: 'test',
  DATABASE_URL: 'https://guard.invalid/db',
  LLM_API_KEY: 'guard-dummy',
  LLM_BASE_URL: 'https://guard.invalid/v1',
  LLM_MODEL: 'guard-model',
  EMAIL_IMAP_HOST: 'guard.invalid',
  EMAIL_USER: 'guard@invalid',
  EMAIL_PASSWORD: 'guard-dummy',
  NOTION_API_KEY: 'guard-dummy',
  NOTION_DATABASE_ID: 'guard-dummy',
  WA_ENGINE_API_KEY: 'guard-dummy',
});

const ROOT = join(import.meta.dirname, '..', '..');
const BE = join(ROOT, 'founder-os_backend');
const read = (p) => readFileSync(join(BE, p), 'utf8');

const work = await import(pathToFileURL(bundleToFile(join(BE, 'src', 'modules', 'ops', 'work.ts'))).href);

const OWN = { employeeId: 'emp-1', scope: 'OWN', visibleEmployeeIds: ['emp-1'] };
const TEAM = { employeeId: 'emp-1', scope: 'TEAM', visibleEmployeeIds: ['emp-1', 'emp-2'] };
const DEPT = { employeeId: 'emp-1', scope: 'DEPARTMENT', visibleEmployeeIds: [] };
const ROOT_ALL = { employeeId: null, scope: 'ALL', visibleEmployeeIds: [] };

const stubP = {
  coreEmpDept: {
    async findMany({ where }) {
      if (where.employeeId) return [{ employeeId: where.employeeId, departmentId: 'dept-sales', validTo: null }];
      if (where.departmentId) {
        return [
          { employeeId: 'emp-1', departmentId: 'dept-sales', validTo: null },
          { employeeId: 'emp-2', departmentId: 'dept-sales', validTo: null },
          { employeeId: 'emp-9', departmentId: 'dept-sales', validTo: '2025-01-01' },
        ];
      }
      return [];
    },
  },
};

test('may I move this task?', () => {
  // The owner always may.
  assert.equal(work.canActOnTask(OWN, 'emp-1'), true);
  // Someone else's task: not on own scope.
  assert.equal(work.canActOnTask(OWN, 'emp-2'), false);
  // A team lead may move a report's task, not a stranger's.
  assert.equal(work.canActOnTask(TEAM, 'emp-2'), true);
  assert.equal(work.canActOnTask(TEAM, 'emp-9'), false);
  // Department / root scopes cover everyone.
  assert.equal(work.canActOnTask(DEPT, 'emp-9'), true);
  assert.equal(work.canActOnTask(ROOT_ALL, 'emp-9'), true);
  // Unassigned tasks are only movable by a manager scope.
  assert.equal(work.canActOnTask(OWN, null), false);
  assert.equal(work.canActOnTask(DEPT, null), true);
});

test('the four views resolve to the right assignee filter', async () => {
  const mine = await work.resolveWorkView(stubP, OWN, 'my');
  assert.deepEqual(mine.where.assigneeId, 'emp-1');
  assert.ok(mine.where.status.in.includes('OPEN') && mine.where.status.in.includes('BLOCKED'), 'live work only');

  const team = await work.resolveWorkView(stubP, TEAM, 'team');
  assert.deepEqual(team.where.assigneeId.in.sort(), ['emp-1', 'emp-2']);

  // Department scope widens to the whole department, and expired memberships are ignored.
  const dept = await work.resolveWorkView(stubP, DEPT, 'department');
  assert.deepEqual(dept.where.assigneeId.in.sort(), ['emp-1', 'emp-2']);
  assert.ok(!dept.where.assigneeId.in.includes('emp-9'), 'an expired department stint is not in the queue');

  // Founder is the unscoped view and is ROOT ONLY.
  assert.equal(await work.resolveWorkView(stubP, DEPT, 'founder'), null);
  assert.equal(await work.resolveWorkView(stubP, OWN, 'founder'), null);
  const all = await work.resolveWorkView(stubP, ROOT_ALL, 'founder');
  assert.equal(all.where.assigneeId, undefined, 'the founder view is not assignee-limited');
  assert.ok(all.where.status.in.includes('IN_PROGRESS'));

  // A plain member asking for the department view sees only their own work.
  const downgraded = await work.resolveWorkView(stubP, OWN, 'department');
  assert.deepEqual(downgraded.where.assigneeId.in, ['emp-1']);
});

test('the lifecycle is a closed state machine with a reopen', () => {
  const src = read('src/modules/core/projectors.ts');
  const block = src.slice(src.indexOf('const TASK_TRANSITIONS'));
  for (const state of ['OPEN', 'ACKNOWLEDGED', 'IN_PROGRESS', 'BLOCKED', 'DONE', 'CANCELLED']) {
    assert.match(block, new RegExp(`${state}:`), `missing state ${state}`);
  }
  assert.match(block, /DONE: \['OPEN'\]/, 'a done task can be reopened');
  assert.match(block, /CANCELLED: \['OPEN'\]/);
  assert.match(block, /BLOCKED: \['IN_PROGRESS'/, 'a blocked task can be unblocked');
  // Completing stamps the completion; reopening clears it.
  const fn = src.slice(src.indexOf('export async function transitionTask'));
  assert.match(fn, /data\.completedAt = now/);
  assert.match(fn, /data\.completedAt = null/);
  assert.match(fn, /coreAction\.update/);
  assert.match(fn, /coreActionEvent/);
  // The transition must not feed the retired audit table.
  assert.doesNotMatch(fn, /coreAuditEvent/);
  // An illegal move is refused, never silently written.
  assert.match(fn, /cannot move \$\{from\} → \$\{to\}/);
});

test('the routes expose the views and the lifecycle, scoped by resolveCaller', () => {
  const route = read('src/worker/routes/work.ts');
  assert.match(route, /app\.get\('\/api\/work\/queue'/);
  assert.match(route, /app\.post\('\/api\/work\/actions\/:id\/transition'/);
  assert.match(route, /resolveCaller\(/);
  assert.match(route, /canActOnTask\(/);
  assert.match(route, /return c\.json\(\{ error: result\.error \?\? 'illegal transition', from: result\.from \}, 409\)/, 'illegal move is a 409');
  assert.match(route, /resolveWorkView\(/);
  // The old URL still works and is the DONE transition.
  assert.match(route, /app\.post\('\/api\/work\/actions\/:id\/complete'/);
  const complete = route.slice(route.indexOf("'/api/work/actions/:id/complete'"));
  assert.match(complete, /to: 'DONE'/);
  assert.doesNotMatch(route, /coreAuditEvent/, 'the retired audit table must not be written from a route');
});

// ── Sidecar proof on real SQLite ───────────────────────────────────────────
test('the sidecar records first-ack, first-start, resolution, and clears on reopen', async () => {
  let DatabaseSync;
  try {
    ({ DatabaseSync } = await import('node:sqlite'));
  } catch {
    return;
  }
  const db = new DatabaseSync(':memory:');
  db.exec(read('migrations/0237_task_metadata.sql'));
  const handle = {
    prepare(sql) {
      const stmt = db.prepare(sql);
      const api = {
        _v: [],
        bind(...v) {
          api._v = v;
          return api;
        },
        async run() {
          return { meta: { changes: stmt.run(...api._v).changes } };
        },
        async all() {
          return { results: stmt.all(...api._v) };
        },
        async first() {
          return stmt.get(...api._v) ?? null;
        },
      };
      return api;
    },
  };

  await work.recordTransitionMeta({ DB: handle }, 'act-1', 'ACKNOWLEDGED');
  const acked = db.prepare('SELECT * FROM hlp_task_metadata WHERE actionId = ?').get('act-1');
  assert.ok(acked.acknowledgedAt, 'acknowledgedAt is stamped');
  assert.equal(acked.startedAt, null);

  // A second acknowledge must not move the clock.
  await new Promise((r) => setTimeout(r, 5));
  await work.recordTransitionMeta({ DB: handle }, 'act-1', 'ACKNOWLEDGED');
  const again = db.prepare('SELECT acknowledgedAt FROM hlp_task_metadata WHERE actionId = ?').get('act-1');
  assert.equal(again.acknowledgedAt, acked.acknowledgedAt, 'first-ack wins');

  await work.recordTransitionMeta({ DB: handle }, 'act-1', 'IN_PROGRESS');
  await work.recordTransitionMeta({ DB: handle }, 'act-1', 'DONE');
  const done = db.prepare('SELECT * FROM hlp_task_metadata WHERE actionId = ?').get('act-1');
  assert.ok(done.startedAt, 'startedAt is stamped');
  assert.equal(done.resolution, 'done');

  await work.recordTransitionMeta({ DB: handle }, 'act-1', 'OPEN');
  const reopened = db.prepare('SELECT resolution FROM hlp_task_metadata WHERE actionId = ?').get('act-1');
  assert.equal(reopened.resolution, null, 'reopening clears the resolution');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM hlp_task_metadata').get().n, 1, 'one sidecar row per task');
});
// ── The work SURFACES (P3-6 + the FAB My Work panel) ───────────────────────
const FRONTEND = join(ROOT, 'founder-os_frontend', 'src');
const readFE = (p) => readFileSync(join(FRONTEND, p), 'utf8');
const fmt = await import(pathToFileURL(bundleToFile(join(FRONTEND, 'work', 'format.ts'))).href);

test('the deadline filler is honest about overdue work', () => {
  const now = Date.parse('2026-12-17T10:00:00Z');
  assert.deepEqual(fmt.timeLeft('2026-12-17T12:14:00Z', now), { text: '2h 14m left', overdue: false });
  assert.deepEqual(fmt.timeLeft('2026-12-17T08:20:00Z', now), { text: '1h 40m overdue', overdue: true });
  assert.deepEqual(fmt.timeLeft('2026-12-19T11:00:00Z', now), { text: '2d 1h left', overdue: false });
  assert.equal(fmt.timeLeft(null, now), null, 'no due date = no filler');
  assert.equal(fmt.timeLeft('not-a-date', now), null);
});

test('the FE next moves never offer an illegal transition', () => {
  const src = read('src/modules/core/projectors.ts');
  const block = src.slice(src.indexOf('const TASK_TRANSITIONS'), src.indexOf('const EVENT_OF'));
  const map = {};
  for (const m of block.matchAll(/([A-Z_]+):\s*\[([^\]]*)\]/g)) {
    map[m[1]] = [...m[2].matchAll(/'([A-Z_]+)'/g)].map((x) => x[1]);
  }
  for (const status of ['OPEN', 'ACKNOWLEDGED', 'IN_PROGRESS', 'BLOCKED', 'DONE', 'CANCELLED']) {
    assert.ok(Array.isArray(map[status]), `backend has no transitions for ${status}`);
    for (const move of fmt.nextStatuses(status)) {
      assert.ok(map[status].includes(move.to), `FE offers ${status} → ${move.to} but the backend refuses it`);
    }
  }
});

test('the FAB drawer mounts the My Work panel; the console mounts the Work tab', () => {
  const drawer = readFE('components/notifications/NotificationDrawer.tsx');
  assert.match(drawer, /import \{ TaskPanel \} from "@\/components\/work\/TaskPanel"/);
  assert.match(drawer, /\{ key: "tasks", label: "Tasks" \}/, 'the drawer exposes a Tasks tab');
  assert.match(drawer, /filter === "tasks" \? \(\s*<TaskPanel \/>/, 'the Tasks tab renders the panel');

  const consoleSrc = readFE('components/ops-console/OpsConsole.tsx');
  assert.match(consoleSrc, /import \{ WorkTab \} from "\.\/WorkTab"/);
  assert.match(consoleSrc, /key: "work", label: "Open tasks"/);
  assert.match(consoleSrc, /tab === "work" \? \(\s*<WorkTab \/>/);
});

test('the work surfaces read the real API, never fetch directly', () => {
  const api = readFE('work/api.ts');
  assert.match(api, /`\/work\/queue\?view=/);
  assert.match(api, /`\/work\/actions\/\$\{encodeURIComponent\(id\)\}\/transition`/);
  assert.doesNotMatch(api, /\bfetch\(/);

  const opsApi = readFE('ops/api.ts');
  assert.match(opsApi, /`\/ops\/work\?/);

  const tab = readFE('components/ops-console/WorkTab.tsx');
  assert.match(tab, /useOpsWork\(/);
  assert.match(tab, /Needs assignment/);
  assert.doesNotMatch(tab, /\bfetch\(/);
});

test('the ops work route is admin-gated and lists assignment exceptions', () => {
  const route = read('src/worker/routes/ops.ts');
  const block = route.slice(route.indexOf("app.get('/api/ops/work'"));
  assert.ok(block.length > 0, 'the /api/ops/work route exists');
  assert.match(block, /const denied = await adminGuard\(c\)/, 'management-only');
  assert.match(block, /listOpenWork\(c\.env\.DB/);
  assert.match(block, /listAssignmentExceptions\(c\.env\.DB/);

  const api = read('src/modules/ops/work-api.ts');
  assert.match(api, /FROM core_action a LEFT JOIN core_employee/, 'tasks read the one master, with the assignee name');
  assert.match(api, /SELECT COUNT\(\*\) AS n FROM core_action/, 'real totals');
  assert.match(api, /const ACTIVE_WORK = "\('OPEN','ACKNOWLEDGED','IN_PROGRESS','BLOCKED'\)"/, 'done/cancelled are not live work');
  assert.match(api, /a\.status IN \$\{ACTIVE_WORK\}/);
  assert.match(api, /FROM hlp_assignment_exception/, 'needs-assignment reads the exception sidecar');
});

// ── P4-4: the overdue clock is a ledger event, not a log-only placeholder ──
test('overdue emits a deterministic core_log signal, not a private job row', () => {
  const od = read('src/modules/ops/overdue.ts');
  assert.match(od, /eventType: 'task\.overdue'/);
  assert.match(od, /domain: 'signal'/);
  assert.match(od, /const eventId = `task\.overdue:\$\{a\.id\}:\$\{today\}`/, 'the event id is stable per task per day');
  assert.match(od, /logStatement\(db, entry\)/, 'written through the ONE core_log writer');
  assert.match(od, /from '\.\.\/\.\.\/shared\/core-log'/, 'never raw SQL');
  assert.match(od, /if \(Number\(res\?\.meta\?\.changes \?\? 0\) <= 0\) continue/, 'the ledger dedupes; no second write/notify');
  assert.doesNotMatch(od, /coreSystemJob|core_system_job/, 'no second history table');

  // The old placeholder is gone from the code path (not just unused).
  const proj = read('src/modules/core/projectors.ts');
  assert.doesNotMatch(proj, /coreSystemJob|WOULD_ESCALATE|sweepEscalationsLogOnly/);
  const workRoute = read('src/worker/routes/work.ts');
  assert.doesNotMatch(workRoute, /sweepEscalationsLogOnly/, 'a GET no longer emits ledger events');
  // It moved onto the due-clock in cron.
  const cron = read('src/worker/cron.ts');
  assert.match(cron, /min % 30 === 0/);
  assert.match(cron, /sweepOverdue\(prisma as any, \[\], 200\)/);
});

test('the overdue signal is declared in the audit catalogue', () => {
  const cat = read('src/shared/audit-catalog.ts');
  assert.match(cat, /key: 'task\.overdue', domain: 'signal', status: 'covered', atomic: false/);
  assert.match(cat, /file: 'src\/modules\/ops\/overdue\.ts'/);
});

test('the sweep emits once per task per day on real SQLite', async () => {
  let DatabaseSync;
  try {
    ({ DatabaseSync } = await import('node:sqlite'));
  } catch {
    return;
  }
  // pino is CJS with dynamic require(): keep it external and bundle inside the
  // owning package so node resolves it (same pattern as gateway-pool.test.mjs).
  const bundleDir = join(BE, 'node_modules', '.cache', `guard-overdue-${process.pid}`);
  mkdirSync(bundleDir, { recursive: true });
  const od = await import(pathToFileURL(bundleToFile(join(BE, 'src', 'modules', 'ops', 'overdue.ts'), {
    external: ['pino', 'pino-pretty', 'dotenv', '@prisma/client'],
    define: { __dirname: '"/tmp/guard-void"' },
    outDir: bundleDir,
  })).href);
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE core_log (id TEXT PRIMARY KEY, domain TEXT, entityType TEXT, entityId TEXT, refId TEXT,
      refLabel TEXT, action TEXT, actorId TEXT, actorName TEXT, note TEXT, fromValue TEXT, toValue TEXT,
      qty NUMERIC, day TEXT, changesJson TEXT, createdAt TEXT, eventId TEXT, eventType TEXT, actorType TEXT,
      source TEXT, correlationId TEXT, causationId TEXT, schemaVersion INTEGER);
    CREATE UNIQUE INDEX ux_core_log_eventId ON core_log(eventId) WHERE eventId IS NOT NULL;
  `);
  const handle = {
    prepare(sql) {
      const stmt = db.prepare(sql);
      const api = {
        _v: [],
        bind(...v) { api._v = v; return api; },
        async run() { return { meta: { changes: stmt.run(...api._v).changes } }; },
        async all() { return { results: stmt.all(...api._v) }; },
        async first() { return stmt.get(...api._v) ?? null; },
      };
      return api;
    },
  };
  const p = {
    coreAction: {
      async findMany() {
        return [
          { id: 'act-due', title: 'Call the customer', category: 'estimate_followup', assigneeId: 'emp-1', dueAt: '2026-12-10', nextEscalationAt: '2026-12-10', escalationLevel: 1 },
          { id: 'act-later', title: 'Future work', category: 'x', assigneeId: 'emp-1', dueAt: '2999-01-01', nextEscalationAt: '2999-01-01', escalationLevel: 0 },
        ];
      },
    },
  };
  const first = await od.sweepOverdue(p, ['emp-1'], 200, handle);
  assert.equal(first.checked, 2);
  assert.equal(first.due, 1, 'only the past clock is due');
  assert.equal(first.emitted, 1);
  const row = db.prepare('SELECT * FROM core_log').get();
  assert.equal(row.eventType, 'task.overdue');
  assert.equal(row.domain, 'signal');
  assert.equal(row.entityId, 'act-due');
  assert.equal(row.entityType, 'core_action');
  assert.match(row.eventId, /^task\.overdue:act-due:/);
  assert.equal(row.id, row.eventId, 'the row id is the delivery key');

  // Second run the same day must emit nothing (INSERT OR IGNORE on eventId).
  const again = await od.sweepOverdue(p, ['emp-1'], 200, handle);
  assert.equal(again.due, 1);
  assert.equal(again.emitted, 0, 'the ledger dedupes the day');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM core_log').get().n, 1, 'one row per task per day');
  try { rmSync(bundleDir, { recursive: true, force: true }); } catch {}
});
