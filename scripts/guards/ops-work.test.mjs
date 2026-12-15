// ops-work — the Work engine's views + lifecycle contract (Phase 4, P4-3).
//
// Pins the parts that are easy to get wrong and expensive to get wrong: who may
// see which queue, who may move a task, which moves are legal, and that the
// sidecar records the lifecycle without ever becoming the task master.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { bundleToFile } from './_bundle.mjs';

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