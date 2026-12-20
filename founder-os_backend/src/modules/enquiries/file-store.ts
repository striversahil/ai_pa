// file-store.ts — EnquiryFile storage (R2 when bound, D1 fallback).
//
// Enquiry photo/PDF/video bytes used to live in D1 `EnquiryFile.data`
// (~132 MB / 786 files, one file 5.6 MB). Reads buffered the blob in the
// Worker and every backup copied it. New uploads go to the private
// ENQUIRY_FILES R2 bucket when the binding exists; D1 keeps the metadata row
// (`storage='r2'`, empty data). Existing rows stay readable from D1 until the
// runner backfill moves them. If R2 is unavailable/errors, uploads fall back
// to D1 and reads still work — a failure never loses a photo.
//
// Structural R2 type keeps this module runtime-agnostic (Express has no R2).
export interface EnquiryFileR2 {
  put(key: string, value: Uint8Array, options?: unknown): Promise<unknown>;
  head(key: string): Promise<{ size?: number } | null>;
  get(key: string): Promise<{ body: unknown; size?: number } | null>;
  delete?(key: string): Promise<unknown>;
}

export interface StoredEnquiryFile {
  mime: string;
  name: string;
  size: number;
  storage: 'd1' | 'r2';
  /** R2 body stream when storage='r2'. */
  stream?: unknown;
  /** D1 bytes when storage='d1' (or dual-read fallback). */
  bytes?: Uint8Array;
}

function toBytes(data: unknown): Uint8Array | null {
  if (!data) return null;
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data as ArrayBufferView)) {
    const v = data as ArrayBufferView;
    return new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
  }
  try { return new Uint8Array(data as ArrayLike<number>); } catch { return null; }
}

async function headSize(r2: EnquiryFileR2, key: string): Promise<number> {
  const head = await r2.head(key);
  const n = Number(head?.size ?? -1);
  return Number.isFinite(n) ? n : -1;
}

async function insertRow(
  db: any, key: string, mime: string, name: string, size: number,
  data: Uint8Array, createdAt: string, storage: 'd1' | 'r2',
): Promise<void> {
  await db.prepare(
    `INSERT INTO EnquiryFile(key, mime, name, size, data, createdAt, storage) VALUES(?, ?, ?, ?, ?, ?, ?)`,
  ).bind(key, mime, name, size, data, createdAt, storage).run();
}

/** Store one uploaded file: R2 first when bound, D1 fallback. Verifies the
 *  write before returning so a 201 always means the bytes are servable. */
export async function storeEnquiryFile(
  db: any,
  r2: EnquiryFileR2 | null | undefined,
  input: { key: string; mime: string; name: string; bytes: Uint8Array; createdAt: string },
): Promise<{ storage: 'r2' | 'd1' }> {
  const { key, mime, name, bytes, createdAt } = input;
  if (r2) {
    let uploaded = false;
    try {
      await r2.put(key, bytes, {
        httpMetadata: { contentType: mime },
        customMetadata: { name, size: String(bytes.length) },
      });
      uploaded = true;
      if ((await headSize(r2, key)) !== bytes.length) throw new Error('r2 read-back mismatch');
      await insertRow(db, key, mime, name, bytes.length, new Uint8Array(0), createdAt, 'r2');
      return { storage: 'r2' };
    } catch (e) {
      if (uploaded) {
        try { await r2.delete?.(key); } catch { /* best-effort */ }
      }
      // Fall through to D1: an R2 hiccup must not lose the upload.
    }
  }
  await insertRow(db, key, mime, name, bytes.length, bytes, createdAt, 'd1');
  const check: any = await db.prepare(`SELECT length(data) AS n FROM EnquiryFile WHERE key = ?`).bind(key).first();
  if (Number(check?.n ?? -1) !== bytes.length) {
    try { await db.prepare(`DELETE FROM EnquiryFile WHERE key = ?`).bind(key).run(); } catch { /* best-effort */ }
    throw new Error('d1 read-back mismatch');
  }
  return { storage: 'd1' };
}

