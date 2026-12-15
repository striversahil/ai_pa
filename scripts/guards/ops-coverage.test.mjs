// ops-coverage — the coverage / rule engine contract (Phase 3, P3-1…P3-3, P3-9).
//
// Pins what a grep can prove: the rule tables are additive, the condition schema
// is canonical + closed, precedence is first-match-wins, coverage is derived from
// the rule (and dropped when it changes or is retired), the dispatcher is wired
// to the engine, and the console routes are admin-gated and grouped.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { bundleToFile } from './_bundle.mjs';

const ROOT = join(import.meta.dirname, '..', '..');
const BE = join(ROOT, 'founder-os_backend');
const read = (p) => readFileSync(join(BE, p), 'utf8');

const conditions = await import(pathToFileURL(bundleToFile(join(BE, 'src', 'modules', 'ops', 'conditions.ts'))).href);
const matching = await import(pathToFileURL(bundleToFile(join(BE, 'src', 'modules', 'ops', 'matching.ts'))).href);

const ROW = {
  eventType: 'enquiry.updated',
  domain: 'enquiry',
  source: 'UI',
  entityType: 'enquiry',
  entityId: 'ENQ-1',
  changes: { rateStatus: 'rates_received', amount: 150000, notes: '' },
  payload: { rateStatus: 'rates_received', amount: 150000 },
};

// ── Schema ──────────────────────────────────────────────────────────────────

test('migration 0235 declares the rule store additively (no drops, no deletes)', () => {
  const sql = read('migrations/0235_event_rules.sql');
  for (const t of ['hlp_event_rule', 'hlp_event_rule_action', 'hlp_event_rule_version']) {
    assert.match(sql, new RegExp(`CREATE TABLE IF NOT EXISTS ${t}\\b`), `missing table ${t}`);
  }
  assert.match(sql, /conditionHash/, 'the coverage identity is stored with the rule');
  assert.doesNotMatch(sql, /\bDROP\s+TABLE\b/i);
  assert.doesNotMatch(sql, /\bDELETE\s+FROM\b/i);
});

test('the condition hash is canonical: key order and numeric spelling do not change identity', () => {
  const a = { all: [{ path: 'changes.x', op: 'eq', value: '1' }, { path: 'changes.y', op: 'changed' }] };
  const b = { all: [{ path: 'changes.y', op: 'changed' }, { path: 'changes.x', op: 'eq', value: 1 }] };
  assert.equal(conditions.conditionHash(a), conditions.conditionHash(b));
  assert.notEqual(conditions.conditionHash(a), conditions.conditionHash({ all: [{ path: 'changes.x', op: 'neq', value: 1 }] }));
  // Empty condition = whole eventType → empty hash (the classification key's broadest form).
  assert.equal(conditions.conditionHash({}), '');
  assert.equal(conditions.isWholeType({ all: [] }), true);
});

test('every closed operator evaluates against the row', () => {
  const evalOne = (p) => conditions.evaluateCondition({ all: [p] }, ROW);
  assert.equal(evalOne({ path: 'changes.rateStatus', op: 'eq', value: 'rates_received' }), true);
  assert.equal(evalOne({ path: 'changes.rateStatus', op: 'neq', value: 'pending' }), true);
  assert.equal(evalOne({ path: 'changes.amount', op: 'gte', value: 100000 }), true);
  assert.equal(evalOne({ path: 'changes.amount', op: 'lt', value: 100000 }), false);
  assert.equal(evalOne({ path: 'changes.amount', op: 'gt', value: 150000 }), false);
  assert.equal(evalOne({ path: 'changes.amount', op: 'in', value: [1, 150000] }), true);
  assert.equal(evalOne({ path: 'domain', op: 'contains', value: 'nq' }), true);
  assert.equal(evalOne({ path: 'changes.amount', op: 'exists' }), true);
  assert.equal(evalOne({ path: 'changes.missing', op: 'exists' }), false);
  assert.equal(evalOne({ path: 'changes.notes', op: 'exists' }), false, 'empty string is absent');
  assert.equal(evalOne({ path: 'changes.rateStatus', op: 'changed' }), true);
  assert.equal(evalOne({ path: 'changes.never', op: 'changed' }), false);
  // any[] OR, all[] AND, empty matches everything.
  assert.equal(conditions.evaluateCondition({ any: [{ path: 'domain', op: 'eq', value: 'x' }, { path: 'domain', op: 'eq', value: 'enquiry' }] }, ROW), true);
  assert.equal(conditions.evaluateCondition({}, ROW), true);
});

