// invoice-qr/types.ts — GST e-invoice QR shape and verification result.

/** Exact fields printed in the IRP signed QR payload. */
export interface GSTInvoice {
  SellerGstin: string;
  BuyerGstin: string;
  DocNo: string;
  DocTyp: string;
  DocDt: string;
  TotInvVal: number;
  ItemCnt: number;
  MainHsnCode: string;
  Irn: string;
  IrnDt: string;
}

export interface InvoiceQrRecord {
  invoice: GSTInvoice;
  qrToken: string;
  keyId: string;
  pdfSha256: string;
}

export interface InvoiceQrRow {
  sellerGstin: string;
  buyerGstin: string;
  docNo: string;
  docTyp: string;
  docDt: string;
  totInvVal: number;
  itemCnt: number;
  mainHsnCode: string;
  irn: string;
  irnDt: string;
  id: string;
  invoiceId: string;
  soId: string;
  soNumber: string;
  qrToken: string;
  keyId: string;
  pdfSha256: string;
  proofId: string | null;
  uploadedBy: string;
  createdAt: string | null;
  usedAt: string | null;
}

export function invoiceJson(row: Partial<InvoiceQrRow> | null | undefined): GSTInvoice | null {
  if (!row) return null;
  return {
    SellerGstin: String(row.sellerGstin ?? ''),
    BuyerGstin: String(row.buyerGstin ?? ''),
    DocNo: String(row.docNo ?? ''),
    DocTyp: String(row.docTyp ?? ''),
    DocDt: String(row.docDt ?? ''),
    TotInvVal: Number(row.totInvVal ?? 0),
    ItemCnt: Number(row.itemCnt ?? 0),
    MainHsnCode: String(row.mainHsnCode ?? ''),
    Irn: String(row.irn ?? ''),
    IrnDt: String(row.irnDt ?? ''),
  };
}
