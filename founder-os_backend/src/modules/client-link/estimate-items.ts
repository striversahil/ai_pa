// ── Estimate line items (Zoho detail) for the Customer Master ───────────────
// Founder request 2026-12-08: the agent sees the client's CURRENT estimates
// with items + prices above Business History. The Zoho list call has no line
// items, so the 15-min runner asks `staleEstimateIds` which estimates need a
// detail fetch (open ones whose Zoho last_modified_time moved, plus ones that
// closed after HISTORY_START so the history append has their items), fetches
// them and posts `saveEstimateItems`. Rows live in EstimateDetail (mig 0219).
type Db = D1Database;

export const HISTORY_START = '2026-12-08';
export const ITEM_FETCH_CAP = 20;
const OPEN = new Set(['sent', 'draft']);
const CLOSED = new Set(['accepted', 'confirmed', 'declined']);

export interface EstimateItem {
  name: string;
  description: string;
  sku: string;
  qty: number;
  unit: string;
  rate: number;
  discount: string;
  taxPct: number;
  amount: number;
}

export interface StaleRow { id: string; modified: string; status: string }

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const txt = (v: unknown, max: number): string => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

export function normalizeItems(raw: unknown): EstimateItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 200).map((li: any) => ({
    name: txt(li?.name ?? li?.item_name, 300),
    description: txt(li?.description, 600),
    sku: txt(li?.sku, 80),
    qty: num(li?.quantity ?? li?.qty),
    unit: txt(li?.unit, 24),
    rate: num(li?.rate),
    discount: txt(li?.discount, 24),
    taxPct: num(li?.tax_percentage ?? li?.taxPct),
    amount: num(li?.item_total ?? li?.amount),
  })).filter((it) => it.name || it.description);
}

async function inChunks<T>(ids: string[], size: number, run: (slice: string[]) => Promise<T[]>): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += size) out.push(...(await run(ids.slice(i, i + size))));
  return out;
}

/** Which listed estimates need a Zoho detail fetch this tick (≤ cap). */
export async function staleEstimateIds(db: Db, rows: StaleRow[], cap = ITEM_FETCH_CAP): Promise<string[]> {
  const wanted = rows.filter((r) => r?.id && (OPEN.has(String(r.status).toLowerCase()) || CLOSED.has(String(r.status).toLowerCase())));
  if (!wanted.length) return [];
  const ids = wanted.map((r) => String(r.id));
  const known = await inChunks(ids, 80, async (slice) => {
    const res: any = await db.prepare(
      `SELECT e.estimateId, e.status, e.acceptedAt, e.declinedAt, d.modifiedAt, d.historyAppendedAt,
              CASE WHEN d.estimateId IS NULL THEN 0 ELSE 1 END AS hasDetail
         FROM Estimate e LEFT JOIN EstimateDetail d ON d.estimateId = e.estimateId
        WHERE e.estimateId IN (${slice.map(() => '?').join(',')})`,
    ).bind(...slice).all();
    return (res?.results ?? []) as any[];
  });
  const byId = new Map(known.map((k) => [String(k.estimateId), k]));
  const out: string[] = [];
  for (const r of wanted) {
    const k = byId.get(String(r.id));
    if (!k) continue; // a brand-new row: the bulk-upsert lands it first, next tick fetches
    const status = String(r.status).toLowerCase();
    const changed = !Number(k.hasDetail) || String(k.modifiedAt ?? '') !== String(r.modified ?? '');
    if (OPEN.has(status)) {
      if (changed) out.push(String(r.id));
      continue;
    }
    if (k.historyAppendedAt) continue;
    const dbOpen = OPEN.has(String(k.status ?? '').toLowerCase());
    const closedOn = String(k.acceptedAt || k.declinedAt || '');
    if ((dbOpen || closedOn >= HISTORY_START) && changed) out.push(String(r.id));
  }
  return out.slice(0, cap);
}

export interface ItemPost {
  id: string;
  modified?: string;
  status?: string;
  customerId?: string;
  currency?: string;
  subTotal?: number;
  total?: number;
  items?: unknown;
}

