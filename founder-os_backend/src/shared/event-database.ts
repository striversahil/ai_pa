import { readTarget, readObservation } from './event-reads';

export type ReadTrace = { id: string; issued: number; recorded: number; excluded: number; helpers: number };
let current: () => ReadTrace | undefined = () => undefined;
// The Worker installs an async-context accessor, never request data on a singleton.
export function useReadTrace(access: typeof current) { current = access; }

const wrapped = new WeakMap<D1Database, D1Database>();
const original = new WeakMap<D1PreparedStatement, D1PreparedStatement>();
const reads = new WeakMap<D1PreparedStatement, string>();
const mutation = /^\s*(?:insert|update|delete|replace)\b/i;

function observations(db: D1Database, targets: string[], trace?: ReadTrace) {
  return targets.map(table => readObservation(db, table, trace ? `read_${trace.id}_${++trace.issued}` : undefined));
}

// Append after the original statements so SELECT changes(), result positions
// and caller dependencies are untouched. A failed audit rolls back the batch.
async function capturedBatch(db: D1Database, queries: D1PreparedStatement[], tables: string[]) {
  const trace = current();
  const targets = tables.filter(Boolean);
  const logs = observations(db, targets, trace);
  const result = await db.batch([...queries, ...logs]);
  // Do not throw after commit. Expose any ignored observation in the counters.
  const missed = logs.filter((_, i) => result[queries.length + i]?.meta?.changes === 0).length;
  if (missed) console.error('[capture] ignored read observations', missed);
  if (trace) {
    trace.recorded += logs.length - missed;
    trace.excluded += tables.length - logs.length;
  }
  return result.slice(0, queries.length);
}

function countedStatement(db: D1Database, statement: D1PreparedStatement, table?: string): D1PreparedStatement {
  const adapter = new Proxy(statement, {
    get(target, prop) {
      if (prop === 'bind') return (...args: unknown[]) => countedStatement(db, target.bind(...args), table);
      if (table !== undefined && ['first','all','raw','run'].includes(String(prop))) {
        return async (...args: unknown[]) => {
          const trace = current();
          if (!table || prop === 'raw') {
            // Native raw preserves duplicate column names and optional headers.
            const value = await Reflect.apply(Reflect.get(target, prop), target, args);
            if (table) {
              await db.batch(observations(db, [table], trace));
              if (trace) trace.recorded++;
            } else if (trace) trace.excluded++;
            return value;
          }
          const [result] = await capturedBatch(db, [target], [table]);
          if (prop !== 'first') return result;
          const row = result.results[0];
          if (!row) return null;
          if (typeof args[0] !== 'string') return row;
          if (!Object.prototype.hasOwnProperty.call(row, args[0])) throw new Error('D1_COLUMN_NOTFOUND');
          return row[args[0]];
        };
      }
      if (prop === 'run') return async (...args: unknown[]) => {
        const bound = args.length ? target.bind(...args) : target;
        const [result, count] = await db.batch([bound, db.prepare('SELECT changes() AS directChanges')]);
        const trace = current();
        if (trace) trace.helpers++;
        const changes = count.results?.[0]?.directChanges;
        return typeof changes === 'number' ? { ...result, meta: { ...result.meta, changes } } : result;
      };
      const value = Reflect.get(target, prop, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  if (table !== undefined) reads.set(adapter, table);
  original.set(adapter, statement);
  return adapter;
}

/** Synthetic read auditing writes one core_log row per SQL read and per GET.
 *  Production disables it by default via wrangler.toml (EVENT_READ_CAPTURE=off)
 *  after the login/D1 write-amplification incident; business events and physical
 *  row-change triggers stay on in every environment. Set on explicitly to test. */
export function readCaptureEnabled(env: any): boolean {
  return String(env?.EVENT_READ_CAPTURE ?? 'on').trim().toLowerCase() !== 'off';
}

/** Wrap DB with read observation only when the environment allows it. */
export function withEventDatabase<T extends Record<string, any>>(env: T): T {
  if (!env || !readCaptureEnabled(env) || !env.DB) return env;
  return { ...env, DB: eventDatabase(env.DB) };
}

export function eventDatabase(db: D1Database): D1Database {
  if (!db?.prepare || !db.batch) return db;
  const found = wrapped.get(db);
  if (found) return found;
  const adapter = new Proxy(db, {
    get(target, prop) {
      if (prop === 'prepare') return (sql: string) => {
        const statement = target.prepare(sql);
        const table = readTarget(sql);
        if (table || /^\s*(?:SELECT|WITH)\b/i.test(sql)) return countedStatement(target, statement, table);
        return mutation.test(sql) ? countedStatement(target, statement) : statement;
      };
      if (prop === 'batch') return (queries: D1PreparedStatement[]) =>
        capturedBatch(target, queries.map(q => original.get(q) ?? q), queries.flatMap(q => reads.get(q) ?? []));
      const value = Reflect.get(target, prop, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  wrapped.set(db, adapter);
  wrapped.set(adapter, adapter);
  return adapter;
}
