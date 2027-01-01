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
  {
    kid: 'CD01AC2B6E720CF0B9E048F1CCBC7509C766AF78',
    irp: 'NIC IRP-1',
    validFrom: '2026-06-03',
    validTo: '2027-05-01',
    pem: `-----BEGIN PUBLIC KEY-----
MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAxc6BDsenREloKuhCeV4U7ZN
/sEMEeWh6UlycjUAxpxvzbIfRJ7JEPnwTguXOKutUpGfXlgZFRWfeerAAbLL2gtro
OgIQAl2U4M1TXtODSrXoA8I+bX/ZxYBW4O7ybbNGuLsUdPKH2k5cagiGcZLuXvwv
UYa15dvevaj9azT6fEiTeWGraoudrg+mYaaqWshRGqFeNtoCJPmoha+GpJoVD+3V
660+Gz/V4OH+Wmgx9zujRMsP+HBTCGFt7CtMpgatag3KN/NSKqEj0oKz7uJZFG6y
qm+wYHWNgzHukYcy0e9ps2j4iUcwk8AGGj5Pi6LW/Bz2I+pygZ+/HddXeQjHrQID
AQAB
-----END PUBLIC KEY-----`,
  },
  {
    kid: '644956C46E4E947AAD72FD15DFDB01EB9A96A66B',
    irp: 'NIC IRP-2',
    validFrom: '2026-06-03',
    validTo: '2027-05-01',
    pem: `-----BEGIN PUBLIC KEY-----
MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA1OpKHH7Yf7ZAeKjrkBzrljyZ
H1ABKN8pKB7xEHXO4eURq11iKzH3LI+GTpng67OHWV79uHIMkZD0w/EozalEuoefnk
2QeVFeHwjdnM2N8NH23C5BKophu0mmVV0b8eEW9kMxM24nsH/AWmn+WpayyzjdV6/
F+4nDxVxL65Fuj5p6+YZNNFHnkYR+1sozwSNIFdIBNUsbVa9OSUdcHuzU7sY+sVrq
uvMDscEUGAhubA9Gqh8JzKv/8SnrpeMGNgBMuYmERmdXp6VYe/9JO1HSpQc5Q5890
xDdgut17HPeuUBms+YhX4Rx6Uz72izgI+G8Wggt+1AaAKI5fmD12US9QQIDAQAB
-----END PUBLIC KEY-----`,
  },
  {
    kid: '085926857F4ECC4BD95BF552D1A05859DD207C2D',
    irp: 'Cygnet IRP',
    validFrom: '2026-06-20',
    validTo: '2027-05-01',
    pem: `-----BEGIN PUBLIC KEY-----
MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA006VqLbzkuaSsc5gYdd33VDr
jEJQPeYu0bA3eHxNlzIX9Jbg8tpYKpGHFj0bwPOsDG/kDK5Jbg5qeLRa1JxKXTkes
E1bL61wlDXP7ZqZvKp1CjbFOBuUUBi296oDkyz3HQEwbILuzFLLtWwKkUpU9+44JC
voF4pOHRUhwsJRn6hbAywc8qnfo7V27e28xRWLC982LKrsIoolz07YswCCOGm+zH
f/1Odw9Bve0JGSD/sobNZegkULL4Xqa3KHeVvsypuhzDM8al2hSw0qrUDRabp6VdG
W249p8nMnc5KCLCXfuRblQ6CEY2Lr7mmbU/5EoVZTFotKMH6DkeEL6YF9qQIDAQAB
-----END PUBLIC KEY-----`,
  },
];
