// media-externalize.ts — move legacy inline photos out of Enquiry rows.
//
// Why (2026-12-17): enquiries created before the EnquiryFile locker (Sep–Nov
// 2026) carry photos as base64 data-URIs inside `items` / `imageUrls` — ~39 MB
// across 76 rows of a 1k-row table (one row 5 MB). Every queue rebuild read
// all of it (250 ms of exclusive D1 time per scan, ~4.4k scans a day) and the
// result overflowed KV's 25 MB value cap, so it was never shared across
// isolates. Each data-URI moves into EnquiryFile and the row keeps the short
// `/api/enquiries/files/<key>` URL — the same shape new uploads already use,
// so every reader renders it unchanged. Files up to the 10 MB upload cap move;
// the EnquiryFile row can later be swept to R2 by files-to-r2.
//
// Safety: rows are rewritten only if `updatedAt` is unchanged since the read
// (a concurrent save wins; its row is retried on the next run), `updatedAt`
// itself is not touched (not a user edit), and a data-URI that cannot move
// (unknown mime, undecodable, > D1's 2 MB value cap) stays inline.
import {
  MAX_ENQUIRY_FILE_BYTES,
  parseEnquiryFileDataUrl,
  isAllowedEnquiryFileMime,
  buildEnquiryFileKey,
} from '../../shared/enquiry-files';
import { safeJsonParse } from '../../shared/json';

/** Same 10 MB cap as the upload locker (the old 1.9 MB guess left one 5 MB
 *  legacy photo inline, making every Enquiry scan read it). */
const MAX_FILE_BYTES = MAX_ENQUIRY_FILE_BYTES;

export interface ExternalizeResult {
  scanned: number;
  updated: number;
  conflicts: number;
  moved: number;
  movedBytes: number;
  keptInline: number;
  nextCursor: string | null;
}

type Put = (dataUrl: string) => Promise<string | null>;

/** Replace every string value that IS a data-URI with what `put` returns
 *  (a locker URL), recursing through arrays and objects. Pure apart from `put`. */
export async function replaceInlineMedia(value: unknown, put: Put): Promise<{ value: unknown; changed: boolean }> {
  if (typeof value === 'string') {
    if (!value.startsWith('data:')) return { value, changed: false };
    const url = await put(value);
    return url ? { value: url, changed: true } : { value, changed: false };
  }
  if (Array.isArray(value)) {
    let changed = false;
    const out: unknown[] = [];
    for (const v of value) {
      const r = await replaceInlineMedia(v, put);
      changed = changed || r.changed;
      out.push(r.value);
    }
    return { value: out, changed };
  }
  if (value && typeof value === 'object') {
    let changed = false;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const r = await replaceInlineMedia(v, put);
      changed = changed || r.changed;
      out[k] = r.value;
    }
    return { value: out, changed };
  }
  return { value, changed: false };
}

