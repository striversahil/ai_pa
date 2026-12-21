// selling-rates.ts — the management-authored SELLING price per product spec
// ("Sales Rate"), the final price shown to the sales team and used as the
// default quote line rate. Distinct from VendorRate (a vendor quote).
//
// Management-only writes (route-gated to `full` capability); reads are open to
// the panels. The paste importer reuses the same canonical spec key as vendor
// rates (rate-row.ts#specAttrKeyFromValues) so a selling price maps to the
// exact spec an AI agent typed.
import { prisma } from '../../shared/prisma';
import { str } from './write-common';
import { numOrNull, specAttrKeyFromValues } from './rate-row';
import { getLiveCatalog, type LiveCatalog } from './catalog-live';

const s = (v: unknown, max = 300) => str(v, max);

export interface SellingRateRow {
  id: string;
  productId: string | null;
  attrKey: string;
  attrValues: Record<string, string>;
  pricePerUnit: number | null;
  unit: string;
  notes: string | null;
  batchId: string | null;
  active: boolean;
  updatedAt: string;
}

const parseValues = (raw: unknown): Record<string, string> => {
  try {
    const v = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, string>) : {};
  } catch {
    return {};
  }
};

export function toSellingRow(r: any): SellingRateRow {
  return {
    id: s(r?.id), productId: r?.productId ? s(r.productId) : null,
    attrKey: s(r?.attrKey, 2000), attrValues: parseValues(r?.attrValues),
    pricePerUnit: r?.pricePerUnit == null ? null : Number(r.pricePerUnit),
    unit: s(r?.unit, 120), notes: r?.notes ? s(r.notes, 2000) : null,
    batchId: r?.batchId ? s(r.batchId) : null,
    active: r?.active !== false && r?.active !== 0,
    updatedAt: r?.updatedAt instanceof Date ? r.updatedAt.toISOString() : s(r?.updatedAt),
  };
}

export async function listSellingRates(opts: { productId?: string; limit?: number } = {}): Promise<SellingRateRow[]> {
  const where: any = {};
  if (opts.productId) where.productId = String(opts.productId);
  const rows = await (prisma as any).sellingRate
    .findMany({ where, orderBy: { updatedAt: 'desc' }, take: Math.min(1000, Math.max(1, Number(opts.limit) || 500) ) })
    .catch(() => []);
  return (rows as any[]).map(toSellingRow);
}

export async function createSellingRate(body: any, actor: string): Promise<SellingRateRow> {
  const { attrValues, attrKey } = specAttrKeyFromValues(body?.attrValues);
  const price = numOrNull(body?.pricePerUnit);
  if (price === null) throw Object.assign(new Error('pricePerUnit required'), { status: 400 });
  const row = await (prisma as any).sellingRate.create({
    data: {
      productId: body?.productId ? s(body.productId) : null,
      attrValues, attrKey, pricePerUnit: price,
      unit: s(body?.unit, 120), notes: body?.notes ? s(body.notes, 2000) : null,
      batchId: body?.batchId ? s(body.batchId) : null,
      source: s(body?.source, 40) || 'manual',
      active: body?.active === false ? false : true,
      createdBy: s(actor, 200), updatedBy: s(actor, 200),
    },
  });
  return toSellingRow(row);
}

export async function updateSellingRate(id: string, body: any, actor: string): Promise<SellingRateRow> {
  const data: Record<string, unknown> = { updatedBy: s(actor, 200) };
  if (body?.attrValues !== undefined) {
    const { attrValues, attrKey } = specAttrKeyFromValues(body.attrValues);
    data.attrValues = attrValues;
    data.attrKey = attrKey;
  }
  if (body?.productId !== undefined) data.productId = body.productId ? s(body.productId) : null;
  if (body?.pricePerUnit !== undefined) data.pricePerUnit = numOrNull(body.pricePerUnit);
  if (body?.unit !== undefined) data.unit = s(body.unit, 120);
  if (body?.notes !== undefined) data.notes = body.notes ? s(body.notes, 2000) : null;
  if (body?.active !== undefined) data.active = body.active !== false;
  const row = await (prisma as any).sellingRate.update({ where: { id: s(id) }, data });
  return toSellingRow(row);
}

export async function deleteSellingRate(id: string): Promise<{ ok: true }> {
  await (prisma as any).sellingRate.delete({ where: { id: s(id) } });
  return { ok: true };
}

