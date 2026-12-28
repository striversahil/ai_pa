// D1 includes trigger writes in meta.changes. Ask SQLite for direct changes
// inside the SAME batch. Never assume every update costs exactly two rows:
// cascades, ignored conflicts and existing revision triggers all differ.
import { readTarget, recordReads } from './event-reads';
const reads = new WeakMap<D1PreparedStatement, string>();
const wrapped = new WeakMap<D1Database, D1Database>();
const original = new WeakMap<D1PreparedStatement, D1PreparedStatement>();
const mutation = /^\s*(?:insert|update|delete|replace)\b/i;

function countedStatement(db: D1Database, statement: D1PreparedStatement, table: string): D1PreparedStatement {
  const adapter = new Proxy(statement, {
    get(target, prop) {
      if (prop === 'bind') return (...args: unknown[]) => countedStatement(db, target.bind(...args), table);
      if (table && (prop === 'first' || prop === 'all' || prop === 'raw' || prop === 'run')) {
        return async (...args: unknown[]) => {
          const value = await Reflect.apply(target[prop], target, args);
          await recordReads(db, [table]);
          return value;
        };
      }
      if (prop === 'run') return async (...args: unknown[]) => {
        const bound = args.length ? target.bind(...args) : target;
        const [result, count] = await db.batch([bound, db.prepare('SELECT changes() AS directChanges')]);
        const changes = count.results?.[0]?.directChanges;
        return typeof changes === 'number' ? { ...result, meta: { ...result.meta, changes } } : result;
      };
      const value = Reflect.get(target, prop, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  if (table) reads.set(adapter, table);
  original.set(adapter, statement);
  return adapter;
}

// Preserve the native batch API (especially its size and result positions).
// Batch callers use changed/no-change semantics. Numeric totals use run().
export function eventDatabase(db: D1Database): D1Database {
  if (!db?.prepare || !db.batch) return db;
  const found = wrapped.get(db);
  if (found) return found;
  const adapter = new Proxy(db, {
    get(target, prop) {
      if (prop === 'prepare') return (sql: string) => {
        const statement = target.prepare(sql);
        const table = readTarget(sql);
        return table || mutation.test(sql) ? countedStatement(target, statement, table) : statement;
      };
      if (prop === 'batch') return async (queries: D1PreparedStatement[]) => {
        const results = await target.batch(queries.map(q => original.get(q) ?? q));
        await recordReads(target, queries.flatMap(q => reads.get(q) ?? []));
        return results;
      };
      const value = Reflect.get(target, prop, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  wrapped.set(db, adapter);
  wrapped.set(adapter, adapter);
  return adapter;
}
