// ─────────────────────────────────────────────────────────────────────────────
// routes/enquiry-files.ts — enquiry item media uploads (photo bytes locker).
//
// WHY: item photos used to ride inside every PATCH as embedded data-URIs
// (~200-500KB each), so each remark/delete/toggle re-uploaded megabytes and
// D1 rewrote the whole items JSON — saves felt stuck and sometimes failed
// silently. New photos now upload ONCE here and items carry short
// `/api/enquiries/files/<key>` URLs; every later save ships small JSON.
//
// STORAGE: private R2 bucket ENQUIRY_FILES for new uploads + backfilled rows,
// with D1 `EnquiryFile` as metadata + fallback (migration 0266 `storage`).
// Never KV: in Oct 2026 KV worker PUTs vanished silently within ~60s while
// CLI-written keys persisted. Every write is read-back verified either way.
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
import { readBody } from '../http';
import { externalizeInlineMedia } from '../../modules/enquiries/media-externalize';
import { moveEnquiryFilesToR2, readEnquiryFile, storeEnquiryFile, type EnquiryFileR2 } from '../../modules/enquiries/file-store';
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

function r2For(c: any): EnquiryFileR2 | null {
  try {
    const b = (c.env as any)?.ENQUIRY_FILES;
    if (b && typeof b.put === 'function' && typeof b.get === 'function' && typeof b.head === 'function') return b as EnquiryFileR2;
  } catch { /* unbound */ }
  return null;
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
    let storage: 'r2' | 'd1';
    try {
      const out = await storeEnquiryFile(database, r2For(c), { key, mime: storedMime, name, bytes, createdAt: nowIso });
      storage = out.storage;
    } catch (e: any) {
      console.error(`[enquiry-files] store failed for ${key}: ${String(e?.message ?? e).slice(0, 200)}`);
      return c.json({ error: 'File storage write failed — retry (your photo was NOT lost, nothing was saved)' }, 500);
    }
    // Success audit: proves put+read-back server-side in tail.
    console.log(`[enquiry-files] stored ${key} (${bytes.length}B ${storedMime}, ${storage}, read-back ok)`);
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
    const file = await readEnquiryFile(database, r2For(c), key);
    if (!file) return c.json({ error: 'File not found' }, 404);
    const headers = new Headers();
    headers.set('Content-Type', file.mime);
    headers.set('Cache-Control', 'public, max-age=31536000, immutable');
    const inline = /^image\/|^video\/|^audio\/|^text\/|^application\/pdf$/.test(file.mime);
    if (!inline) headers.set('Content-Disposition', `attachment; filename="${file.name.replace(/["\\]/g, '')}"`);
    if (file.size > 0) headers.set('Content-Length', String(file.size));
    if (file.stream) return new Response(file.stream as any, { headers });
    const bytes = file.bytes as Uint8Array;
    const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    return new Response(ab, { headers });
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

  // Maintenance (runner secret): move D1 EnquiryFile blobs to R2 in key order,
  // a batch per call. Loop on `nextCursor` until null. R2 verified before D1
  // bytes are cleared; concurrent runs are harmless (same key/bytes).
  app.post('/api/runner/enquiries/files-to-r2', async (c) => {
    if (!requireSecret(c)) return c.text('Unauthorized', 401);
    const database = db(c);
    if (!database) return c.json({ error: 'File storage is not configured' }, 501);
    const r2 = r2For(c);
    if (!r2) return c.json({ error: 'ENQUIRY_FILES bucket not bound' }, 501);
    const body: any = await readBody(c);
    const r = await moveEnquiryFilesToR2(database, r2, { cursor: body?.cursor, limit: body?.limit });
    console.log(`[enquiry-files] to-r2 ${JSON.stringify(r)}`);
    return c.json(r);
  });
}
