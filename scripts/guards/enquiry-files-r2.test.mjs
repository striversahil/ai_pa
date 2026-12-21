// Guard: enquiry file bytes can live in R2 without changing locker URLs.
//
// 2026-12-20: 787 EnquiryFile rows were moved to the private bucket
// founder-os-enquiry-files (storage='r2', D1 data zeroed). The Worker must
// bind ENQUIRY_FILES and the download route must stream r2 rows from R2 while
// keeping d1 rows working; an empty D1 blob must never answer a zero-byte 200.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BACKEND_DIR } from './_bundle.mjs';

const be = (...p) => readFileSync(join(BACKEND_DIR, ...p), 'utf8');

describe('enquiry file bytes in R2', () => {
  it('binds founder-os-enquiry-files as ENQUIRY_FILES', () => {
    const toml = be('wrangler.toml');
    assert.match(
      toml,
      /\[\[r2_buckets\]\]\s+binding = "ENQUIRY_FILES"\s+bucket_name = "founder-os-enquiry-files"/,
    );
    const ctx = be('src', 'worker', 'context.ts');
    assert.match(ctx, /ENQUIRY_FILES\?: R2Bucket/);
  });

  it('download route reads storage, streams r2 rows with Range, and rejects empty D1 bytes', () => {
    const route = be('src', 'worker', 'routes', 'enquiry-files.ts');
    assert.match(route, /SELECT mime, name, size, data, storage FROM EnquiryFile/);
    assert.match(route, /storage === 'r2'/);
    assert.match(route, /bucket\.get\(key/);
    assert.match(route, /Accept-Ranges/);
    assert.match(route, /Content-Range/);
    assert.match(route, /if \(buf\.byteLength === 0\) return null/);
  });

  it('upload route writes R2 first with read-back and keeps D1 fallback', () => {
    const route = be('src', 'worker', 'routes', 'enquiry-files.ts');
    assert.match(route, /r2\.put\(/);
    assert.match(route, /r2\.head\(/);
    assert.match(route, /VALUES\(\?, \?, \?, \?, \?, \?, 'r2'\)/);
    assert.match(route, /storeEnquiryFile\(database, c\.env\.ENQUIRY_FILES/);
    assert.match(route, /D1 insert failed/);
  });

  it('migration declares the storage column', () => {
    const mig = be('migrations', '0267_enquiry_file_r2_storage.sql');
    assert.match(mig, /ALTER TABLE EnquiryFile ADD COLUMN storage TEXT NOT NULL DEFAULT 'd1'/);
  });
});
