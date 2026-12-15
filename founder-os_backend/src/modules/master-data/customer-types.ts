// customer-types.ts — Controller CRUD for the client-type REGISTRY itself.
//
// Split out of customer-schema-service.ts (400-line rule): schemas author the
// extra QUESTIONS per type; this module owns which types EXIST. One row per
// allowed type in MasterCustomerType (mig 0231), sales-head/root writes, and
// the pickable vocabulary stays the union in type-bases.ts — so Customer
// Master, the enquiry account picker and the Field Logger phone form sync
// with no per-surface wiring.
//
// Delete is force-retype (founder decision 2026-12-14): a type carried by
// live clients is deleted only with `replaceWith` naming another allowed
// type, and every carrier — clients (primary base, JSON array AND the legacy
// display), pending field-report drafts, configured form sources and dialer
// campaign filters — moves in the same call. Refusing left the type
// undeletable in practice; retiring/hiding left edits re-validating against
// a type the client still carries.
import { cacheDelPrefix } from '../../shared/cache';
import { commit } from '../../shared/commit';
import type { LogEntry } from '../../shared/core-log';
import {
  customerTypeLabel, customerTypesFromRow, normalizeCustomerTypes,
} from './customer-schema';
import { cleanText } from './parse';
import { getAllowedTypeBases } from './type-bases';
import { masterDb, LIVE_WHERE, countCustomersWithType } from './store';
import { invalidateMasterDataCache, MasterDataError, type Actor } from './service';

/** The blank bucket is derived (empty base renders as Unspecified), never
 *  created or deleted. */
const BLANK = 'unspecified';

export function cleanTypeName(v: unknown): string {
  return cleanText(v, 80).replace(/\s+/g, ' ').trim();
}

function blankCheck(name: string, verb: string): void {
  if (name.toLowerCase() === BLANK) {
    throw new MasterDataError(`Unspecified is the built-in blank bucket — it cannot be ${verb}`, 400);
  }
}

/** Controller create — a brand-new type with zero clients becomes pickable
 *  everywhere on the next vocabulary read (409 on case-insensitive dup). */
export async function createCustomerType(
  nameParam: unknown,
  actor: Actor,
): Promise<{ typeKey: string }> {
  const name = cleanTypeName(nameParam);
  if (!name) throw new MasterDataError('client type name is required', 400);
  blankCheck(name, 'created');
  const allowed = await getAllowedTypeBases();
  const dup = allowed.find((a) => a.base.toLowerCase() === name.toLowerCase());
  if (dup) throw new MasterDataError(`client type '${dup.base}' already exists`, 409);
  const db = masterDb();
  if (!db) throw new MasterDataError('database not ready', 503);
  const iso = new Date().toISOString();
  const stmts = [
    db.prepare('INSERT INTO MasterCustomerType (typeKey, createdBy, createdAt) VALUES (?,?,?)')
      .bind(name, actor.id, iso),
  ];
  const entry: LogEntry = {
    domain: 'master-data',
    entityType: 'customer-type',
    entityId: name,
    refLabel: name,
    action: 'client-type-changed',
    eventType: 'customer.client_type_changed',
    actorId: actor.id,
    actorName: actor.name,
    source: 'UI',
    note: 'created',
    changes: { created: true },
  };
  // Log-first: the registry row and its entry commit together (ONE db.batch).
  await commit({ env: { DB: db } }, [entry], stmts);
  await invalidateMasterDataCache();
  return { typeKey: name };
}

export interface DeleteTypeResult {
  typeKey: string;
  replacement: string | null;
  clientsRetyped: number;
  draftsRetyped: number;
  campaignsRetyped: number;
}

interface RetypeTarget {
  id: string;
  base: string;
  display: string;
  json: string;
}

/** Every live carrier of `oldLower`, computed with the SAME helpers the
 *  write path validates against (customer-schema.ts). Paged — a full book
 *  retype must never blow the D1 row cap in one SELECT. */