/** Upsert detail rows from the runner; never touches the history markers. */
export async function saveEstimateItems(db: Db, rows: ItemPost[]): Promise<number> {
  const at = new Date().toISOString();
  const stmts = (rows || []).filter((r) => r?.id).slice(0, 200).map((r) =>
    db.prepare(
      `INSERT INTO EstimateDetail (estimateId, zohoCustomerId, status, modifiedAt, currency, subTotal, total, itemsJson, fetchedAt)
       VALUES (?,?,?,?,?,?,?,?,?)
       ON CONFLICT(estimateId) DO UPDATE SET zohoCustomerId = excluded.zohoCustomerId, status = excluded.status,
         modifiedAt = excluded.modifiedAt, currency = excluded.currency, subTotal = excluded.subTotal,
         total = excluded.total, itemsJson = excluded.itemsJson, fetchedAt = excluded.fetchedAt`,
    ).bind(
      String(r.id), txt(r.customerId, 40), txt(r.status, 20).toLowerCase(), txt(r.modified, 40),
      txt(r.currency || 'INR', 8), num(r.subTotal), num(r.total), JSON.stringify(normalizeItems(r.items)), at,
    ),
  );
  for (let i = 0; i < stmts.length; i += 50) await db.batch(stmts.slice(i, i + 50));
  return stmts.length;
}

export interface CustomerEstimate {
  estimateId: string;
  estimateNumber: string;
  status: string;
  date: string;
  total: number;
  subTotal: number;
  region: string;
  agent: string;
  contactName: string;
  nextStep: string;
  nextStepDate: string;
  enquiryNumber: string;
  lastNote: string;
  lastNoteAt: string;
  items: EstimateItem[];
  itemsFetchedAt: string;
}

/** Open (sent/draft) estimates of one Customer Master account, newest first.
 *  An estimate belongs to the account by its ClientLink OR by the estimate's
 *  own Zoho customer id equal to the account's `zohoCustomerId`. */
export async function customerEstimates(db: Db, customerId: string): Promise<CustomerEstimate[]> {
  const res: any = await db.prepare(
    `SELECT e.estimateId, e.estimateNumber, e.status, e.date, e.total, e.region, e.contactName,
            e.nextStep, e.nextStepDate, d.itemsJson, d.subTotal, d.fetchedAt,
            COALESCE(m.name, '') AS agent,
            (SELECT q.enquiryNumber FROM Enquiry q WHERE q.estNumber = e.estimateNumber LIMIT 1) AS enquiryNumber,
            (SELECT c.description FROM Comment c WHERE c.estimateId = e.estimateId ORDER BY c.commentId DESC LIMIT 1) AS lastNote,
            (SELECT c.dateFormatted FROM Comment c WHERE c.estimateId = e.estimateId ORDER BY c.commentId DESC LIMIT 1) AS lastNoteAt
       FROM Estimate e
       LEFT JOIN EstimateDetail d ON d.estimateId = e.estimateId
       LEFT JOIN HumanResourcesMember m ON m.id = COALESCE(e.createdBy, e.assignedTelecallerId)
      WHERE e.status IN ('sent','draft') AND (
            e.estimateId IN (SELECT refId FROM ClientLink WHERE kind = 'estimate' AND customerId = ?)
         OR (d.zohoCustomerId <> '' AND d.zohoCustomerId = (SELECT zohoCustomerId FROM core_customer WHERE id = ?)))
      ORDER BY e.date DESC LIMIT 20`,
  ).bind(customerId, customerId).all();
  return ((res?.results ?? []) as any[]).map((r) => {
    let items: EstimateItem[] = [];
    try { items = normalizeItems(JSON.parse(String(r.itemsJson ?? '[]'))); } catch { items = []; }
    return {
      estimateId: String(r.estimateId), estimateNumber: String(r.estimateNumber ?? ''), status: String(r.status ?? ''),
      date: String(r.date ?? ''), total: num(r.total), subTotal: num(r.subTotal), region: String(r.region ?? ''),
      agent: String(r.agent ?? ''), contactName: String(r.contactName ?? ''), nextStep: String(r.nextStep ?? ''),
      nextStepDate: String(r.nextStepDate ?? ''), enquiryNumber: String(r.enquiryNumber ?? ''),
      lastNote: String(r.lastNote ?? ''), lastNoteAt: String(r.lastNoteAt ?? ''),
      items, itemsFetchedAt: String(r.fetchedAt ?? ''),
    };
  });
}

/** One Zoho estimate's own lines + totals (Sales → Quotation renders a
 *  Zoho-sent quotation read-only from these). null = not fetched yet. */
export async function estimateItems(db: Db, estimateId: string): Promise<{ items: EstimateItem[]; subTotal: number; total: number; currency: string; fetchedAt: string } | null> {
  const r: any = await db.prepare(`SELECT itemsJson, subTotal, total, currency, fetchedAt FROM EstimateDetail WHERE estimateId = ?`).bind(estimateId).first();
  if (!r) return null;
  let items: EstimateItem[] = [];
  try { items = normalizeItems(JSON.parse(String(r.itemsJson ?? '[]'))); } catch { items = []; }
  return { items, subTotal: num(r.subTotal), total: num(r.total), currency: String(r.currency || 'INR'), fetchedAt: String(r.fetchedAt ?? '') };
}
