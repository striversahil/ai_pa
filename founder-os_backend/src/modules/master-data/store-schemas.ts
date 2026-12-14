// store-schemas.ts — per-type additional-information schemas (Controller-owned).
//
// Split out of store.ts to keep the customer book under the 400-line cap
// (AGENTS.md); store.ts re-exports every function here, so callers keep
// importing from "./store".
import { masterDb, LIVE_WHERE } from "./store";

// ── Per-type additional-information schemas (Controller-owned) ────────────

/** Every schema row (one per client type). Missing table = no extra info. */
export async function listCustomerTypeSchemaRows(): Promise<any[]> {
  const db = masterDb();
  if (!db) return [];
  try {
    const res = await db.prepare('SELECT typeKey, label, sectionsJson, updatedBy, updatedAt FROM MasterCustomerTypeSchema ORDER BY typeKey').all();
    return (res?.results ?? []) as any[];
  } catch {
    return [];
  }
}

export async function getCustomerTypeSchemaRow(typeKey: string): Promise<any | null> {
  const db = masterDb();
  if (!db) return null;
  try {
    const row = await db.prepare('SELECT typeKey, label, sectionsJson, updatedBy, updatedAt FROM MasterCustomerTypeSchema WHERE typeKey = ?').bind(typeKey).first();
    return row ?? null;
  } catch {
    return null;
  }
}

/** Upsert one type's schema — the Controller save. Never touches customers;
 * stored answers stay even when a field is removed from the schema. */
export async function upsertCustomerTypeSchemaRow(
  typeKey: string,
  label: string,
  sectionsJson: string,
  actorId: string,
): Promise<void> {
  const db = masterDb();
  if (!db) throw new Error('database not ready');
  const iso = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO MasterCustomerTypeSchema (typeKey, label, sectionsJson, updatedBy, createdAt, updatedAt)
       VALUES (?,?,?,?,?,?)
       ON CONFLICT(typeKey) DO UPDATE SET
         label = excluded.label, sectionsJson = excluded.sectionsJson,
         updatedBy = excluded.updatedBy, updatedAt = excluded.updatedAt`,
    )
    .bind(typeKey, label, sectionsJson, actorId, iso, iso)
    .run();
}

/** Live customers carrying this type — primary base OR the JSON array. A
 *  schema/type delete is refused (409 names the count) while clients carry it.
 *  Tombstones are excluded: only the live book can keep a type alive. */
export async function countCustomersWithType(typeKey: string): Promise<number> {
  const db = masterDb();
  if (!db) return 0;
  const name = String(typeKey ?? '').trim();
  if (!name) return 0;
  try {
    const row = await db
      .prepare(
        `SELECT COUNT(*) AS n FROM core_customer WHERE ${LIVE_WHERE} AND (` +
        `"customerTypeBase" = ? COLLATE NOCASE OR ` +
        `instr(LOWER(COALESCE("customerTypesJson", '')), LOWER(?) ) > 0)`,
      )
      .bind(name, `"${name.toLowerCase()}"`)
      .first();
    return Number((row as any)?.n ?? 0) || 0;
  } catch {
    return 0;
  }
}

export async function deleteCustomerTypeSchemaRow(typeKey: string): Promise<boolean> {
  const db = masterDb();
  if (!db) throw new Error('database not ready');
  const res = await db.prepare('DELETE FROM MasterCustomerTypeSchema WHERE typeKey = ?').bind(typeKey).run();
  return (Number((res as any)?.meta?.changes ?? (res as any)?.changes ?? 0) || 0) > 0;
}
