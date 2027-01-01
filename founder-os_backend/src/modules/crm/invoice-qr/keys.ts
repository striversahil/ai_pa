// invoice-qr/keys.ts — official IRP public keys for signed QR verification.
//
// Each IRP signs with one RSA key per validity period. Selection is by the
// JWT header `kid`; the key itself is never read from the QR. Add a new key
// only from an official IRP public-keys page, with its kid and validity period.

export interface OfficialIrpKey {
  kid: string;
  irp: string;
  validFrom: string;
  validTo: string;
  /** SPKI PEM, official production key. */
  pem: string;
}

export const OFFICIAL_IRP_KEYS: OfficialIrpKey[] = [
  {
    kid: '4DE1544AE695BDC84EC7BC12F2F57F813F44E301',
    irp: 'NIC IRP-1',
    validFrom: '2024-06-03',
    validTo: '2026-06-03',
    pem: `-----BEGIN PUBLIC KEY-----
MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA6SyVxBs9q+Ikl+ecYgi7
pLmqDtdG/o70eYC/yEIuHUnqipNabilOGpDVmd2vfpAYq+fQp1EK3MEFp43uv/nz
zQNN+nsp40XRQT155pAnjSglfdkLuIooLlP4ip9pPDnAMhHDGvsoDMDPpgY/XQyh
NtuVxZ+P55+LsKE6vVCCggAT7lCwvMHoyuKlPLIKt3FZqo0JvnuMf6udXFDU/pOF
jLTkUvkMzmhUK5v3oTfFKi3ztfYaldroI6fbgpBvuMbAtaBMKidqsAxKVfDiisw2
+Q+RvBjSb8DEDss85yLzjfshZlzAPCoVZ7kKPq3ad5Jd0c8Z/qK/A6B9qtW78urb
YQIDAQAB
-----END PUBLIC KEY-----`,
  },
];
