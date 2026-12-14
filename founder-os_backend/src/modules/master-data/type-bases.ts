// type-bases.ts — the pickable client-type vocabulary and the stored
// additional-information schemas that feed it.
//
// Split out of service.ts (400-line rule): both the customer patch path and
// the Controller schema endpoints need the SAME allowed-base list, and the
// drawer's union read needs the SAME parsed schema rows. One source each.
import { masterDb } from './store';
import { listCustomerTypeSchemaRows } from './store';
import { parseStoredSections, type CustomerTypeSchema } from './customer-schema';

/** Mill families count as end consumers unless a sales-head rule says
 * otherwise (mirrors client-segments.ts defaultSegmentFor). */
function defaultTypeSegment(base: string): string {
  const b = String(base ?? '').trim();
  if (b === 'Flour Mill' || b === 'Chakki Mill' || b === 'Maida Plant') return 'consumer';
  return '';
}

/** Every authored schema, one row per client type (empty when none yet). */
export async function listTypeSchemas(): Promise<CustomerTypeSchema[]> {
  const rows = await listCustomerTypeSchemaRows();
  return rows
    .map((row) => parseStoredSections(
      String((row as any)?.typeKey ?? ''),
      String((row as any)?.label ?? (row as any)?.typeKey ?? ''),
      (row as any)?.sectionsJson,
    ))
    .filter((s) => !!s.typeKey);
}

/** Allowed client-type bases: the Controller-owned registry
 *  (MasterCustomerType, mig 0231) UNION every live book base — primary AND
 *  secondary JSON values — plus sales-head rules and authored schemas as a
 *  safety net, with the effective segment attached. The union (never the
 *  registry alone) is the vocabulary the drawer dropdown reads and type edits
 *  validate against, so an import can never strand a client on an unpickable
 *  type. A registered type with zero clients is pickable — that closes the
 *  create gap. Tombstoned clients are excluded throughout. */
export async function getAllowedTypeBases(): Promise<Array<{ base: string; segment: string; count: number }>> {
  const fallback = ['Flour Mill', 'Chakki Mill', 'Maida Plant', 'Conveyor Belt', 'Reseller', 'Other', 'Unspecified'];
  try {
    const db = masterDb();
    if (!db) return fallback.map((base) => ({ base, segment: defaultTypeSegment(base), count: 0 }));
    // Registry casing wins (Controller-authored); live/rule/schema casings
    // merge onto it case-insensitively.
    const canonical = new Map<string, string>();
    const counts = new Map<string, number>();
    const touch = (raw: unknown, n = 0) => {
      const base = String(raw ?? '').trim();
      if (!base) return;
      const key = base.toLowerCase();
      if (!canonical.has(key)) canonical.set(key, base);
      counts.set(key, (counts.get(key) ?? 0) + n);
    };
    try {
      const regRes = await db.prepare('SELECT typeKey FROM MasterCustomerType').all().catch(() => null);
      for (const r of ((regRes?.results ?? []) as any[])) touch((r as any)?.typeKey);
    } catch { /* table not applied yet — book bases still list */ }
    try {
      const primaryRes = await db.prepare(
        `SELECT customerTypeBase AS base, COUNT(*) AS n FROM core_customer WHERE ("status" IS NULL OR "status" <> 'DELETED') GROUP BY customerTypeBase`,
      ).all().catch(() => null);
      for (const r of ((primaryRes?.results ?? []) as any[])) {
        const base = String((r as any)?.base ?? '').trim() || 'Unspecified';
        touch(base, Number((r as any)?.n ?? 0) || 0);
      }
    } catch { /* book unreadable — registry still lists */ }
    try {
      const secondaryRes = await db.prepare(
        `SELECT TRIM("j"."value") AS base, COUNT(*) AS n FROM core_customer, ` +
        `json_each(COALESCE("customerTypesJson", '[]')) AS "j" ` +
        `WHERE ("status" IS NULL OR "status" <> 'DELETED') ` +
        `AND json_valid(COALESCE("customerTypesJson", '[]')) ` +
        `AND TRIM(COALESCE("j"."value", '')) <> '' ` +
        `AND TRIM(COALESCE("j"."value", '')) <> TRIM(COALESCE("customerTypeBase", '')) ` +
        `GROUP BY TRIM("j"."value")`,
      ).all().catch(() => null);
      for (const r of ((secondaryRes?.results ?? []) as any[])) {
        touch((r as any)?.base, Number((r as any)?.n ?? 0) || 0);
      }
    } catch { /* no JSON secondaries — primaries still count */ }
    const rules = new Map<string, { base: string; segment: string }>();
    try {
      const rulesRes = await db.prepare(`SELECT typeBase, segment FROM ClientTypeRule`).all();
      for (const r of ((rulesRes?.results ?? []) as any[])) {
        const base = String(r?.typeBase ?? '').trim();
        if (base && !rules.has(base.toLowerCase())) {
          rules.set(base.toLowerCase(), { base, segment: String(r?.segment ?? '') });
        }
      }
    } catch { /* table not applied yet — book bases still list */ }
    for (const { base } of rules.values()) touch(base);
    for (const schema of await listTypeSchemas().catch(() => [])) {
      if (schema.typeKey) touch(schema.typeKey);
    }
    if (canonical.size === 0) fallback.forEach((b) => touch(b));
    return [...canonical.entries()]
      .map(([key, base]) => ({
        base,
        segment: rules.has(key) ? String(rules.get(key)?.segment ?? '') : defaultTypeSegment(base),
        count: counts.get(key) ?? 0,
      }))
      .sort((a, b) => b.count - a.count || a.base.localeCompare(b.base));
  } catch {
    return fallback.map((base) => ({ base, segment: defaultTypeSegment(base), count: 0 }));
  }
}
