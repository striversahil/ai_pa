// ─────────────────────────────────────────────────────────────────────────────
// modules/core-quote/attachments.ts — quote-level file attachments (mig 0269).
// Metadata lives in core_quote_attachment (D1); bytes live in CHAT_FILES KV.
// On Accept the rows are copied onto the Sales Order (SoAttachment) so the
// dispatch floor sees the same files the quote carried.
// ─────────────────────────────────────────────────────────────────────────────
import { prisma } from '../../shared/prisma';

const s = (v: unknown) => String(v ?? '');

export interface QuoteAttachmentRow {
  id: string;
  quoteId: string;
  name: string;
  mime: string;
  size: number;
  kvKey: string;
  kind: string;
  createdAt: string;
  createdBy: string;
  url: string;
}

const json = (r: any): QuoteAttachmentRow => ({
  id: s(r?.id), quoteId: s(r?.quoteId), name: s(r?.name),
  mime: s(r?.mime) || 'application/octet-stream', size: Number(r?.size) || 0,
  kvKey: s(r?.kvKey), kind: s(r?.kind) || 'other', createdAt: s(r?.createdAt),
  createdBy: s(r?.createdBy), url: `/api/core-quotes/files/${s(r?.id)}`,
});

export async function listQuoteAttachments(quoteId: string): Promise<QuoteAttachmentRow[]> {
  const rows: any = await (prisma as any).coreQuoteAttachment
    .findMany({ where: { quoteId }, orderBy: { createdAt: 'desc' } }).catch(() => []);
  return ((rows as any[]) ?? []).map(json);
}

export async function findQuoteAttachment(id: string): Promise<QuoteAttachmentRow | null> {
  const row: any = await (prisma as any).coreQuoteAttachment
    .findUnique({ where: { id: id ?? '' } }).catch(() => null);
  return row ? json(row) : null;
}

export async function createQuoteAttachment(input: {
  quoteId: string; name: string; mime: string; size: number; kvKey: string; kind: string; createdBy: string;
}): Promise<QuoteAttachmentRow> {
  const row: any = await (prisma as any).coreQuoteAttachment.create({
    data: {
      id: crypto.randomUUID(),
      quoteId: input.quoteId,
      name: input.name.slice(0, 200),
      mime: input.mime,
      size: input.size,
      kvKey: input.kvKey,
      kind: input.kind || 'other',
      createdAt: new Date().toISOString(),
      createdBy: String(input.createdBy).slice(0, 200),
    },
  });
  return json(row);
}

export async function deleteQuoteAttachment(id: string): Promise<void> {
  await (prisma as any).coreQuoteAttachment.delete({ where: { id: String(id) } }).catch(() => {});
}
