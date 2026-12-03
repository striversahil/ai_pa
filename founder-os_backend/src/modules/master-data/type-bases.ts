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

/** Allowed client-type bases: every base present in the book plus every
 * sales-head rule (so a freshly added rule with zero customers is still
 * pickable), with the effective segment attached. This is the vocabulary
 * the drawer dropdown reads and type edits validate against. A type with an
 * authored schema is pickable even when no customer carries it yet. */
export async function getAllowedTypeBases(): Promise<Array<{ base: string; segment: string; count: number }>> {
  const fallback = ['Flour Mill', 'Chakki Mill', 'Maida Plant', 'Conveyor Belt', 'Reseller', 'Other', 'Unspecified'];
  try {
    const db = masterDb();
    if (!db) return fallback.map((base) => ({ base, segment: defaultTypeSegment(base), count: 0 }));
    const countsRes = await db.prepare(
      `SELECT customerTypeBase AS base, COUNT(*) AS n FROM core_customer GROUP BY customerTypeBase`,
    ).all().catch(() => null);
    const counts = new Map<string, number>();
    for (const r of ((countsRes?.results ?? []) as any[])) {
      const base = String(r?.base ?? '').trim() || 'Unspecified';
      counts.set(base, Number(r?.n ?? 0) || 0);
    }
    let rules = new Map<string, string>();
    try {
      const rulesRes = await db.prepare(`SELECT typeBase, segment FROM ClientTypeRule`).all();
      for (const r of ((rulesRes?.results ?? []) as any[])) {
        const base = String(r?.typeBase ?? '').trim();
        if (base) rules.set(base, String(r?.segment ?? ''));
      }
    } catch { /* table not applied yet — book bases still list */ }
    const bases = new Set<string>([...counts.keys(), ...rules.keys()]);
    for (const schema of await listTypeSchemas().catch(() => [])) {
      if (schema.typeKey) bases.add(schema.typeKey);
    }
    if (bases.size === 0) fallback.forEach((b) => bases.add(b));
    return [...bases]
      .map((base) => ({
        base,
        segment: rules.has(base) ? String(rules.get(base)) : defaultTypeSegment(base),
        count: counts.get(base) ?? 0,
      }))
      .sort((a, b) => b.count - a.count || a.base.localeCompare(b.base));
  } catch {
    return fallback.map((base) => ({ base, segment: defaultTypeSegment(base), count: 0 }));
  }
}