test('the closed schema rejects unknown ops and misused operators', () => {
  assert.match(conditions.validateCondition({ all: [{ path: 'changes.x', op: 'regex', value: '.' }] }), /unknown operator 'regex'/);
  assert.match(conditions.validateCondition({ all: [{ path: 'domain', op: 'changed' }] }), /changes\.<field>/);
  assert.match(conditions.validateCondition({ all: [{ path: 'changes.x', op: 'in', value: 'nope' }] }), /array value/);
  assert.match(conditions.validateCondition({ all: [{ path: '', op: 'eq', value: 1 }] }), /missing a path/);
  assert.equal(conditions.validateCondition({ all: [{ path: 'changes.x', op: 'eq', value: 1 }] }), null);
});

// ── Precedence ──────────────────────────────────────────────────────────────

test('precedence is first-match-wins, and continueMatch composes', () => {
  const hit = { all: [{ path: 'changes.amount', op: 'gte', value: 1 }] };
  const first = { id: 'a', name: 'A', enabled: true, continueMatch: false, condition: hit, actions: [{ kind: 'ignore' }] };
  const broad = { id: 'b', name: 'B', enabled: true, continueMatch: false, condition: {}, actions: [{ kind: 'notify' }] };
  assert.deepEqual(matching.matchRules([first, broad], ROW).map((r) => r.id), ['a'], 'stops at the first match');
  assert.deepEqual(matching.matchRules([{ ...first, continueMatch: true }, broad], ROW).map((r) => r.id), ['a', 'b'], 'composes when told to');
  assert.deepEqual(matching.matchRules([{ ...first, enabled: false }, broad], ROW).map((r) => r.id), ['b'], 'disabled rules never match');
  assert.match(matching.matchTrace([], ROW), /unclassified/);
});

// ── Rule store ──────────────────────────────────────────────────────────────

