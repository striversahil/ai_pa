// invoice-qr/store.ts — persistence helpers for verified dispatch invoices.
import { InvoiceQrError } from './pure';
import type { InvoiceQrRecord, InvoiceQrRow } from './types';

export function toInvoiceRow(row: any): InvoiceQrRow | null {
  if (!row) return null;
  return {
    id: String(row.id ?? ''),
    invoiceId: String(row.invoiceId ?? ''),
    soId: String(row.soId ?? ''),
    soNumber: String(row.soNumber ?? ''),
    sellerGstin: String(row.sellerGstin ?? ''),
    buyerGstin: String(row.buyerGstin ?? ''),
    docNo: String(row.docNo ?? ''),
    docTyp: String(row.docTyp ?? ''),
    docDt: String(row.docDt ?? ''),
    totInvVal: Number(row.totInvVal ?? 0),
    itemCnt: Number(row.itemCnt ?? 0),
    mainHsnCode: String(row.mainHsnCode ?? ''),
    irn: String(row.irn ?? ''),
    irnDt: String(row.irnDt ?? ''),
    qrToken: String(row.qrToken ?? ''),
    keyId: String(row.keyId ?? ''),
    pdfSha256: String(row.pdfSha256 ?? ''),
    proofId: row.proofId ? String(row.proofId) : null,
    uploadedBy: String(row.uploadedBy ?? ''),
    createdAt: row.createdAt ? String(row.createdAt) : null,
    usedAt: row.usedAt ? String(row.usedAt) : null,
  };
}

export async function invoiceByInvoiceId(prisma: any, invoiceId: string): Promise<InvoiceQrRow | null> {
  return toInvoiceRow(await prisma.crmDispatchInvoice.findUnique({ where: { invoiceId: String(invoiceId) } }).catch(() => null));
}

export async function invoiceByIrn(prisma: any, irn: string): Promise<InvoiceQrRow | null> {
  return toInvoiceRow(await prisma.crmDispatchInvoice.findFirst({ where: { irn: String(irn).toLowerCase() } }).catch(() => null));
}

export async function invoiceByProofId(prisma: any, proofId: string): Promise<InvoiceQrRow | null> {
  return toInvoiceRow(await prisma.crmDispatchInvoice.findUnique({ where: { proofId: String(proofId) } }).catch(() => null));
}

export async function createInvoiceRecord(prisma: any, input: {
  invoiceId: string; soId: string; soNumber: string; uploadedBy: string;
  record: InvoiceQrRecord;
}): Promise<InvoiceQrRow> {
  const inv = input.record.invoice;
  const row = await prisma.crmDispatchInvoice.create({
    data: {
      id: crypto.randomUUID(),
      invoiceId: input.invoiceId,
      soId: input.soId,
      soNumber: input.soNumber,
      sellerGstin: inv.SellerGstin,
      buyerGstin: inv.BuyerGstin,
      docNo: inv.DocNo,
      docTyp: inv.DocTyp,
      docDt: inv.DocDt,
      totInvVal: inv.TotInvVal,
      itemCnt: inv.ItemCnt,
      mainHsnCode: inv.MainHsnCode,
      irn: inv.Irn,
      irnDt: inv.IrnDt,
      qrToken: input.record.qrToken,
      keyId: input.record.keyId,
      pdfSha256: input.record.pdfSha256,
      proofId: null,
      uploadedBy: input.uploadedBy,
      createdAt: new Date(),
      usedAt: null,
    },
  });
  return toInvoiceRow(row)!;
}

/** Guard a dispatch: the invoice must exist, belong to this SO and be unused. */
export async function requireUsableInvoice(prisma: any, invoiceId: string, soId: string, soNumber: string): Promise<InvoiceQrRow> {
  if (!invoiceId || invoiceId.startsWith('no-invoice:')) {
    throw new InvoiceQrError('Attach a valid GST invoice PDF before dispatching.', 'invoice_required', 400);
  }
  const row = await invoiceByInvoiceId(prisma, invoiceId);
  if (!row) {
    throw new InvoiceQrError('This invoice PDF has no verified GST QR data. Upload the invoice again.', 'invoice_qr_missing', 400);
  }
  if (row.soId !== soId || row.soNumber !== soNumber) {
    throw new InvoiceQrError('This invoice belongs to a different sales order.', 'invoice_wrong_order', 400);
  }
  if (row.proofId) {
    throw new InvoiceQrError('This invoice was already used for a dispatch — upload a fresh invoice.', 'invoice_reused', 409);
  }
  return row;
}
