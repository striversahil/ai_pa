// ops-ledger — the operations platform contract (OPERATIONS_PLATFORM_PLAN.md).
// Pins the pieces a grep can prove: the helper tables exist, the ONE commit path
// is log-first and atomic, the dispatcher is idempotent on (consumer, eventId),
// and live fan-out is tag-scoped instead of global.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const BE = join(ROOT, 'founder-os_backend');
const read = (p) => readFileSync(join(BE, p), 'utf8');

test('the ledger migration declares every helper table additively', () => {
  const sql = read('migrations/0233_ops_ledger.sql');
  for (const t of [
    'hlp_log_consumer',
    'hlp_log_delivery',
    'hlp_log_coverage',
    'hlp_resolution_queue',
    'hlp_entity_resolution',
    'hlp_assignment_exception',
    'hlp_log_failure',
    'hlp_channel_delivery',
    'hlp_log_archive',
  ]) {
    assert.match(sql, new RegExp(`CREATE TABLE IF NOT EXISTS ${t}\\b`), `missing table ${t}`);
  }
  // Idempotent / additive: no destructive DDL in the ledger migration.
  assert.doesNotMatch(sql, /\bDROP\s+TABLE\b/i);
  assert.doesNotMatch(sql, /\bDELETE\s+FROM\b/i);
});

