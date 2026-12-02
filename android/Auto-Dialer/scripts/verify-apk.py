#!/usr/bin/env python3
"""Refuse to publish an APK that phones would reject or Play Protect would flag.

usage: verify-apk.py <apk> <expected-cert-sha256-file>

Checks: the APK's v2/v3 signing certificate SHA-256 equals the committed fingerprint
(a different key makes every update fail with "conflicts with an existing package"),
and the manifest is not debuggable. No Android SDK needed.
"""
import hashlib
import struct
import sys
import zipfile

V2, V3 = 0x7109871A, 0xF05368C0


def signing_block(data: bytes) -> bytes:
    eocd = data.rfind(b"PK\x05\x06")
    cd_off = struct.unpack("<I", data[eocd + 16:eocd + 20])[0]
    if data[cd_off - 16:cd_off] != b"APK Sig Block 42":
        sys.exit("no APK Signature Scheme v2/v3 block")
    size = struct.unpack("<Q", data[cd_off - 24:cd_off - 16])[0]
    # Block = size(8) | id-value pairs | size(8) | magic(16); `size` excludes the first 8 bytes.
    return data[cd_off - size:cd_off - 24]


def length_prefixed(buf: bytes, i: int):
    n = struct.unpack("<I", buf[i:i + 4])[0]
    return buf[i + 4:i + 4 + n], i + 4 + n


def first_cert(value: bytes) -> bytes:
    signers, _ = length_prefixed(value, 0)
    signer, _ = length_prefixed(signers, 0)
    signed, _ = length_prefixed(signer, 0)
    _digests, j = length_prefixed(signed, 0)
    certs, _ = length_prefixed(signed, j)
    cert, _ = length_prefixed(certs, 0)
    return cert


def cert_sha256(data: bytes) -> str:
    block, i = signing_block(data), 0
    while i < len(block):
        ln = struct.unpack("<Q", block[i:i + 8])[0]
        pid = struct.unpack("<I", block[i + 8:i + 12])[0]
        if pid in (V2, V3):
            return hashlib.sha256(first_cert(block[i + 12:i + 8 + ln])).hexdigest()
        i += 8 + ln
    sys.exit("no v2/v3 signer found")


def main() -> None:
    apk, expected_file = sys.argv[1], sys.argv[2]
    expected = open(expected_file).read().strip().lower()
    got = cert_sha256(open(apk, "rb").read())
    print(f"signing cert sha256: {got}")
    ok = True
    if got != expected:
        print(f"::error::APK signed with the wrong key (expected {expected}). Phones would refuse the update.")
        ok = False
    with zipfile.ZipFile(apk) as z:
        # Binary XML stores attribute names as UTF-16 strings; "debuggable" is only present when set.
        if "debuggable".encode("utf-16-le") in z.read("AndroidManifest.xml"):
            print("::error::APK is debuggable (a debug build). Build the release variant.")
            ok = False
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
