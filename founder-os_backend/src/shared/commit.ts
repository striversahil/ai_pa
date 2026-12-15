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
import { logStatement, type LogEntry } from './core-log';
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