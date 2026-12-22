// crm/details-parse.ts — HTTP body → the "Edit Details" write payload.
//
// One place that reads the client's JSON: a shape-only parse (no rules). All
// validation lives in scheduling-parts/pure.ts#validateDetailsEdit, so the
// Worker route stays a 5-line orchestrator and the rules stay mirrored with
// the frontend editor.
import type { AmendDetailsArgs } from './store-parts/details-io';

const arr = (v: unknown): any[] => (Array.isArray(v) ? v : []);
const s = (v: unknown): string => String(v ?? '');
const optNum = (v: unknown): number | null =>
  v === undefined || v === null || v === '' ? null : Number(v);
const optStr = (v: unknown): string | null =>
  v === undefined || v === null ? null : String(v);

/** Header keys are only forwarded when the client actually sent them, so an
 *  absent key keeps the stored value instead of zeroing it. */
function parseHeader(raw: any): AmendDetailsArgs['header'] {
  if (!raw || typeof raw !== 'object') return null;
  const out: Record<string, unknown> = {};
  const numKeys = ['txDiscountValue', 'shippingCharge', 'shippingGstPct', 'roundOff'] as const;
  for (const k of numKeys) if (raw[k] !== undefined) out[k] = Number(raw[k]);
  for (const k of ['txDiscountMode', 'txDiscountKind', 'notes', 'terms'] as const) {
    if (raw[k] !== undefined) out[k] = String(raw[k] ?? '');
  }
  return Object.keys(out).length ? (out as AmendDetailsArgs['header']) : null;
}

export function parseDetailsBody(body: any): Omit<AmendDetailsArgs, 'idOrSo' | 'actor'> {
  return {
    qtyChanges: arr(body?.qtyChanges).map((e) => ({ itemId: s(e?.itemId ?? e?.id), qty: Number(e?.qty) })),
    nameChanges: arr(body?.nameChanges).map((e) => ({ itemId: s(e?.itemId ?? e?.id), name: s(e?.name) })),
    descriptionChanges: arr(body?.descriptionChanges).map((e) => ({ itemId: s(e?.itemId ?? e?.id), description: s(e?.description) })),
    unitChanges: arr(body?.unitChanges).map((e) => ({ itemId: s(e?.itemId ?? e?.id), unit: s(e?.unit) })),
    rateChanges: arr(body?.rateChanges).map((e) => ({ itemId: s(e?.itemId ?? e?.id), rate: Number(e?.rate) })),
    gstChanges: arr(body?.gstChanges).map((e) => ({ itemId: s(e?.itemId ?? e?.id), gstPct: Number(e?.gstPct) })),
    removals: arr(body?.removals).map((e) => ({ itemId: s(e?.itemId ?? e?.id) })),
    additions: arr(body?.additions).map((e) => ({
      name: s(e?.name),
      qty: Number(e?.qty ?? 0),
      unit: optStr(e?.unit),
      rate: optNum(e?.rate),
      description: optStr(e?.description),
      gstPct: optNum(e?.gstPct),
      kind: s(e?.kind) === 'section' ? 'section' : 'item',
    })),
    header: parseHeader(body?.header),
    reason: body?.reason ? String(body.reason) : null,
  };
}