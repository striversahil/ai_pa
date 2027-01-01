// invoice-qr/keys-store.ts — owner-managed official IRP public keys.
import { OFFICIAL_IRP_KEYS, type OfficialIrpKey } from './keys';

export interface ManagedIrpKeyRow extends OfficialIrpKey {
  id: string;
  enabled: boolean;
  source: string;
  addedBy: string;
  createdAt: string | null;
  updatedAt: string | null;
}

function rowToKey(row: any): ManagedIrpKeyRow {
  return {
    id: String(row.id ?? ''),
    kid: String(row.kid ?? ''),
    irp: String(row.irp ?? ''),
    validFrom: String(row.validFrom ?? ''),
    validTo: String(row.validTo ?? ''),
    pem: String(row.pem ?? ''),
    enabled: row.enabled === true || Number(row.enabled) === 1,
    source: String(row.source ?? 'owner'),
    addedBy: String(row.addedBy ?? ''),
    createdAt: row.createdAt ? String(row.createdAt) : null,
    updatedAt: row.updatedAt ? String(row.updatedAt) : null,
  };
}

export async function listManagedIrpKeys(prisma: any): Promise<ManagedIrpKeyRow[]> {
  try {
    const rows = await prisma.crmIrpSigningKey.findMany({ orderBy: { createdAt: 'desc' } });
    return ((rows as any[]) ?? []).map(rowToKey);
  } catch {
    return [];
  }
}

/** Enabled database keys merged over the bundled defaults (same kid = DB wins). */
export async function allIrpKeys(prisma: any): Promise<OfficialIrpKey[]> {
  const managed = (await listManagedIrpKeys(prisma)).filter((k) => k.enabled);
  const byKid = new Map<string, OfficialIrpKey>();
  for (const k of OFFICIAL_IRP_KEYS) byKid.set(k.kid, k);
  for (const k of managed) {
    byKid.set(k.kid, { kid: k.kid, irp: k.irp, validFrom: k.validFrom, validTo: k.validTo, pem: k.pem });
  }
  return Array.from(byKid.values());
}

/** Validate that a PEM contains an RSA SPKI public key usable for RS256. */
export async function validatePublicKeyPem(pem: string): Promise<void> {
  const clean = String(pem ?? '').trim();
  if (!/^-----BEGIN PUBLIC KEY-----/.test(clean) || !/-----END PUBLIC KEY-----$/.test(clean)) {
    throw new Error('PEM must be a public key (BEGIN PUBLIC KEY / END PUBLIC KEY).');
  }
  const body = clean.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const bin = atob(body);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  try {
    await crypto.subtle.importKey(
      'spki',
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify'],
    );
  } catch {
    throw new Error('The PEM is not a valid RSA public key.');
  }
}
