// ─────────────────────────────────────────────────────────────────────────────
// routes/enquiry-files.ts — enquiry item media uploads (photo bytes locker).
//
// WHY: item photos used to ride inside every PATCH as embedded data-URIs
// (~200-500KB each), so each remark/delete/toggle re-uploaded megabytes and
// D1 rewrote the whole items JSON — saves felt stuck and sometimes failed
// silently. New photos now upload ONCE here and items carry short
// `/api/enquiries/files/<key>` URLs; every later save ships small JSON.
//
// STORAGE: D1 EnquiryFile holds metadata for every file. Rows with
// storage='d1' also keep bytes in EnquiryFile.data; rows with storage='r2'
// keep bytes in the private R2 bucket founder-os-enquiry-files (binding
// ENQUIRY_FILES) and their D1 data blob is empty. On 2026-12-20, 787 existing
// files were moved to R2 out-of-band, so the download route MUST read R2 for
// those rows (D1-only reading returned empty 200s).
// Workers KV is still never used: in Oct 2026, KV accepted worker PUTs
// (same-request read-back passed) yet every key vanished within ~60s while
// CLI-written keys persisted — silent platform-level loss with no error.
// Upload needs any authenticated member (no more privileged than editing
// items); download is by unguessable key (mirrors /api/chat/files/:key, so
// <img> tags and the AI intake fetcher work without session cookies).
// Legacy data-URI media keeps rendering — the read path is unchanged.
// ─────────────────────────────────────────────────────────────────────────────
import type { Hono } from 'hono';
import {
  enquiryMe, isApproved, requireSecret,
  type Bindings,
} from '../context';
import { externalizeInlineMedia } from '../../modules/enquiries/media-externalize';
import {
  MAX_ENQUIRY_FILE_BYTES,
  parseEnquiryFileDataUrl,
  isAllowedEnquiryFileMime,
  isSafeEnquiryFileKey,
  buildEnquiryFileKey,
  storedMimeFor,
  cleanEnquiryFileName,
} from '../../shared/enquiry-files';

function db(c: any): any | null {
  try {
    const d = (c.env as any)?.DB;
    if (!d || typeof d.prepare !== 'function') return null;
    return d;
  } catch { return null; }
}

function fileHeaders(type: string, name: string): Headers {
  const headers = new Headers();
  headers.set('Content-Type', type);
  headers.set('Cache-Control', 'public, max-age=31536000, immutable');
  const inline = /^image\/|^video\/|^audio\/|^text\/|^application\/pdf$/.test(type);
  if (!inline) headers.set('Content-Disposition', `attachment; filename="${name.replace(/["\\]/g, '')}"`);
  return headers;
}

function serveD1Bytes(data: unknown, type: string, name: string): Response | null {
  if (!data) return null;
  const buf: ArrayBuffer = data instanceof ArrayBuffer ? data : new Uint8Array(data as any).buffer as ArrayBuffer;
  if (buf.byteLength === 0) return null;
  return new Response(buf, { headers: fileHeaders(type, name) });
}

async function serveR2File(
  c: any,
  key: string,
  row: { mime?: unknown; name?: unknown },
): Promise<Response | null> {
  const bucket = (c.env as Bindings | undefined)?.ENQUIRY_FILES;
  if (!bucket) return null;
  const rangeHeader = c.req.header('range');
  let obj: any = null;
  try {
    obj = await bucket.get(key, rangeHeader ? { range: c.req.raw.headers } : undefined);
  } catch (e: any) {
    console.error(`[enquiry-files] R2 read failed for ${key}: ${String(e?.message ?? e).slice(0, 200)}`);
    return c.json({ error: 'File read failed — retry' }, 500);
  }
  if (!obj) return null;
  const type = String(row?.mime || obj.httpMetadata?.contentType || 'application/octet-stream');
  const name = String(row?.name || key);
  const headers = fileHeaders(type, name);
  headers.set('Accept-Ranges', 'bytes');
  const range: any = obj.range;
  if (rangeHeader && range) {
    const offset = Number(range.offset ?? 0);
    const length = Number(range.length ?? obj.size - offset);
    headers.set('Content-Range', `bytes ${offset}-${offset + length - 1}/${obj.size}`);
    headers.set('Content-Length', String(length));
    return c.body(obj.body as any, 206, Object.fromEntries(headers.entries()));
  }
  headers.set('Content-Length', String(obj.size));
  return c.body(obj.body as any, 200, Object.fromEntries(headers.entries()));
}