test('the commit path is log-first inside ONE db.batch', () => {
  const src = read('src/shared/commit.ts');
  // It must reuse the single core_log writer, never raw SQL.
  assert.match(src, /from '\.\/core-log'/);
  assert.match(src, /logStatement\(/);
  assert.doesNotMatch(src, /INSERT\s+INTO\s+core_log/i);
  // The batch must be atomic and the log rows must come first.
  assert.match(src, /db\.batch\(all\)/);
  assert.match(src, /\[\.\.\.logStatements, \.\.\.statements\]/);
  // The log-first invariant is enforced, not advisory.
  assert.match(src, /at least one core_log entry is required/);
  // The reaction is off the response.
  assert.match(src, /dispatchOps\(env, rows\)/);
});

test('the dispatcher is idempotent on (consumer, eventId) and never throws', () => {
  const src = read('src/modules/ops/dispatch.ts');
  assert.match(src, /ON CONFLICT\(consumer, eventId\) DO NOTHING/);
  assert.match(src, /PRIMARY KEY \(consumer, eventId\)|consumer, eventId/);
  // Never let a reaction break the committed write.
  assert.match(src, /never throws|Never throws|catch/);
  // The cursor is the monotonic rowid (core_log has no sequence column).
  assert.match(src, /WHERE rowid > \?/);
  assert.match(src, /MAX\(hlp_log_consumer\.lastRowid, excluded\.lastRowid\)/);
});

test('the EventHub scopes fan-out by tag and keeps the legacy path', () => {
  const src = read('src/durable/event-hub.ts');
  assert.match(src, /acceptWebSocket\(pair\[1\], tags\)/);
  assert.match(src, /getWebSockets\(tag\)/);
  // Tagless broadcast still fans out to every socket (legacy data-changed).
  assert.match(src, /getWebSockets\(\)/);
  assert.match(src, /__tags/);
});

test('the events socket is tagged with user + employee scope', () => {
  const route = read('src/worker/routes/events.ts');
  assert.match(route, /resolveEmployeeKey/);
  assert.match(route, /viewerTags/);
  assert.match(route, /tag=\$\{encodeURIComponent/);
  const identity = read('src/modules/ops/identity.ts');
  assert.match(identity, /`user:\$\{uid\}`/);
  assert.match(identity, /`emp:\$\{employeeKey\}`/);
});

test('the notify wrapper broadcasts after a successful create', () => {
  const src = read('src/modules/ops/notify.ts');
  assert.match(src, /notifyUsers/);
  assert.match(src, /broadcastToEnv\(env, 'notifications'/);
});

test('the cron drain arm tails core_log and chat enters the ledger', () => {
  const dispatch = read('src/modules/ops/dispatch.ts');
  assert.match(dispatch, /export async function drainOps/);
  // First run seeds at the current head — history is never replayed.
  assert.match(dispatch, /COALESCE\(MAX\(rowid\), 0\)/);
  const cron = read('src/worker/cron.ts');
  assert.match(cron, /drainOps/, 'cron must register the drain arm');
  const chat = read('src/worker/routes/chat.ts');
  assert.match(chat, /eventType: 'message.sent'/, 'chat must log message.sent');
  assert.match(chat, /writeLog\(/, 'chat must write through the shared core_log helper');
});

test('one notification store: the duplicate hook/api/dock are gone, FAB is global', () => {
  const fe = join(ROOT, 'founder-os_frontend', 'src');
  assert.equal(existsSync(join(fe, 'hooks', 'useNotifications.ts')), false, 'duplicate hook must stay deleted');
  assert.equal(existsSync(join(fe, 'personal', 'api.ts')), false, 'duplicate personal/api must stay deleted');
  assert.equal(existsSync(join(fe, 'position-widgets', 'NotificationDock.tsx')), false, 'dashboard-only dock must stay deleted');
  const overlay = readFileSync(join(fe, 'components', 'notifications', 'NotificationOverlay.tsx'), 'utf8');
  assert.match(overlay, /NotificationFab/, 'the always-on FAB must mount once in the overlay');
  const page = readFileSync(join(fe, 'app', 'page.tsx'), 'utf8');
  assert.match(page, /NotificationProvider/, 'one provider tree wraps the app');
});

test('a real critical path is log-first: stock movements (P1-3)', () => {
  const mv = read('src/automations/stock/movements.ts');
  // The three stock write paths go through the ONE commit helper...
  assert.match(mv, /import \{ commitWith \} from '\.\.\/\.\.\/shared\/commit'/);
  assert.match(mv, /commitWith\(/);
  // ...build each entry through the ONE shaper, never a raw core_log INSERT.
  assert.match(mv, /import \{ stockEntry \} from '\.\/audit'/);
  assert.doesNotMatch(mv, /INSERT\s+INTO\s+core_log/i);
  // Every write path carries its entry (moved / approved / voided).
  assert.match(mv, /eventType: 'stock\.moved'/);
  assert.match(mv, /eventType: 'stock\.approved'/);
  assert.match(mv, /eventType: 'stock\.voided'/);
  // A non-Worker caller degrades to the existing chunked write + best-effort log.
  assert.match(mv, /function canCommit\(ctx\?: CommitCtx\)/);
  assert.match(mv, /await runBatch\(stmts\)/);
  // Stock builds {sql,params}; commitWith needs prepared statements.
  assert.match(mv, /function prepareAll\(db: any, stmts: Stmt\[\]\)/);
  // The route threads the request context (env + waitUntil) into the batch.
  const route = read('src/worker/routes/stock.ts');
  assert.match(route, /postMovements\(await readBody\(c\), actor, commitCtx\(c\)\)/);
  assert.match(route, /approveMovement\(c\.req\.param\('id'\) \?\? '', actor, commitCtx\(c\)\)/);
  assert.match(route, /voidMovement\(c\.req\.param\('id'\) \?\? '', await actorOf\(c\), commitCtx\(c\)\)/);
  // The entry shaper attaches a stable business id so a replay converges.
  const audit = read('src/automations/stock/audit.ts');
  assert.match(audit, /export function stockEntry/);
  assert.match(audit, /eventId: `\$\{a\.eventType\}:\$\{a\.movementId\}`/);
});

test('the Controller type registry commits log-first (P1-3, second domain)', () => {
  const src = read('src/modules/master-data/customer-types.ts');
  // The registry uses the SAME commit path, not a bespoke db.batch + logInBatch.
  assert.match(src, /import \{ commit \} from '\.\.\/\.\.\/shared\/commit'/);
  assert.match(src, /await commit\(\{ env: \{ DB: db \} \}, \[entry\], stmts\)/);
  assert.doesNotMatch(src, /\blogInBatch\(/);
  // The entry is the catalogue key and carries no reused eventId (a typeKey can
  // be deleted and recreated, which would collide on the unique index).
  assert.match(src, /eventType: 'customer\.client_type_changed'/);
  assert.doesNotMatch(src, /\beventId:/);
});

test('the estimate status path commits log-first through the shim (P1-4)', () => {
  const shim = read('src/shared/d1-prisma.ts');
  // The shim only BUILDS the update SQL; it never writes a core_log row itself
  // (it carries `$transaction`, which the core-log guard forbids beside a log writer).
  assert.match(shim, /updateStatement\(args: any = \{\}\): \{ sql: string; params: any\[\] \}/);
  assert.doesNotMatch(shim, /from '\.\/core-log'/);
  const sync = read('src/modules/estimates/status-sync.ts');
  // D1 runtime: the shared commit helper prepends the entry in ONE db.batch.
  assert.match(sync, /typeof model\.updateStatement === 'function'/);
  assert.match(sync, /commitWith\(\{ DB: db \}, \[statusEntry\], \[db\.prepare\(upd\.sql\)\.bind\(\.\.\.upd\.params\)\], \{\}\)/);
  // Postgres/Express or a helper-less shim keeps the honest fallback.
  assert.match(sync, /await model\.update\(\{ where: \{ estimateId \}, data \}\)/);
  assert.match(sync, /logEstimateStatus\(/);
});

test('the HR leave apply path commits log-first through the shim create (P1-4)', () => {
  const shim = read('src/shared/d1-prisma.ts');
  // The shim builds the INSERT and hands back the generated id for the entry.
  assert.match(shim, /createStatement\(args: any = \{\}\): \{ sql: string; params: any\[\]; id: string \}/);
  const leave = read('src/automations/human-resources/leave-requests.ts');
  assert.match(leave, /typeof model\.createStatement === 'function'/);
  assert.match(leave, /commitWith\(\{ DB: db \}, \[entry\], \[db\.prepare\(ins\.sql\)\.bind\(\.\.\.ins\.params\)\], \{\}\)/);
  // Postgres/Express keeps create + best-effort log.
  assert.match(leave, /await model\.create\(\{ data \}\)/);
  const audit = read('src/automations/human-resources/audit.ts');
  assert.match(audit, /export function hrEntry/);
});

test('thread writes commit log-first (thread.replied is triage-eligible)', () => {
  const store = read('src/modules/enquiry-threads/store.ts');
  // The store now hands back prepared statements instead of running them.
  assert.match(store, /export function insertThreadStatement\(db: D1, t: EnquiryThread\): any/);
  assert.match(store, /export function saveThreadStateStatement\(db: D1, t: EnquiryThread\): any/);
  const svc = read('src/modules/enquiry-threads/service.ts');
  // The thread write leads its batch; a revision change (a Sales query on a
  // quoted enquiry, enquiry-threads/revision.ts) rides the SAME batch.
  assert.match(svc, /const stmts = \[insertThreadStatement\(db, r\.value\)\];/);
  assert.match(svc, /commitWith\(\{ DB: db \}, \[entry\], stmts, \{\}\)/);
  assert.match(svc, /commitWith\(\{ DB: db \}, \[entry\], end \? \[saveThreadStateStatement\(db, next\), end\] : \[saveThreadStateStatement\(db, next\)\], \{\}\)/);
  // No post-write best-effort log remains on these paths.
  assert.doesNotMatch(svc, /logThread\(/);
  const audit = read('src/modules/enquiry-threads/audit.ts');
  assert.match(audit, /export function threadEntry/);
});

test('the quotation Accept batch is log-first (P1-3, core-quote)', () => {
  const accept = read('src/modules/core-quote/accept.ts');
  // The batch array must place the log rows BEFORE the business statements.
  const logIdx = accept.indexOf('logStatement(d1,');
  const stmtsIdx = accept.indexOf('...stmts.map((s) => d1.prepare');
  assert.ok(logIdx > -1, 'Accept must log the entry rows');
  assert.ok(stmtsIdx > -1, 'Accept must still write the order rows');
  assert.ok(logIdx < stmtsIdx, 'log rows must precede the derived order rows');
  // The old log-last helper is gone (it encoded the wrong order).
  const audit = read('src/modules/core-quote/audit.ts');
  assert.doesNotMatch(audit, /quoteEntriesInBatch/);
  assert.doesNotMatch(audit, /logInBatch/);
});

test('the business-history append batch is log-first (P1-3, client-link)', () => {
  const history = read('src/modules/client-link/history.ts');
  assert.match(history, /eventType: 'customer\.business_history\.updated'/);
  // The entry precedes the two projection UPDATEs inside the same db.batch.
  const logIdx = history.indexOf('logStatement(db,');
  const custIdx = history.indexOf('UPDATE core_customer SET business_history');
  const markerIdx = history.indexOf('UPDATE EstimateDetail SET historyStatus = ?,');
  assert.ok(logIdx > -1, 'the append must write its entry');
  assert.ok(custIdx > -1 && markerIdx > -1, 'both projection rows must still be written');
  assert.ok(logIdx < custIdx && logIdx < markerIdx, 'the entry must precede the projections');
  // One batch, not three statements.
  assert.equal((history.match(/db\.batch\(\[/g) ?? []).length, 1);
});

test('debtor situation writes commit log-first (P1-3, debtors-tracker)', () => {
  const customers = read('src/automations/debtors-tracker/customers.ts');
  // The shaper rides the same batch as the domain's existing statement planner.
  assert.match(customers, /commitWith\(\{ DB: db \}, \[entry\], \[db\.prepare\(statement\.sql\)\.bind\(\.\.\.statement\.params\)\]/);
  assert.match(customers, /const statement = paymentCustomerUpdate\(key, data\)/);
  assert.match(customers, /const entry = debtorEntry\(\{/);
  // core_log is D1-only: the frozen Express runtime runs the statement alone.
  assert.match(customers, /else await runStatements\(\[statement\]\)/);
  // The old out-of-batch update on THIS path is gone (the file has another
  // PaymentCustomer write in updateCustomerContact, which is a separate concern).
  const fn = customers.slice(customers.indexOf('export async function updateCustomerSituation'));
  const body = fn.slice(0, fn.indexOf('\n}'));
  assert.doesNotMatch(body, /prisma\.paymentCustomer\.update\(/);
  const audit = read('src/automations/debtors-tracker/audit.ts');
  assert.match(audit, /export function debtorEntry/);
});

test('the audit writer honours the eventId unique index (no replay twins)', () => {
  const coreLog = read('src/shared/core-log.ts');
  // Both writers must IGNORE, not throw: inside a batch a thrown UNIQUE would
  // roll back the business rows committed with the entry.
  assert.match(coreLog, /INSERT OR IGNORE INTO core_log \$\{LOG_COLUMNS\} VALUES \$\{LOG_PLACEHOLDERS\}/);
  assert.match(coreLog, /INSERT OR IGNORE INTO core_log \$\{LOG_COLUMNS\}\n\s+SELECT \$\{LOG_SELECT_VALUES\}/);
  // There is no bare INSERT left in the one audit writer.
  const inserts = coreLog.match(/INSERT(?: OR IGNORE)? INTO core_log/g) ?? [];
  assert.equal(inserts.length, 2);
  assert.ok(inserts.every((s) => s === 'INSERT OR IGNORE INTO core_log'), inserts.join(' | '));
  // The dialer is the one domain whose rows must carry the key (it replays).
  const call = read('src/modules/dialer/audit.ts');
  assert.match(call, /eventId: `call:\$\{a\.callId\}:\$\{a\.eventType\}\$\{a\.disposition \? `:\$\{a\.disposition\}` : ''\}`/);
});

test('SQLite: OR IGNORE + the partial unique index dedupes a replay', async (t) => {
  let DatabaseSync;
  try { ({ DatabaseSync } = await import('node:sqlite')); } catch { return t.skip('node:sqlite unavailable'); }
  const db = new DatabaseSync(':memory:');
  // The real DDL: migration 0225 (partial-unique only where eventId IS NOT NULL).
  db.exec('CREATE TABLE core_log(id TEXT PRIMARY KEY, eventId TEXT, note TEXT)');
  db.exec('CREATE UNIQUE INDEX ux_core_log_eventId ON core_log(eventId) WHERE eventId IS NOT NULL');
  const write = db.prepare('INSERT OR IGNORE INTO core_log(id, eventId, note) VALUES(?,?,?)');
  // The SAME call re-synced 19 times in one second, as observed in production.
  for (let i = 0; i < 19; i++) write.run(`row-${i}`, 'call:abc:call.dispositioned:BUSY', 'BUSY');
  assert.equal(db.prepare('SELECT COUNT(*) c FROM core_log').get().c, 1, '19 replays must land one row');
  // A genuine re-disposition is a different key, so that change IS recorded.
  write.run('row-20', 'call:abc:call.dispositioned:NOT_INTERESTED', 'NOT_INTERESTED');
  assert.equal(db.prepare('SELECT COUNT(*) c FROM core_log').get().c, 2);
  // A row with no eventId is outside the partial index and may repeat (you cannot
  // dedupe what carries no key) — the pre-0225/other-domain behaviour is unchanged.
  write.run('row-21', null, 'x'); write.run('row-22', null, 'x');
  assert.equal(db.prepare('SELECT COUNT(*) c FROM core_log WHERE eventId IS NULL').get().c, 2);
  db.close();
});

test('dispatch moves lines and entries in one log-first batch (P1-3, crm)', () => {
  const io = read('src/modules/crm/store-parts/io.ts');
  // The order.* mapping moved to the domain's single audit home.
  const audit = read('src/modules/crm/audit.ts');
  assert.match(audit, /export function orderEventEntry/);
  assert.match(audit, /dispatch: 'order\.dispatched'/);
  assert.match(io, /import \{ logOrderEvent, orderEventEntry \} from "\.\.\/audit"/);
  // writeEvent keeps its signature for the 13 single-write call sites.
  assert.match(io, /export async function writeEvent\(args: OrderEventInput\): Promise<void> \{/);
  assert.match(io, /await logOrderEvent\(args\);/);
  // dispatchOrder plans the whole dispatch, then commits it once.
  assert.match(io, /const moves: Array<\{ id: string; data: Record<string, unknown>; entry: OrderEventInput \}> = \[\];/);
  assert.match(io, /await commitItemMoves\(moves\);/);
  assert.match(io, /commitWith\(\{ DB: db \}, moves\.map\(\(m\) => orderEventEntry\(m\.entry\)\), stmts, \{\}\)/);
  // The per-item update+log inside the dispatch loop is gone.
  const fn = io.slice(io.indexOf('export async function dispatchOrder'));
  const body = fn.slice(0, fn.indexOf('const fresh = await loadRawItems'));
  assert.doesNotMatch(body, /prisma\.crmSoItem\.update\(/);
  assert.doesNotMatch(body, /await writeEvent\(/);
});

test('accounts cash writes commit log-first (P1-3)', () => {
  const cash = read('src/automations/accounts/cash.ts');
  assert.match(cash, /import \{ logAccounts, accountsEntry \} from '\.\/audit'/);
  // Create, update and void each use the shim builder + the shared commit helper.
  assert.match(cash, /typeof model\.createStatement === 'function'/);
  assert.match(cash, /typeof model\.updateStatement === 'function'/);
  assert.match(cash, /commitWith\(\{ DB: db \}, \[accountsEntry\(logInput\)\]/);
  // The Postgres/Express fallbacks stay.
  assert.match(cash, /await model\.create\(\{ data: full \}\)/);
  const audit = read('src/automations/accounts/audit.ts');
  assert.match(audit, /export function accountsEntry/);
});

test('conditional log lands only when the guarded create made its row', () => {
  const coreLog = read('src/shared/core-log.ts');
  assert.match(coreLog, /export function logStatementIfRow/);
  // The gate is a row-existence SELECT, never a changes() counter (D1 does not
  // carry that counter between statements of a batch).
  assert.match(coreLog, /SELECT \$\{LOG_SELECT_VALUES\} FROM "\$\{at\.table\}" WHERE "id" = \?/);
  assert.doesNotMatch(coreLog, /WHERE\s+changes\(\)/);
  assert.match(coreLog, /unsafe table name/);
  const commit = read('src/shared/commit.ts');
  assert.match(commit, /export async function commitGatedWith/);
  assert.match(commit, /export async function commitGated/);
  // Guarded statement FIRST, gated entry second (it reads the guard's row).
  assert.match(commit, /db\.batch\(\[guardedStatement, buildGate\(row\), \.\.\.extraStatements\]\)/);
  // `changed` comes from the guarded statement's own meta.changes.
  assert.match(commit, /results\?\.\[0\]\?\.meta\?\.changes/);
  // The reaction runs only when the guard matched.
  assert.match(commit, /if \(changed && opts\.dispatch !== false\)/);
  const drafts = read('src/modules/field-reporting/drafts.ts');
  assert.match(drafts, /commitGated\(/);
  assert.match(drafts, /insertDraftStatement\(db, draft\)/);
  assert.match(drafts, /logStatementIfRow\(db, row, \{ table: 'FieldReportDraft', id: draft\.id \}\)/);
  assert.match(drafts, /fieldvisit\.received/);
});

test('SQLite: a row-existence gate writes the audit row only on a real insert', async (t) => {
  let DatabaseSync;
  try { ({ DatabaseSync } = await import('node:sqlite')); } catch { return t.skip('node:sqlite unavailable'); }
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE d(id TEXT PRIMARY KEY, ext TEXT UNIQUE); CREATE TABLE audit(id TEXT, draft TEXT);');
  const insert = 'INSERT OR IGNORE INTO d(id, ext) VALUES (?, ?)';
  const gate = 'INSERT INTO audit(id, draft) SELECT ?, id FROM d WHERE id = ?';
  // First attempt: the row lands, so the gate fires.
  db.prepare(insert).run('id-1', 'same-submission');
  db.prepare(gate).run('hit', 'id-1');
  // Second attempt for the same external id: ignored (fresh id never inserted),
  // so the gate selects nothing.
  db.prepare(insert).run('id-2', 'same-submission');
  db.prepare(gate).run('miss', 'id-2');
  const rows = db.prepare('SELECT id, draft FROM audit ORDER BY id').all();
  assert.deepEqual(rows.map((r) => [String(r.id), String(r.draft)]), [['hit', 'id-1']]);
  db.close();
});