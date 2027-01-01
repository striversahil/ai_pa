// invoice-qr/service.ts — orchestration for PDF QR extraction + verification.
import type { InvoiceQrRecord } from './types';
import type { OfficialIrpKey } from './keys';
import { extractQrTexts } from './extract';
import { verifyInvoiceQr } from './verify';
import { InvoiceQrError } from './pure';
import { invoiceByIrn } from './store';

export function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  return crypto.subtle.digest('SHA-256', bytes).then((buf) => {
    const arr = new Uint8Array(buf);
    let out = '';
    for (let i = 0; i < arr.length; i++) out += arr[i].toString(16).padStart(2, '0');
    return out;
  });
}

/**
 * Render the PDF, find all QR codes, verify the signed e-invoice JWT and
 * decode its fields. Non-invoice QR codes (e.g. payment QRs) are ignored;
 * exactly one valid GST invoice QR is required.
 */
export async function extractVerifiedInvoice(
  pdf: ArrayBuffer,
  keys?: OfficialIrpKey[],
): Promise<InvoiceQrRecord> {
  const texts = await extractQrTexts(pdf);
  if (!texts.length) {
    throw new InvoiceQrError('No QR code was found in the invoice PDF. Upload a clear GST e-invoice PDF.', 'invoice_qr_missing');
  }
  const valid: Array<{ invoice: any; keyId: string; qrToken: string }> = [];
  let firstError: InvoiceQrError | null = null;
  for (const text of texts) {
    if (!text.includes('.')) continue;
    try {
      valid.push(await verifyInvoiceQr(text, keys));
    } catch (e) {
      if (e instanceof InvoiceQrError && !firstError) firstError = e;
    }
  }
  if (!valid.length) {
    if (firstError) throw firstError;
    throw new InvoiceQrError('No GST e-invoice QR code was found in the PDF.', 'invoice_qr_missing');
  }
  const unique = new Map(valid.map((v) => [v.invoice.Irn, v]));
  if (unique.size > 1) {
    throw new InvoiceQrError('The PDF contains more than one different GST invoice QR. Upload an invoice with one QR.', 'invoice_qr_ambiguous');
  }
  const hit = Array.from(unique.values())[0];
  return {
    invoice: hit.invoice,
    keyId: hit.keyId,
    qrToken: hit.qrToken,
    pdfSha256: await sha256Hex(pdf),
  };
}

export async function assertIrnUnused(prisma: any, irn: string): Promise<void> {
  const existing = await invoiceByIrn(prisma, irn);
  if (existing) {
    throw new InvoiceQrError('This e-invoice IRN is already attached to another invoice.', 'invoice_irn_duplicate', 409);
  }
}
