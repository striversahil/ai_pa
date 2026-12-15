// shared/commit.ts — the ONE write path for a critical business mutation.
//
// Contract (OPERATIONS_PLATFORM_PLAN.md §2.1, §5):
//   db.batch([ logStatement(entry), ...businessStatements ])   ← ONE transaction
//   …then dispatch the exact rows just written, off the response (waitUntil).
//
// A D1 db.batch() is one transaction: the core_log entry and the business write
// commit together or not at all. Ordering the log first makes core_log the entry
// source. The caller passes business statements WITHOUT the log row — commit
// prepends it (and assigns stable ids) so there is exactly one place that decides
// the log-first order.
//
// This is deliberately not a second audit writer: it delegates to logStatement()
// from core-log.ts, the only module allowed to write the core_log table.
import { logStatement, logStatementIfRow, type LogEntry } from './core-log';
import { dispatchOps } from '../modules/ops/dispatch';

/** A LogEntry with the id/createdAt commit assigned, so dispatch can key on it. */
export type CommittedEntry = LogEntry & { id: string; createdAt: string };

export interface CommitOptions {
  /** Skip dispatch for rows that need no reaction (e.g. a pure audit row). */
  dispatch?: boolean;
}

function newId(): string {
  const g: any = globalThis as any;
  if (g.crypto?.randomUUID) return g.crypto.randomUUID();
  return `${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`;
}

function nowIso(): string {
  return new Date().toISOString();
}

/**
 * Build (but do not run) the log-first batch. Exported for tests and for callers
 * that must compose it into a larger batch.
 */
export function buildCommitBatch(
  db: D1Database,
  entries: LogEntry[],
  statements: D1PreparedStatement[],
): { rows: CommittedEntry[]; statements: D1PreparedStatement[] } {
  const rows: CommittedEntry[] = entries.map((e) => ({
    ...e,
    id: e.id || newId(),
    createdAt: e.createdAt || nowIso(),
  }));
  // Log rows FIRST, in the caller's entry order, then the business writes.
  const logStatements = rows.map((e) => logStatement(db, e));
  return { rows, statements: [...logStatements, ...statements] };
}

/**
 * Run the log-first atomic batch on a raw env + waitUntil (cron / runner use).
 * Returns the batch results so the caller can inspect meta.changes.
 */
export async function commitWith(
  env: any,
  entries: LogEntry[],
  statements: D1PreparedStatement[],
  opts: CommitOptions & { waitUntil?: (p: Promise<unknown>) => void } = {},
): Promise<any[]> {
  const db = env?.DB;
  if (!db || typeof db.batch !== 'function') throw new Error('commit(): D1 DB binding missing');
  if (!Array.isArray(entries) || entries.length === 0) {
    throw new Error('commit(): at least one core_log entry is required (log-first contract)');
  }
  if (!Array.isArray(statements) || statements.length === 0) {
    throw new Error('commit(): at least one business statement is required');
  }
  const { rows, statements: all } = buildCommitBatch(db, entries, statements);
  const results = await db.batch(all);

  const run = async () => {
    if (opts.dispatch === false) return;
    try {
      await dispatchOps(env, rows);
    } catch {
      /* dispatch is a reaction, never a write failure: the rows are durable */
    }
  };
  if (opts.waitUntil) opts.waitUntil(run().catch(() => {}));
  else await run();
  return results;
}

/**
 * Run the log-first atomic batch from a Hono request context. The reaction runs
 * inside `c.executionCtx.waitUntil`, so the response returns immediately while
 * rule evaluation starts within milliseconds of the commit.
 */
export async function commit(
  c: any,
  entries: LogEntry[],
  statements: D1PreparedStatement[],
  opts: CommitOptions = {},
): Promise<any[]> {
  const wu = c?.executionCtx?.waitUntil?.bind(c.executionCtx) as ((p: Promise<unknown>) => void) | undefined;
  return commitWith(c?.env, entries, statements, { ...opts, waitUntil: wu });
}

export interface CommitGatedResult {
  /** True when the guarded statement actually changed a row (the entry landed). */
  changed: boolean;
  results: any[];
}

/**
 * A CONDITIONAL batch for a guarded mutation. The guarded statement runs first;
 * the core_log entry is written only if the mutation left its row in place, all
 * in the SAME db.batch — so the audit and the write commit together, or neither
 * does. `buildGate` supplies that conditional INSERT (normally
 * `logStatementIfRow`), and `extraStatements` run last, rolled back with the rest.
 *
 * The primitive for an `INSERT OR IGNORE` or any create-with-a-fresh-id: an
 * unmatched write must not leave a "this happened" row behind. `changed` comes
 * from the guarded statement's own `meta.changes` (the D1-reliable read), and the
 * reaction (dispatch) runs only when it matched, so a no-op never notifies.
 *
 * NOT for a status-guarded UPDATE: a row that already existed cannot prove the
 * UPDATE matched, so that case still needs a version token (P1-5).
 */
export async function commitGatedWith(
  env: any,
  entry: LogEntry,
  guardedStatement: D1PreparedStatement,
  buildGate: (row: CommittedEntry) => D1PreparedStatement,
  extraStatements: D1PreparedStatement[] = [],
  opts: CommitOptions & { waitUntil?: (p: Promise<unknown>) => void } = {},
): Promise<CommitGatedResult> {
  const db = env?.DB;
  if (!db || typeof db.batch !== 'function') throw new Error('commitGated(): D1 DB binding missing');
  if (!guardedStatement) throw new Error('commitGated(): the guarded statement is required');
  const row: CommittedEntry = {
    ...entry,
    id: entry.id || newId(),
    createdAt: entry.createdAt || nowIso(),
  };
  const results = await db.batch([guardedStatement, buildGate(row), ...extraStatements]);
  const changed = Number(results?.[0]?.meta?.changes ?? 0) > 0;
  if (changed && opts.dispatch !== false) {
    const run = async () => {
      try {
        await dispatchOps(env, [row]);
      } catch {
        /* reaction, never the write */
      }
    };
    if (opts.waitUntil) opts.waitUntil(run().catch(() => {}));
    else await run();
  }
  return { changed, results };
}

/** Hono-context form of commitGated (reaction runs inside waitUntil). */
export async function commitGated(
  c: any,
  entry: LogEntry,
  guardedStatement: D1PreparedStatement,
  buildGate: (row: CommittedEntry) => D1PreparedStatement,
  extraStatements: D1PreparedStatement[] = [],
  opts: CommitOptions = {},
): Promise<CommitGatedResult> {
  const wu = c?.executionCtx?.waitUntil?.bind(c.executionCtx) as ((p: Promise<unknown>) => void) | undefined;
  return commitGatedWith(c?.env, entry, guardedStatement, buildGate, extraStatements, { ...opts, waitUntil: wu });
}