async function collectRetypeTargets(
  db: any,
  oldLower: string,
  replacement: string,
): Promise<RetypeTarget[]> {
  const out: RetypeTarget[] = [];
  let cursor = '';
  for (let page = 0; page < 40; page++) {
    const res = await db.prepare(
      `SELECT id, customerTypeBase, customerTypeTag, customerTypesJson ` +
      `FROM core_customer WHERE id > ? AND ${LIVE_WHERE} ORDER BY id LIMIT 500`,
    ).bind(cursor).all().catch(() => null);
    const rows: any[] = res?.results ?? [];
    if (rows.length === 0) break;
    for (const row of rows) {
      const types = customerTypesFromRow(row);
      if (!types.some((t) => t.toLowerCase() === oldLower)) continue;
      const seen = new Set<string>();
      const next: string[] = [];
      for (const t of types) {
        const swapped = t.toLowerCase() === oldLower ? replacement : t;
        const k = swapped.toLowerCase();
        if (seen.has(k)) continue;
        seen.add(k);
        next.push(swapped);
      }
      let base = String(row?.customerTypeBase ?? '');
      if (base.toLowerCase() === oldLower) base = replacement;
      if (!next.some((t) => t.toLowerCase() === base.toLowerCase())) next.unshift(base);
      out.push({
        id: String(row?.id ?? ''),
        base,
        display: customerTypeLabel(next, String(row?.customerTypeTag ?? '')),
        json: JSON.stringify(normalizeCustomerTypes(next)),
      });
    }
    cursor = String(rows[rows.length - 1]?.id ?? '');
    if (rows.length < 500) break;
  }
  return out;
}

/** Controller delete. Zero carriers → simple remove. Carriers → `replaceWith`
 *  (another allowed type) is REQUIRED (409 with the count otherwise) and every
 *  carrier moves in the same call; the schema row, segment rule and registry
 *  row go in the final batch beside the audit row. */
