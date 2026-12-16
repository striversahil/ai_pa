// requests.ts — the change-request queue between procurement and management.
//
// Procurement runs the Product Line day-to-day but cannot change a CONCLUDED
// product's definition (or add a product), so it raises a PriceRequest; the
// Management Panel's Product Line › Requests tab approves or rejects it.
import { prisma } from '../../shared/prisma';
import { str } from './write-common';

const s = (v: unknown, max = 2000) => str(v, max);

export type PriceRequestKind = 'modify_spec' | 'new_product';
export type PriceRequestStatus = 'open' | 'approved' | 'rejected';

export interface PriceRequestRow {
  id: string;
  kind: PriceRequestKind;
  productId: string | null;
  productName: string;
  requestedBy: string;
  note: string;
  payload: Record<string, unknown>;
  status: PriceRequestStatus;
  decidedBy: string;
  decidedAt: string | null;
  decisionNote: string;
  createdAt: string;
  updatedAt: string;
}

const parsePayload = (raw: unknown): Record<string, unknown> => {
  try {
    const v = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};

export function toRequestRow(r: any): PriceRequestRow {
  const kind = String(r?.kind ?? 'modify_spec');
  const status = String(r?.status ?? 'open');
  return {
    id: s(r?.id, 200),
    kind: (kind === 'new_product' ? 'new_product' : 'modify_spec'),
    productId: r?.productId ? s(r.productId) : null,
    productName: s(r?.productName, 300),
    requestedBy: s(r?.requestedBy, 200),
    note: s(r?.note, 4000),
    payload: parsePayload(r?.payload),
    status: (['open', 'approved', 'rejected'].includes(status) ? status : 'open') as PriceRequestStatus,
    decidedBy: s(r?.decidedBy, 200),
    decidedAt: r?.decidedAt ? (r.decidedAt instanceof Date ? r.decidedAt.toISOString() : s(r.decidedAt)) : null,
    decisionNote: s(r?.decisionNote, 4000),
    createdAt: r?.createdAt instanceof Date ? r.createdAt.toISOString() : s(r?.createdAt),
    updatedAt: r?.updatedAt instanceof Date ? r.updatedAt.toISOString() : s(r?.updatedAt),
  };
}

export async function listPriceRequests(status = ''): Promise<PriceRequestRow[]> {
  const where: any = {};
  const st = String(status ?? '').trim();
  if (st && st !== 'all') where.status = st;
  const rows = await (prisma as any).priceRequest
    .findMany({ where, orderBy: { createdAt: 'desc' }, take: 500 })
    .catch(() => []);
  return (rows as any[]).map(toRequestRow);
}

export async function createPriceRequest(body: any, actor: string): Promise<PriceRequestRow> {
  const kind: PriceRequestKind = body?.kind === 'new_product' ? 'new_product' : 'modify_spec';
  const note = s(body?.note, 4000);
  if (!note) throw Object.assign(new Error('Describe the change you need'), { status: 400 });
  const row = await (prisma as any).priceRequest.create({
    data: {
      kind,
      productId: body?.productId ? s(body.productId) : null,
      productName: s(body?.productName, 300),
      requestedBy: s(actor, 200),
      note,
      payload: JSON.stringify(body?.payload && typeof body.payload === 'object' ? body.payload : {}),
      status: 'open',
    },
  });
  return toRequestRow(row);
}

export async function decidePriceRequest(id: string, status: string, note: string, actor: string): Promise<PriceRequestRow> {
  const st: PriceRequestStatus = status === 'approved' ? 'approved' : status === 'rejected' ? 'rejected' : 'open';
  const row = await (prisma as any).priceRequest.update({
    where: { id: s(id, 200) },
    data: { status: st, decidedBy: s(actor, 200), decidedAt: new Date(), decisionNote: s(note, 4000) },
  });
  return toRequestRow(row);
}