type StoredFile = {
  key: string;
  mime: string;
  name: string;
  bytes: Uint8Array;
  nowIso: string;
};

async function storeEnquiryFile(
  database: any,
  r2: any,
  file: StoredFile,
): Promise<{ ok: true; storage: 'r2' | 'd1' } | { ok: false; error: string }> {
  if (r2) {
    try {
      await r2.put(file.key, file.bytes, {
        httpMetadata: { contentType: file.mime },
        customMetadata: { name: file.name, size: String(file.bytes.length) },
      });
      const head = await r2.head(file.key);
      if (!head || Number(head.size) !== file.bytes.length) {
        throw new Error(`R2 read-back mismatch: wrote ${file.bytes.length}B, read ${head ? Number(head.size) : 'missing'}`);
      }
      await database.prepare(
        `INSERT INTO EnquiryFile(key, mime, name, size, data, createdAt, storage) VALUES(?, ?, ?, ?, ?, ?, 'r2')`,
      ).bind(file.key, file.mime, file.name, file.bytes.length, new Uint8Array(0), file.nowIso).run();
      const check: any = await database.prepare(
        `SELECT size, storage FROM EnquiryFile WHERE key = ?`,
      ).bind(file.key).first();
      if (Number(check?.size) !== file.bytes.length || String(check?.storage) !== 'r2') {
        throw new Error(`metadata read-back mismatch: got ${JSON.stringify(check)}`);
      }
      return { ok: true, storage: 'r2' };
    } catch (e: any) {
      console.error(`[enquiry-files] R2 store failed for ${file.key}: ${String(e?.message ?? e).slice(0, 200)}`);
      try { await r2.delete(file.key); } catch { /* best-effort */ }
      try { await database.prepare(`DELETE FROM EnquiryFile WHERE key = ?`).bind(file.key).run(); } catch { /* best-effort */ }
    }
  }
  try {
    await database.prepare(
      `INSERT INTO EnquiryFile(key, mime, name, size, data, createdAt) VALUES(?, ?, ?, ?, ?, ?)`,
    ).bind(file.key, file.mime, file.name, file.bytes.length, file.bytes, file.nowIso).run();
  } catch (e: any) {
    console.error(`[enquiry-files] D1 insert failed for ${file.key}: ${String(e?.message ?? e).slice(0, 200)}`);
    return { ok: false, error: 'File storage write failed — retry (your photo was NOT lost, nothing was saved)' };
  }
  try {
    const check: any = await database.prepare(`SELECT length(data) AS n FROM EnquiryFile WHERE key = ?`).bind(file.key).first();
    const n = Number(check?.n ?? -1);
    if (n !== file.bytes.length) {
      console.error(`[enquiry-files] read-back mismatch for ${file.key}: wrote ${file.bytes.length}B, read ${n}`);
      try { await database.prepare(`DELETE FROM EnquiryFile WHERE key = ?`).bind(file.key).run(); } catch { /* best-effort */ }
      return { ok: false, error: 'File storage verification failed — retry (your photo was NOT lost, nothing was saved)' };
    }
  } catch (e: any) {
    console.error(`[enquiry-files] read-back failed for ${file.key}: ${String(e?.message ?? e).slice(0, 200)}`);
    return { ok: false, error: 'File storage verification failed — retry (your photo was NOT lost, nothing was saved)' };
  }
  return { ok: true, storage: 'd1' };
}