/** Read one file: stream R2 when the row says so, else D1 bytes. A migrated
 *  row that somehow still has D1 bytes falls back to them if R2 misses. */
export async function readEnquiryFile(
  db: any,
  r2: EnquiryFileR2 | null | undefined,
  key: string,
): Promise<StoredEnquiryFile | null> {
  let row: any = null;
  try {
    row = await db.prepare(`SELECT mime, name, size, data, storage FROM EnquiryFile WHERE key = ?`).bind(key).first();
  } catch { return null; }
  if (!row) return null;
  const mime = String(row.mime || 'application/octet-stream');
  const name = String(row.name || key);
  const size = Number(row.size) || 0;
  const storage = String(row.storage || 'd1');
  if (storage === 'r2' && r2) {
    try {
      const obj = await r2.get(key);
      if (obj) {
        return { mime, name, size: Number(obj.size ?? size) || size, storage: 'r2', stream: obj.body };
      }
    } catch { /* fall back to any D1 bytes below */ }
  }
  const bytes = toBytes(row.data);
  if (bytes && bytes.length > 0) return { mime, name, size: bytes.length, storage: 'd1', bytes };
  return null;
}

export interface MoveFilesResult {
  scanned: number;
  moved: number;
  movedBytes: number;
  conflicts: number;
  failed: number;
  nextCursor: string | null;
}

/** Runner backfill: move D1 blobs to R2 in key order, a batch per call.
 *  Never clears the D1 blob until the R2 object is verified at the exact size
 *  and the row was updated; a concurrent runner is harmless (same key/bytes). */
export async function moveEnquiryFilesToR2(
  db: any,
  r2: EnquiryFileR2 | null | undefined,
  opts: { cursor?: string; limit?: number } = {},
): Promise<MoveFilesResult> {
  const limit = Math.max(1, Math.min(100, Math.floor(Number(opts.limit) || 10)));
  const res: MoveFilesResult = { scanned: 0, moved: 0, movedBytes: 0, conflicts: 0, failed: 0, nextCursor: null };
  if (!r2) return res;
  // Fetch KEYS ONLY first: selecting 100 rows with blobs can exceed D1's
  // 50 MB response cap (the first attempt failed at exactly that). Each row's
  // blob is then read one at a time inside the loop.
  const { results } = await db.prepare(
    `SELECT key FROM EnquiryFile
      WHERE storage = 'd1' AND length(data) > 0 AND key > ?
      ORDER BY key LIMIT ?`,
  ).bind(String(opts.cursor ?? ''), limit).all();
  const keys: string[] = ((results ?? []) as any[]).map((r) => String(r.key ?? '')).filter(Boolean);
  let lastDone: string | null = null;
  let stopped = false;
  for (const key of keys) {
    res.scanned++;
    let row: any = null;
    try {
      row = await db.prepare(
        `SELECT key, mime, name, size, data FROM EnquiryFile WHERE key = ? AND storage = 'd1'`,
      ).bind(key).first();
    } catch { row = null; }
    if (!row) { lastDone = key; continue; } // already moved by another tick
    const bytes = toBytes(row.data);
    if (!bytes || bytes.length === 0) { lastDone = key; continue; }
    try {
      await r2.put(key, bytes, {
        httpMetadata: { contentType: String(row.mime || 'application/octet-stream') },
        customMetadata: { name: String(row.name || key), size: String(bytes.length) },
      });
      if ((await headSize(r2, key)) !== bytes.length) {
        try {
          const cur: any = await db.prepare(`SELECT storage FROM EnquiryFile WHERE key = ?`).bind(key).first();
          if (String(cur?.storage || 'd1') === 'd1') await r2.delete?.(key);
        } catch { /* best-effort */ }
        res.failed++;
        stopped = true;
        break;
      }
      await db.prepare(
        `UPDATE EnquiryFile SET storage = 'r2', data = ? WHERE key = ? AND storage = 'd1'`,
      ).bind(new Uint8Array(0), key).run();
      const now: any = await db.prepare(`SELECT storage, length(data) AS n FROM EnquiryFile WHERE key = ?`).bind(key).first();
      if (String(now?.storage) === 'r2' && Number(now?.n ?? -1) === 0) {
        res.moved++;
        res.movedBytes += bytes.length;
      } else {
        const cur: any = await db.prepare(`SELECT storage FROM EnquiryFile WHERE key = ?`).bind(key).first().catch(() => null);
        if (String(cur?.storage) !== 'r2') { res.failed++; stopped = true; break; }
        res.conflicts++;
      }
      lastDone = key;
    } catch {
      res.failed++;
      stopped = true;
      break;
    }
  }
  if (stopped) res.nextCursor = lastDone ?? String(opts.cursor ?? '');
  else res.nextCursor = keys.length === limit ? (lastDone ?? String(opts.cursor ?? '')) : null;
  return res;
}

