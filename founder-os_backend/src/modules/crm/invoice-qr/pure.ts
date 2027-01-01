// invoice-qr/pure.ts — GST e-invoice QR decode/validation (sync, no I/O).
import type { GSTInvoice } from './types';

const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]Z[0-9A-Z]$/;
const IRN_RE = /^[0-9a-f]{64}$/;
const HSN_RE = /^[0-9]{4,8}$/;
const DOC_DT_RE = /^\d{2}\/\d{2}\/\d{4}$/;
const IRN_DT_RE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;

export class InvoiceQrError extends Error {
  status: number;
  code: string;
  constructor(message: string, code = 'invoice_qr_invalid', status = 422) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

function decodeBase64Url(part: string): string {
  const clean = String(part ?? '').trim();
  if (!clean || !/^[A-Za-z0-9_-]+$/.test(clean)) throw new InvoiceQrError('QR payload is not valid base64url.');
  const pad = clean.length % 4 === 0 ? '' : '='.repeat(4 - (clean.length % 4));
  const b64 = clean.replace(/-/g, '+').replace(/_/g, '/') + pad;
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

/**
 * Decode the signed QR's second segment (the IRP payload). Kept identical to
 * the supplied GST parser: split on dots, base64url-decode part 1, parse the
 * outer JSON, then parse its `data` string.
 */
export function parseGSTInvoiceQR(qr: string): GSTInvoice {
  const token = String(qr ?? '').trim();
  const parts = token.split('.');
  if (parts.length !== 3) throw new InvoiceQrError('QR is not a signed e-invoice token.');
  const payload = parts[1];
  const decoded = decodeBase64Url(payload);
  let outer: any;
  try { outer = JSON.parse(decoded); } catch { throw new InvoiceQrError('QR payload is not valid JSON.'); }
  if (!outer || typeof outer.data !== 'string') throw new InvoiceQrError('QR payload has no e-invoice data.');
  let raw: any;
  try { raw = JSON.parse(outer.data); } catch { throw new InvoiceQrError('QR invoice data is not valid JSON.'); }
  return validateGSTInvoice(raw);
}

function text(v: unknown, field: string, max = 200): string {
  if (typeof v !== 'string') throw new InvoiceQrError(`QR field ${field} is missing or not text.`);
  const out = v.trim();
  if (!out || out.length > max) throw new InvoiceQrError(`QR field ${field} is empty or too long.`);
  return out;
}

function number(v: unknown, field: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) {
    throw new InvoiceQrError(`QR field ${field} is missing or not a valid number.`);
  }
  return v;
}

/** Validate and canonicalise the ten fields carried by an IRP signed QR. */
export function validateGSTInvoice(raw: any): GSTInvoice {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new InvoiceQrError('QR invoice data is not an object.');
  const seller = text(raw.SellerGstin, 'SellerGstin', 15).toUpperCase();
  const buyer = text(raw.BuyerGstin, 'BuyerGstin', 15).toUpperCase();
  const docNo = text(raw.DocNo, 'DocNo');
  const docTyp = text(raw.DocTyp, 'DocTyp', 10).toUpperCase();
  const docDt = text(raw.DocDt, 'DocDt', 10);
  const totInvVal = number(raw.TotInvVal, 'TotInvVal');
  const itemCnt = number(raw.ItemCnt, 'ItemCnt');
  const mainHsnCode = text(raw.MainHsnCode, 'MainHsnCode', 8);
  const irn = text(raw.Irn, 'Irn', 64).toLowerCase();
  const irnDt = text(raw.IrnDt, 'IrnDt', 19);
  if (!GSTIN_RE.test(seller)) throw new InvoiceQrError('QR SellerGstin is not a valid GSTIN.');
  if (!GSTIN_RE.test(buyer)) throw new InvoiceQrError('QR BuyerGstin is not a valid GSTIN.');
  if (docTyp !== 'INV') throw new InvoiceQrError('Only a tax invoice QR (DocTyp INV) can be attached to a dispatch.');
  if (!DOC_DT_RE.test(docDt)) throw new InvoiceQrError('QR DocDt must be DD/MM/YYYY.');
  if (!Number.isInteger(itemCnt) || itemCnt < 1) throw new InvoiceQrError('QR ItemCnt must be a positive integer.');
  if (!HSN_RE.test(mainHsnCode)) throw new InvoiceQrError('QR MainHsnCode is not valid.');
  if (!IRN_RE.test(irn)) throw new InvoiceQrError('QR Irn must be 64 hex characters.');
  if (!IRN_DT_RE.test(irnDt)) throw new InvoiceQrError('QR IrnDt must be YYYY-MM-DD HH:mm:ss.');
  return { SellerGstin: seller, BuyerGstin: buyer, DocNo: docNo, DocTyp: docTyp, DocDt: docDt, TotInvVal: totInvVal, ItemCnt: itemCnt, MainHsnCode: mainHsnCode, Irn: irn, IrnDt: irnDt };
}

export function decodeJwtPart(part: string): any {
  try { return JSON.parse(decodeBase64Url(part)); }
  catch { throw new InvoiceQrError('QR token segment is not valid JSON.'); }
}

export function decodeBase64UrlBytes(part: string): Uint8Array {
  const clean = String(part ?? '').trim();
  if (!clean || !/^[A-Za-z0-9_-]+$/.test(clean)) throw new InvoiceQrError('QR signature is not valid base64url.');
  const pad = clean.length % 4 === 0 ? '' : '='.repeat(4 - (clean.length % 4));
  const bin = atob(clean.replace(/-/g, '+').replace(/_/g, '/') + pad);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}
