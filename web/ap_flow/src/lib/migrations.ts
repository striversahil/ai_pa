import type { D1Database } from "./d1";

export interface Migration {
  /** Stable, ordered id. Never renumber an applied migration. */
  id: string;
  /** Additive, idempotent statements. D1 batches them as one transaction. */
  statements: string[];
}

/**
 * Ordered additive migrations for databases that already exist in production.
 * New tables and indexes belong in `schema.ts` (all CREATE ... IF NOT EXISTS);
 * this list is only for ALTERs and data backfills.
 */
export const MIGRATIONS: Migration[] = [];

export async function runMigrations(db: D1Database): Promise<void> {
  const applied = await db.prepare("SELECT id FROM schema_migrations").all<{ id: string }>();
  const done = new Set((applied.results ?? []).map((row) => row.id));
  for (const migration of MIGRATIONS) {
    if (done.has(migration.id)) continue;
    await db.batch([
      ...migration.statements.map((statement) => db.prepare(statement)),
      db.prepare("INSERT INTO schema_migrations (id) VALUES (?)").bind(migration.id),
    ]);
  }
}