test('coverage is derived from the rule and tracks edits exactly', () => {
  const src = read('src/modules/ops/rules.ts');
  assert.match(src, /export function coverageStatement/);
  assert.match(src, /INSERT INTO hlp_log_coverage/);
  // An edited condition drops the old decision…
  assert.match(src, /DELETE FROM hlp_log_coverage WHERE eventType = \? AND conditionHash = \?/);
  assert.match(src, /previous\.conditionHash !== rule\.conditionHash/);
  // …and a retired rule stops claiming coverage.
  assert.match(src, /if \(rule\.enabled\) stmts\.push\(coverageStatement/);
  // Versioned, never mutated in place.
  assert.match(src, /INSERT INTO hlp_event_rule_version/);
  assert.match(src, /ON CONFLICT\(ruleId, version\) DO NOTHING/);
});

test('the action set grows only with the engine (Phases 3-4)', () => {
  const src = read('src/modules/ops/rules.ts');
  assert.match(src, /RULE_ACTION_KINDS: readonly RuleActionKind\[\] = \['ignore', 'notify', 'task'\]/);
  assert.match(src, /is not supported yet/, 'SLA/escalation/channel must be rejected at save time');
  assert.match(src, /'ignore' must be the only action/);
  assert.match(src, /explicit recipients/);
  assert.match(src, /needs an explicit assignee/);
});

// ── Dispatcher wiring ───────────────────────────────────────────────────────

test('the dispatcher claims, evaluates, applies, finishes — and queues unmatched', () => {
  const src = read('src/modules/ops/dispatch.ts');
  assert.match(src, /loadRulesForEventType/);
  assert.match(src, /matchRules\(rules, record\)/);
  assert.match(src, /applyRuleActions/);
  assert.match(src, /isTriageEligible\(eventType\)/);
  assert.match(src, /enqueueUnmatched\(env/);
  assert.match(src, /ON CONFLICT\(consumer, eventId\) DO NOTHING/, 'claim is idempotent');
  assert.match(src, /leaseUntil/, 'claim carries a lease the cron can reclaim');
  assert.match(src, /reclaimStale/, 'the drain arm reclaims expired claims');
  assert.match(src, /hlp_log_failure/, 'exhausted claims go to the dead-letter sidecar');
  // The queue count is a live hint, never a payload.
  assert.match(src, /broadcastToEnv\(env, 'ops\.queue'/);
});

test('the unmatched queue is grouped by (eventType, entityType) with a real COUNT(*)', () => {
  const queue = read('src/modules/ops/queue.ts');
  assert.match(queue, /GROUP BY eventType, entityType/);
  assert.match(queue, /COUNT\(\*\) AS count/);
  assert.match(queue, /COUNT\(DISTINCT eventType \|\| '\|' \|\| entityType\)/);
  // Backfill is silent by default: it writes deliveries, never notifications.
  const backfill = queue.slice(queue.indexOf('export async function backfillRule'));
  assert.doesNotMatch(backfill.slice(0, 1800), /notifyAndBroadcast|notifyUsers/, 'history is never re-notified');
  assert.match(backfill, /hlp_log_delivery/);
});

// ── Routes ──────────────────────────────────────────────────────────────────

test('the ops console API is admin-gated, paged and read-only where it should be', () => {
  const route = read('src/worker/routes/ops.ts');
  for (const path of [
    '/api/ops/unclassified',
    '/api/ops/coverage',
    '/api/ops/rules',
    '/api/ops/events/trail',
    '/api/ops/preview',
  ]) {
    assert.ok(route.includes(path), `missing route ${path}`);
  }
  assert.match(route, /adminGuard/, 'cross-department authoring never drops below management');
  assert.match(route, /parsePageQuery/, 'lists page server-side (50/page house rule)');
  assert.match(route, /commit\(c, \[ruleSavedEntry/, 'a rule write is log-first atomic');
  assert.match(read('src/worker.ts'), /registerOpsRoutes\(app\)/, 'the route module is mounted');
  const api = read('src/modules/ops/api.ts');
  assert.match(api, /COUNT\(\*\)/, 'totals come from COUNT(*), never rows.length');
});

test('the triage whitelist only names declared, covered events', () => {
  const catalog = read('src/shared/audit-catalog.ts');
  const setBody = catalog.slice(catalog.indexOf('TRIAGE_EVENT_TYPES'));
  const keys = [...setBody.slice(0, setBody.indexOf(']);')).matchAll(/'([a-z]+\.[a-z_]+)'/g)].map((m) => m[1]);
  assert.ok(keys.length >= 5, 'the whitelist must be seeded');
  const entries = [...catalog.matchAll(/\{\s*key:\s*'([^']+)'([\s\S]*?)\},\s*\n/g)].map((m) => ({
    key: m[1],
    covered: /status:\s*'covered'/.test(m[2]),
  }));
  const covered = new Set(entries.filter((e) => e.covered).map((e) => e.key));
  const bad = keys.filter((k) => !covered.has(k));
  assert.deepEqual(bad, [], `triage-eligible but not a covered event: ${bad.join(', ')}`);
  assert.match(catalog, /export function isTriageEligible/);
});

test('coverage authoring is declared in the audit catalogue', () => {
  const catalog = read('src/shared/audit-catalog.ts');
  for (const key of ['rule.created', 'rule.updated', 'rule.backfilled']) {
    assert.ok(catalog.includes(`'${key}'`), `missing catalogue key ${key}`);
  }
  assert.ok(existsSync(join(BE, 'src', 'worker', 'routes', 'ops.ts')), 'the declared emitter file must exist');
});

test('the ops console replaced the old SQL console and never fetches from a component', () => {
  const fe = join(ROOT, 'founder-os_frontend', 'src');
  assert.equal(existsSync(join(fe, 'components', 'notifications-console')), false, 'the old console must stay deleted');
  for (const f of ['OpsConsole.tsx', 'UnclassifiedTab.tsx', 'CoverageTab.tsx', 'RulesTab.tsx', 'ClassifyDrawer.tsx', 'shared.tsx']) {
    assert.ok(existsSync(join(fe, 'components', 'ops-console', f)), `missing console file ${f}`);
  }
  // Fetch lives in the domain api; components read through the hooks.
  const api = readFileSync(join(fe, 'ops', 'api.ts'), 'utf8');
  assert.match(api, /\/ops\/unclassified/);
  assert.match(api, /\/ops\/coverage/);
  for (const f of ['OpsConsole.tsx', 'UnclassifiedTab.tsx', 'CoverageTab.tsx', 'RulesTab.tsx', 'ClassifyDrawer.tsx']) {
    const src = readFileSync(join(fe, 'components', 'ops-console', f), 'utf8');
    assert.doesNotMatch(src, /(^|[^.\w])fetch\(/, `${f} must not call fetch directly`);
  }
  const view = readFileSync(join(fe, 'views', 'notifications', 'NotificationsDashboard.tsx'), 'utf8');
  assert.match(view, /OpsConsole/, 'the stable /notifications URL mounts the new console');
  // The drawer must show the field-presence strip and the changed-field expansion.
  const drawer = readFileSync(join(fe, 'components', 'ops-console', 'ClassifyDrawer.tsx'), 'utf8');
  assert.match(drawer, /applyBackfill/, 'backfill is an explicit opt-in in the UI');
  const unclassified = readFileSync(join(fe, 'components', 'ops-console', 'UnclassifiedTab.tsx'), 'utf8');
  assert.match(unclassified, /FieldStrip/, 'the presence strip is shown before classifying');
  assert.match(unclassified, /ChangedChips/, 'changed fields expand for *.updated');
});
// ── Store proof: real SQLite, not a mock ────────────────────────────────────
// The coverage derivation is the tricky half (upsert on a composite key + delete
// the stale key on edit + delete on retire). A grep cannot prove it, so this runs
// the REAL statements against a real SQLite engine. Skipped (never faked) when
// the runtime has no node:sqlite.

async function sqliteHandle() {
  let DatabaseSync;
  try {
    ({ DatabaseSync } = await import('node:sqlite'));
  } catch {
    return null;
  }
  const db = new DatabaseSync(':memory:');
  // core_log only needs the shape the reader touches; the ops migrations are the
  // real, unmodified files applied to remote D1.
  db.exec(
    `CREATE TABLE core_log (id TEXT PRIMARY KEY, domain TEXT, entityType TEXT, entityId TEXT, refId TEXT,
       refLabel TEXT, action TEXT, actorId TEXT, actorName TEXT, note TEXT, fromValue TEXT, toValue TEXT,
       qty INTEGER, day TEXT, changesJson TEXT, createdAt TEXT, eventId TEXT, eventType TEXT, actorType TEXT,
       source TEXT, correlationId TEXT, causationId TEXT, schemaVersion INTEGER)`,
  );
  db.exec(read('migrations/0233_ops_ledger.sql'));
  db.exec(read('migrations/0235_event_rules.sql'));
  const prepare = (sql) => {
    const stmt = db.prepare(sql);
    const api = {
      _stmt: stmt,
      _values: [],
      bind(...v) {
        api._values = v;
        return api;
      },
      async run() {
        const r = stmt.run(...api._values);
        return { success: true, meta: { changes: Number(r?.changes ?? 0) } };
      },
      async all() {
        return { results: stmt.all(...api._values) };
      },
      async first() {
        return stmt.get(...api._values) ?? null;
      },
    };
    return api;
  };
  const handle = {
    prepare,
    async batch(list) {
      const out = [];
      for (const s of list) out.push(await s.run());
      return out;
    },
  };
  return { db, handle };
}

test('the rule store derives coverage, drops the stale key on edit, and retires it', async () => {
  const local = await sqliteHandle();
  if (!local) return;
  const rules = await import(pathToFileURL(bundleToFile(join(BE, 'src', 'modules', 'ops', 'rules.ts'))).href);
  const { db, handle } = local;

  const ratesCondition = { all: [{ path: 'changes.rateStatus', op: 'eq', value: 'rates_received' }] };
  const base = {
    id: 'r1',
    eventType: 'enquiry.updated',
    name: 'Rates received',
    priority: 100,
    enabled: true,
    continueMatch: false,
    condition: ratesCondition,
    conditionHash: conditions.conditionHash(ratesCondition),
    version: 1,
    note: '',
    createdAt: 't0',
    updatedAt: 't0',
    actions: [{ kind: 'notify', params: { employeeIds: ['e1'] } }],
  };
  for (const s of rules.ruleStatements(handle, base, 'admin')) await s.run();

  let coverage = db.prepare('SELECT conditionHash, decision, priority FROM hlp_log_coverage').all();
  assert.equal(coverage.length, 1, 'a rule writes exactly one coverage decision');
  assert.equal(coverage[0].decision, 'notify');
  const firstHash = coverage[0].conditionHash;
  assert.equal(firstHash, base.conditionHash);

  // Editing the CONDITION changes the classification key: the old decision must go.
  const amountCondition = { all: [{ path: 'changes.amount', op: 'gte', value: 100 }] };
  const v2 = rules.normalizeRuleInput(
    { eventType: 'enquiry.updated', condition: amountCondition, actions: [{ kind: 'ignore' }] },
    base,
  );
  for (const s of rules.ruleStatements(handle, v2, 'admin', base)) await s.run();
  coverage = db.prepare('SELECT conditionHash, decision FROM hlp_log_coverage').all();
  assert.equal(coverage.length, 1, 'the stale coverage key must be deleted, not left behind');
  assert.notEqual(coverage[0].conditionHash, firstHash);
  assert.equal(coverage[0].decision, 'ignore');

  // Retiring a rule stops claiming coverage (the dispatcher filters enabled=1,
  // so a leftover decision would be a lie the KPI reads).
  const retired = rules.normalizeRuleInput(
    { eventType: 'enquiry.updated', condition: v2.condition, actions: v2.actions, enabled: false },
    v2,
  );
  for (const s of rules.ruleStatements(handle, retired, 'admin', v2)) await s.run();
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM hlp_log_coverage').get().n, 0);

  // History is append-only snapshots, and the live row carries the newest version.
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM hlp_event_rule_version').get().n, 3);
  assert.equal(db.prepare('SELECT version FROM hlp_event_rule WHERE id = ?').get('r1').version, 3);
  assert.equal(db.prepare('SELECT enabled FROM hlp_event_rule WHERE id = ?').get('r1').enabled, 0);
});

// ── Phase 4: the task producer ──────────────────────────────────────────────

test('migration 0237 adds the task sidecar additively', () => {
  const sql = read('migrations/0237_task_metadata.sql');
  assert.match(sql, /CREATE TABLE IF NOT EXISTS hlp_task_metadata\b/);
  for (const col of ['actionId', 'acknowledgedAt', 'startedAt', 'sourceEventId', 'sourceRuleId', 'slaInstanceIds']) {
    assert.match(sql, new RegExp(col), `missing column ${col}`);
  }
  assert.doesNotMatch(sql, /\bDROP\s+TABLE\b/i);
  assert.doesNotMatch(sql, /\bDELETE\s+FROM\b/i);
});

test('the rule producer writes core_action through the one core module', () => {
  const src = read('src/modules/core/projectors.ts');
  assert.match(src, /export async function projectRuleTask\(/);
  assert.match(src, /p\.coreAction\.create\(/);
  assert.match(src, /p\.coreActionEvent\s*\.?\s*create\(|\.create\(\{\s*data: \{\s*id: newId\(\), actionId: id, eventType: 'opened'/);
  // Convergence: one OPEN task per (category, entityType, entityId).
  assert.match(src, /where: \{ category, status: 'OPEN', entityType, entityId \}/);
  // It must NOT feed the retired core_audit_event table.
  const ruleTask = src.slice(src.indexOf('export async function projectRuleTask'));
  assert.doesNotMatch(ruleTask, /coreAuditEvent/, 'new task writes must not target the retired audit table');
});

test('the ops layer owns provenance, the sidecar and the exception path', () => {
  const src = read('src/modules/ops/tasks.ts');
  assert.match(src, /projectRuleTask/);
  assert.match(src, /hlp_task_metadata/);
  assert.match(src, /sourceEventId/);
  assert.match(src, /recordAssignmentException/);
  // Task implies an assignment notification (the assignee must learn about it).
  assert.match(src, /New task assigned/);
  // It never writes core_* with raw SQL — that is the core module's job.
  assert.doesNotMatch(src, /INSERT\s+INTO\s+"?core_/i);
});

test('the dispatcher applies task actions and records what happened', () => {
  const outcomes = read('src/modules/ops/outcomes.ts');
  assert.match(outcomes, /createTasksForRule/);
  assert.match(outcomes, /parts\.push\('task'\)/);
  assert.match(outcomes, /resolution = parts\.length \? parts\.join\('\+'\) : 'ignore'/);
  assert.match(outcomes, /recordAssignmentException/, 'an unresolvable assignee is never dropped silently');
  const dispatch = read('src/modules/ops/dispatch.ts');
  assert.match(dispatch, /summary\.tasks \+= outcome\.created/);
  assert.match(dispatch, /id: key/, 'the ledger row id rides into the outcome for provenance');
});

test('the console offers a real task outcome', () => {
  const fe = join(ROOT, 'founder-os_frontend', 'src');
  const drawer = readFileSync(join(fe, 'components', 'ops-console', 'ClassifyDrawer.tsx'), 'utf8');
  assert.match(drawer, /Create task/);
  assert.match(drawer, /assigneeId: taskAssignee/);
  assert.match(drawer, /dueInHours/);
  const types = readFileSync(join(fe, 'ops', 'types.ts'), 'utf8');
  assert.match(types, /kind: "ignore" \| "notify" \| "task"/);
});