/** Cron driver: only while Setting `enquiries:files-to-r2` exists (insert it to
 *  start a migration pass; it marks done when the scan reaches the end).
 *  One bounded batch per tick (50 files) so a cron minute stays cheap. */
const TICK_KEY = 'enquiries:files-to-r2';

async function saveTickState(db: any, state: Record<string, unknown>): Promise<void> {
  await db.prepare(
    `INSERT INTO Setting(key, value, updatedAt) VALUES(?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updatedAt = excluded.updatedAt`,
  ).bind(TICK_KEY, JSON.stringify(state), new Date().toISOString()).run();
}

/** Cron driver: only while Setting `enquiries:files-to-r2` exists (insert it to
 *  start a migration pass; it marks done when the scan reaches the end).
 *  Processes small batches (10 files) and persists the cursor after EACH batch,
 *  so a cron invocation cut short never loses progress or re-reads huge blobs
 *  in one D1 response. Default budget: 100 files per tick. */
export async function filesToR2Tick(
  db: any,
  r2: EnquiryFileR2 | null | undefined,
  limit = 100,
): Promise<MoveFilesResult | null> {
  if (!r2) return null;
  let row: any = null;
  try {
    row = await db.prepare(`SELECT value FROM Setting WHERE key = ?`).bind(TICK_KEY).first();
  } catch { return null; }
  if (!row) return null;
  let state: { done?: boolean; cursor?: string; moved?: number; bytes?: number; failed?: number } = {};
  try { state = JSON.parse(String(row.value || '{}')); } catch { state = {}; }
  if (state.done) return null;
  const budget = Math.max(1, Math.min(200, Math.floor(Number(limit) || 100)));
  const batch = 10;
  let cursor = String(state.cursor ?? '');
  const totals = { moved: state.moved ?? 0, bytes: state.bytes ?? 0, failed: state.failed ?? 0 };
  const out: MoveFilesResult = { scanned: 0, moved: 0, movedBytes: 0, conflicts: 0, failed: 0, nextCursor: cursor || null };
  let finished = false;
  let remaining = budget;
  while (remaining > 0) {
    const take = Math.min(batch, remaining);
    const r = await moveEnquiryFilesToR2(db, r2, { cursor, limit: take });
    out.scanned += r.scanned;
    out.moved += r.moved;
    out.movedBytes += r.movedBytes;
    out.conflicts += r.conflicts;
    out.failed += r.failed;
    totals.moved += r.moved;
    totals.bytes += r.movedBytes;
    totals.failed += r.failed;
    remaining -= r.scanned;
    if (r.nextCursor === null) { finished = true; break; }
    if (r.nextCursor === cursor) break; // failed row: retry next tick
    cursor = r.nextCursor;
    out.nextCursor = cursor;
    // Persist progress after every mini-batch: a killed invocation never
    // rewinds the cursor or re-reads already-moved rows.
    await saveTickState(db, { cursor, ...totals });
    if (r.scanned < take) break;
  }
  if (finished) {
    await saveTickState(db, { done: true, ...totals });
    out.nextCursor = null;
  } else {
    await saveTickState(db, { cursor, ...totals });
  }
  return out;
}