export function registerEnquiryFileRoutes(app: Hono<{ Bindings: Bindings }>): void {
  // Upload: JSON { name, type, dataUrl } — the frontend already downscales to
  // a data-URI (imageFiles.ts), so no multipart parsing and no new runtime
  // deps; the SAME protocol serves the Express mirror.
  app.post('/api/enquiries/files', async (c) => {
    const me = await enquiryMe(c);
    if (!me) return c.json({ error: 'Authentication required' }, 401);
    if (!isApproved(me)) return c.json({ error: 'Approval required' }, 403);
    const database = db(c);
    if (!database) return c.json({ error: 'File storage is not configured' }, 501);
    let body: any;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: 'Expected JSON { name, type, dataUrl }' }, 400);
    }
    const parsed = parseEnquiryFileDataUrl(body?.dataUrl);
    if ('error' in parsed) return c.json({ error: parsed.error }, 400);
    const mime = parsed.mime;
    if (!isAllowedEnquiryFileMime(mime)) return c.json({ error: 'Only image, video and PDF uploads are allowed' }, 400);
    let bytes: Uint8Array;
    try {
      const bin = atob(parsed.b64);
      bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    } catch {
      return c.json({ error: 'Undecodable base64 payload' }, 400);
    }
    if (bytes.length === 0) return c.json({ error: 'Empty file' }, 400);
    if (bytes.length > MAX_ENQUIRY_FILE_BYTES) return c.json({ error: 'File too large (max 10MB)' }, 413);
    const name = cleanEnquiryFileName(body?.name);
    const key = buildEnquiryFileKey(name, crypto.randomUUID());
    const storedMime = storedMimeFor(mime, body?.type);
    const nowIso = new Date().toISOString();
    // Read-back gate: a 201 MUST mean the bytes are servable. R2 first, D1
    // fallback if the bucket is unavailable; fail loudly only if both fail.
    const stored = await storeEnquiryFile(database, c.env.ENQUIRY_FILES, {
      key, mime: storedMime, name, bytes, nowIso,
    });
    if (!stored.ok) return c.json({ error: stored.error }, 500);
    // Success audit: proves put+read-back server-side in tail.
    console.log(`[enquiry-files] stored ${key} (${bytes.length}B ${storedMime}, ${stored.storage}, read-back ok)`);
    return c.json({ key, name, size: bytes.length, type: storedMime, url: `/api/enquiries/files/${key}` }, 201);
  });

  // Serve bytes by key. Keys are `enq/<uuid>.<ext>` (TWO segments) so the
  // route matches both — a single `:key` param never matched and 404'd every
  // photo (Oct 2026 outage). No auth: keys are unguessable, and the key IS
  // the id (mirrors /api/chat/files/:key, so <img> tags and the AI intake
  // fetcher work without session cookies).
  app.get('/api/enquiries/files/enq/:name', async (c) => {
    const database = db(c);
    if (!database) return c.json({ error: 'File storage is not configured' }, 501);
    const key = `enq/${c.req.param('name') ?? ''}`;
    if (!isSafeEnquiryFileKey(key)) return c.json({ error: 'File not found' }, 404);
    let row: any = null;
    try {
      row = await database.prepare(
        `SELECT mime, name, size, data, storage FROM EnquiryFile WHERE key = ?`,
      ).bind(key).first();
    } catch { /* fall through to 404 */ }
    if (!row) return c.json({ error: 'File not found' }, 404);
    const type = String(row.mime || 'application/octet-stream');
    const name = String(row.name || key);
    const storage = String(row.storage || 'd1');
    if (storage === 'r2') {
      if (!c.env.ENQUIRY_FILES) return c.json({ error: 'File storage is not configured' }, 501);
      const fromR2 = await serveR2File(c, key, row);
      if (fromR2) return fromR2;
      // Defensive: a hand-migrated row may still carry D1 bytes.
      const fromD1 = serveD1Bytes(row.data, type, name);
      if (fromD1) return fromD1;
      return c.json({ error: 'File not found' }, 404);
    }
    const fromD1 = serveD1Bytes(row.data, type, name);
    if (fromD1) return fromD1;
    // Defensive: bytes already moved to R2 while the marker still says d1.
    if (c.env.ENQUIRY_FILES) {
      const fromR2 = await serveR2File(c, key, row);
      if (fromR2) return fromR2;
    }
    return c.json({ error: 'File not found' }, 404);
  });

  // Maintenance (runner secret): move legacy inline data-URI photos out of
  // Enquiry rows into this locker, a few rows per call. Loop on `nextCursor`.
  app.post('/api/runner/enquiries/externalize-media', async (c) => {
    if (!requireSecret(c)) return c.text('Unauthorized', 401);
    const database = db(c);
    if (!database) return c.json({ error: 'File storage is not configured' }, 501);
    const body: any = await c.req.json().catch(() => ({}));
    const r = await externalizeInlineMedia(database, { cursor: body?.cursor, limit: body?.limit });
    console.log(`[enquiry-files] externalize ${JSON.stringify(r)}`);
    return c.json(r);
  });
}
