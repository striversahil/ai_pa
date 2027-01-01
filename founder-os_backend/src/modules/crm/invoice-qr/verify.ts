// invoice-qr/verify.ts — verify the IRP RS256 signature before decoding data.
import type { GSTInvoice } from './types';
import { OFFICIAL_IRP_KEYS, type OfficialIrpKey } from './keys';
import {
  InvoiceQrError,
  decodeBase64UrlBytes,
  decodeJwtPart,
  parseGSTInvoiceQR,
} from './pure';

const enc = new TextEncoder();

function ab(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

function pemBytes(pem: string): Uint8Array {
  const body = pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const bin = atob(body);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function verifyRs256(signingInput: string, signature: Uint8Array, pem: string): Promise<boolean> {
  const key = await crypto.subtle.importKey(
    'spki', ab(pemBytes(pem)),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false, ['verify'],
  );
  return crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, ab(signature), enc.encode(signingInput));
}

function keyAllowed(key: OfficialIrpKey, irnDt: string): boolean {
  const day = String(irnDt || '').slice(0, 10);
  if (!day) return true;
  return (!key.validFrom || day >= key.validFrom) && (!key.validTo || day <= key.validTo);
}

/**
 * Verify a signed e-invoice QR against the official key registry, then decode
 * and validate its invoice data. The unverified payload is used only after the
 * signature matches.
 */
export async function verifyInvoiceQr(
  qr: string,
  keys: OfficialIrpKey[] = OFFICIAL_IRP_KEYS,
): Promise<{ invoice: GSTInvoice; keyId: string; qrToken: string }> {
  const token = String(qr ?? '').trim();
  const parts = token.split('.');
  if (parts.length !== 3) throw new InvoiceQrError('QR is not a signed e-invoice token.');
  const [headerPart, payloadPart, sigPart] = parts;
  let header: any;
  let payload: any;
  try {
    header = decodeJwtPart(headerPart);
    payload = decodeJwtPart(payloadPart);
  } catch {
    throw new InvoiceQrError('QR token header or payload is malformed.');
  }
  if (!header || header.alg !== 'RS256') throw new InvoiceQrError('QR signature algorithm must be RS256.');
  if (header.typ && header.typ !== 'JWT') throw new InvoiceQrError('QR token type is not JWT.');
  const kid = String(header.kid ?? '').trim();
  if (!kid) throw new InvoiceQrError('QR token has no signing key id.');
  const key = keys.find((k) => k.kid === kid);
  if (!key) throw new InvoiceQrError('QR was signed by an unknown e-invoice key.');
  const ok = await verifyRs256(`${headerPart}.${payloadPart}`, decodeBase64UrlBytes(sigPart), key.pem);
  if (!ok) throw new InvoiceQrError('QR signature verification failed — the invoice QR was tampered with or is not genuine.');
  // Signature is valid; only now trust and decode the invoice data.
  const invoice = parseGSTInvoiceQR(token);
  if (!keyAllowed(key, invoice.IrnDt)) {
    throw new InvoiceQrError('QR signing key is not valid for this invoice date.');
  }
  if (payload?.iss !== undefined && typeof payload.iss !== 'string') {
    throw new InvoiceQrError('QR issuer is malformed.');
  }
  return { invoice, keyId: kid, qrToken: token };
}