function decode(b64: string): Uint8Array | null {
  try {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

/** One batch, oldest id first after `cursor`. Callers loop on `nextCursor`. */
export async function externalizeInlineMedia(db: any, opts: { cursor?: string; limit?: number } = {}): Promise<ExternalizeResult> {
  const limit = Math.max(1, Math.min(10, Math.floor(Number(opts.limit) || 3)));
  const res: ExternalizeResult = { scanned: 0, updated: 0, conflicts: 0, moved: 0, movedBytes: 0, keptInline: 0, nextCursor: null };
  const { results } = await db
    .prepare(
      `SELECT id, items, imageUrls, updatedAt FROM Enquiry
        WHERE id > ? AND (items LIKE '%;base64,%' OR imageUrls LIKE '%;base64,%')
        ORDER BY id LIMIT ?`,
    )
    .bind(String(opts.cursor ?? ''), limit)
    .all();
  const rows: any[] = results ?? [];
  for (const row of rows) {
    res.scanned++;
    const id = String(row.id);
    const written: string[] = [];
    let bytesThisRow = 0;
    const put: Put = async (dataUrl) => {
      const parsed = parseEnquiryFileDataUrl(dataUrl);
      const bytes = 'error' in parsed || !isAllowedEnquiryFileMime(parsed.mime) ? null : decode(parsed.b64);
      if (!bytes || bytes.length === 0 || bytes.length > MAX_FILE_BYTES || 'error' in parsed) {
        res.keptInline++;
        return null;
      }
      const ext = parsed.mime.split('/')[1] || 'bin';
      const name = `photo.${ext}`;
      const key = buildEnquiryFileKey(name, crypto.randomUUID());
      await db
        .prepare(`INSERT INTO EnquiryFile(key, mime, name, size, data, createdAt) VALUES(?, ?, ?, ?, ?, ?)`)
        .bind(key, parsed.mime, name, bytes.length, bytes, new Date().toISOString())
        .run();
      written.push(key);
      // Read-back gate (same as the upload route): never link a file that
      // is not servable.
      const check: any = await db.prepare(`SELECT length(data) AS n FROM EnquiryFile WHERE key = ?`).bind(key).first();
      if (Number(check?.n ?? -1) !== bytes.length) throw new Error(`read-back mismatch for ${key}`);
      bytesThisRow += bytes.length;
      return `/api/enquiries/files/${key}`;
    };
    const dropCopies = async () => {
      for (const key of written) await db.prepare(`DELETE FROM EnquiryFile WHERE key = ?`).bind(key).run();
    };
    let items: { value: unknown; changed: boolean };
    let images: { value: unknown; changed: boolean };
    try {
      items = await replaceInlineMedia(safeJsonParse<unknown>(row.items, null), put);
      images = await replaceInlineMedia(safeJsonParse<unknown>(row.imageUrls, null), put);
    } catch {
      res.conflicts++;
      await dropCopies();
      continue;
    }
    if (!items.changed && !images.changed) continue;
    const newItems = JSON.stringify(items.value ?? []);
    const newImages = JSON.stringify(images.value ?? []);
    // Still inline = no other run moved it first; same updatedAt = no save since.
    await db
      .prepare(
        `UPDATE Enquiry SET items = ?, imageUrls = ? WHERE id = ? AND updatedAt = ?
           AND (items LIKE '%;base64,%' OR imageUrls LIKE '%;base64,%')`,
      )
      .bind(newItems, newImages, id, row.updatedAt)
      .run();
    // Decide by what the row now holds, never by `meta.changes`: the mig 0251
    // trigger's write is counted too (2026-12-17: a success read as a clash,
    // the files were deleted and 21 rows briefly linked to missing photos).
    const now: any = await db
      .prepare(`SELECT (items = ? AND imageUrls = ?) AS mine FROM Enquiry WHERE id = ?`)
      .bind(newItems, newImages, id)
      .first();
    if (Number(now?.mine ?? 0) === 1) {
      res.updated++;
      res.moved += written.length;
      res.movedBytes += bytesThisRow;
    } else {
      // A save (or another run) got there first: drop this run's copies.
      res.conflicts++;
      await dropCopies();
    }
  }
  res.nextCursor = rows.length === limit ? String(rows[rows.length - 1].id) : null;
  return res;
}

/** Cron driver: one small batch per tick, resuming from a stored cursor, until
 *  a whole pass moves nothing — then it marks itself done and costs one
 *  Setting read per tick. Unmovable photos stay inline and are not retried. */
const TICK_KEY = 'enquiries:inline-media-move';

export async function externalizeTick(db: any): Promise<ExternalizeResult | null> {
  const row: any = await db.prepare(`SELECT value FROM Setting WHERE key = ?`).bind(TICK_KEY).first();
  const state = safeJsonParse<{ done?: boolean; cursor?: string; passUpdated?: number }>(row?.value, {});
  if (state.done) return null;
  const r = await externalizeInlineMedia(db, { cursor: state.cursor ?? '', limit: 3 });
  const passUpdated = (state.passUpdated ?? 0) + r.updated + r.conflicts;
  const next = r.nextCursor
    ? { cursor: r.nextCursor, passUpdated }
    : passUpdated === 0 ? { done: true } : { cursor: '', passUpdated: 0 };
  await db
    .prepare(`INSERT INTO Setting(key, value, updatedAt) VALUES(?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updatedAt = excluded.updatedAt`)
    .bind(TICK_KEY, JSON.stringify(next), new Date().toISOString())
    .run();
  return r;
}