export async function deleteCustomerType(
  nameParam: unknown,
  replaceWithParam: unknown,
  actor: Actor,
): Promise<DeleteTypeResult> {
  const requested = cleanTypeName(nameParam);
  if (!requested) throw new MasterDataError('client type is required', 400);
  blankCheck(requested, 'deleted');
  const allowed = await getAllowedTypeBases();
  const hit = allowed.find((a) => a.base.toLowerCase() === requested.toLowerCase());
  if (!hit) throw new MasterDataError('unknown client type ' + requested, 404);
  const oldKey = hit.base;
  const oldLower = oldKey.toLowerCase();
  const inUse = await countCustomersWithType(oldKey);
  const replacementRaw = cleanTypeName(replaceWithParam);
  if (inUse > 0 && !replacementRaw) {
    const err = new MasterDataError(
      String(inUse) + ' client(s) are still of type ' + oldKey +
      ' — choose a replacement type to move them to',
      409,
    );
    (err as any).code = 'REPLACEMENT_REQUIRED';
    (err as any).inUse = inUse;
    throw err;
  }
  let replacement = '';
  if (replacementRaw) {
    blankCheck(replacementRaw, 'used as a replacement');
    if (replacementRaw.toLowerCase() === oldLower) {
      throw new MasterDataError('replacement must be a different client type', 400);
    }
    const rep = allowed.find((a) => a.base.toLowerCase() === replacementRaw.toLowerCase());
    if (!rep) {
      throw new MasterDataError(
        'unknown replacement client type ' + replacementRaw + ' — create it in the Controller first', 400);
    }
    replacement = rep.base;
  }
  const db = masterDb();
  if (!db) throw new MasterDataError('database not ready', 503);

  // ── Retype every carrier (chunked batches — a full book must not 503) ──
  let clientsRetyped = 0;
  if (inUse > 0) {
    const targets = await collectRetypeTargets(db, oldLower, replacement);
    for (let i = 0; i < targets.length; i += 50) {
      const chunk = targets.slice(i, i + 50);
      await db.batch(chunk.map((t) =>
        db.prepare(
          'UPDATE core_customer SET customerTypeBase = ?, customerType = ?, customerTypesJson = ? WHERE id = ?',
        ).bind(t.base, t.display, t.json, t.id),
      ));
    }
    clientsRetyped = targets.length;
  }

  // ── Pending drafts + configured sources follow the replacement ──────────
  let draftsRetyped = 0;
  if (replacement) {
    try {
      const r: any = await db.prepare(
        `UPDATE FieldReportDraft SET clientType = ? WHERE clientType = ? COLLATE NOCASE ` +
        `AND status IN ('draft','needs_review')`,
      ).bind(replacement, oldKey).run();
      draftsRetyped = Number(r?.meta?.changes ?? r?.changes ?? 0) || 0;
    } catch { /* pre-0208 database — no drafts to move */ }
    try {
      await db.prepare(
        'UPDATE FieldReportSource SET clientType = ? WHERE clientType = ? COLLATE NOCASE',
      ).bind(replacement, oldKey).run().catch(() => null);
    } catch { /* no configured sources table — nothing to move */ }
  }

  // ── Dialer campaign type filters follow the replacement ─────────────────
  let campaignsRetyped = 0;
  if (replacement) {
    try {
      const res: any = await db.prepare('SELECT id, clientTypesJson FROM DialerCampaign').all().catch(() => null);
      const fixes: Array<{ id: string; json: string }> = [];
      for (const row of ((res?.results ?? []) as any[])) {
        let list: string[] = [];
        try { list = JSON.parse(String(row?.clientTypesJson ?? '[]')); } catch { continue; }
        if (!Array.isArray(list) || !list.some((t) => String(t ?? '').toLowerCase() === oldLower)) continue;
        const seen = new Set<string>();
        const next: string[] = [];
        for (const t of list) {
          const swapped = String(t ?? '').toLowerCase() === oldLower ? replacement : String(t ?? '');
          if (!swapped || seen.has(swapped.toLowerCase())) continue;
          seen.add(swapped.toLowerCase());
          next.push(swapped);
        }
        fixes.push({ id: String(row?.id ?? ''), json: JSON.stringify(next) });
      }
      for (let i = 0; i < fixes.length; i += 50) {
        const chunk = fixes.slice(i, i + 50);
        await db.batch(chunk.map((f) =>
          db.prepare('UPDATE DialerCampaign SET clientTypesJson = ? WHERE id = ?').bind(f.json, f.id),
        ));
      }
      campaignsRetyped = fixes.length;
    } catch { /* no campaigns table — nothing to move */ }
  }

  // ── The type itself goes with the audit row in ONE batch ────────────────
  const stmts = [
    db.prepare('DELETE FROM MasterCustomerTypeSchema WHERE typeKey = ? COLLATE NOCASE').bind(oldKey),
    db.prepare('DELETE FROM ClientTypeRule WHERE typeBase = ? COLLATE NOCASE').bind(oldKey),
    db.prepare('DELETE FROM MasterCustomerType WHERE typeKey = ?').bind(oldKey),
  ];
  const entry: LogEntry = {
    domain: 'master-data',
    entityType: 'customer-type',
    entityId: oldKey,
    refLabel: oldKey,
    action: 'client-type-changed',
    eventType: 'customer.client_type_changed',
    actorId: actor.id,
    actorName: actor.name,
    source: 'UI',
    note: replacement ? `deleted, carriers moved to ${replacement}` : 'deleted',
    changes: {
      deleted: true,
      replacement: replacement || null,
      clientsRetyped,
      draftsRetyped,
      campaignsRetyped,
    },
  };
  await commit({ env: { DB: db } }, [entry], stmts);
  await invalidateMasterDataCache();
  try { await cacheDelPrefix('telecalling:dashboard:'); } catch { /* non-fatal */ }
  try { await cacheDelPrefix('zoho:segments'); } catch { /* non-fatal */ }
  return {
    typeKey: oldKey,
    replacement: replacement || null,
    clientsRetyped,
    draftsRetyped,
    campaignsRetyped,
  };
}