/** Exact spec match first, then the product-level row (attrKey ''). */
export async function resolveSellingPrice(productId: string | null | undefined, attrValues: Record<string, unknown> | null | undefined): Promise<number | null> {
  const pid = String(productId ?? '');
  if (!pid) return null;
  const { attrKey } = specAttrKeyFromValues(attrValues ?? {});
  const rows = await (prisma as any).sellingRate
    .findMany({ where: { productId: pid, active: true } })
    .catch(() => []);
  const list = (rows as any[]) ?? [];
  const exact = attrKey ? list.find((r) => String(r.attrKey) === attrKey && r.pricePerUnit != null) : null;
  const base = list.find((r) => String(r.attrKey) === '' && r.pricePerUnit != null);
  const hit = exact ?? base;
  return hit ? Number(hit.pricePerUnit) : null;
}

// ── Paste import ────────────────────────────────────────────────────────────
interface ImportRow { product?: string; productId?: string; attrs?: Record<string, unknown>; spec?: Record<string, unknown>; price?: unknown; unit?: unknown; notes?: unknown }

/** Exact canonical product id/key/name only — no alias or loose contains. */
function resolveProductRef(catalog: LiveCatalog, ref: string): { id: string; label: string } | null {
  const q = String(ref ?? '').trim().toLowerCase();
  if (!q) return null;
  const hit = catalog.products.find(
    (p) => p.id.toLowerCase() === q || p.key.toLowerCase() === q || p.label.toLowerCase() === q,
  );
  return hit ? { id: hit.id, label: hit.label } : null;
}

/** One paste of AI-corrected selling prices → SellingRate rows under one batch.
 *  Rows are `{ product, attrs, price, unit?, notes? }`; bad rows are reported,
 *  never silently dropped. */
export async function importSellingRates(json: string, label: string, actor: string): Promise<{ batchId: string; created: number; failed: { row: number; error: string }[]; total: number }> {
  let rows: ImportRow[];
  try {
    const parsed = JSON.parse(String(json ?? ''));
    rows = Array.isArray(parsed) ? parsed : Array.isArray((parsed as any)?.rows) ? (parsed as any).rows : [];
  } catch {
    throw Object.assign(new Error('Paste is not valid JSON'), { status: 400 });
  }
  if (!rows.length) throw Object.assign(new Error('No rows in the paste'), { status: 400 });
  const catalog = await getLiveCatalog();
  const batchId = `sb_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const failed: { row: number; error: string }[] = [];
  let created = 0;
  for (let i = 0; i < rows.length; i += 1) {
    const r = rows[i] ?? {};
    const product = r.productId
      ? (() => {
          const q = String(r.productId).trim().toLowerCase();
          const hit = catalog.products.find((p) => p.id.toLowerCase() === q);
          return hit ? { id: hit.id, label: hit.label } : null;
        })()
      : resolveProductRef(catalog, String(r.product ?? ''));
    if (!product) {
      failed.push({ row: i + 1, error: `unknown product "${String(r.productId ?? r.product ?? '')}" — use exact product id, key or canonical name` });
      continue;
    }
    const price = numOrNull(r.price);
    if (price === null) { failed.push({ row: i + 1, error: 'missing price' }); continue; }
    const values = (r.attrs ?? r.spec ?? {}) as Record<string, unknown>;
    const { attrValues, attrKey } = specAttrKeyFromValues(values);
    try {
      await (prisma as any).sellingRate.create({
        data: {
          productId: product.id, attrValues, attrKey, pricePerUnit: price,
          unit: s(r.unit, 120), notes: r.notes ? s(r.notes, 2000) : null,
          batchId, source: 'ai_paste', active: true, createdBy: s(actor, 200), updatedBy: s(actor, 200),
        },
      });
      created += 1;
    } catch (e: any) {
      failed.push({ row: i + 1, error: String(e?.message ?? 'write failed').slice(0, 200) });
    }
  }
  await (prisma as any).rateBatch.create({
    data: {
      id: batchId, kind: 'selling', source: 'ai_paste', actorName: s(actor, 200),
      label: s(label, 200), rowCount: rows.length, createdCount: created, failedCount: failed.length,
      vendorNames: '[]', failures: JSON.stringify(failed), status: 'done',
      createdAt: new Date(), updatedAt: new Date(),
    },
  }).catch(() => null);
  return { batchId, created, failed, total: rows.length };
}