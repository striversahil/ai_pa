// ─────────────────────────────────────────────────────────────────────────────
// routes/product-line-attachments.ts — Product Line media library.
//
// Uploaded bytes live in the private R2 bucket (ENQUIRY_FILES) under
// `product-line/<productId>/`; metadata lives in ProductAttachment. Link rows
// store the normalised URL and the pure parser derives preview/download URLs.
// Kept in its own module so routes/product-line.ts stays inside the 400-line
// budget (registered from there, like product-line-panels).
// ─────────────────────────────────────────────────────────────────────────────
import type { Hono } from 'hono';
import { notifyLive, LiveEvent, type Bindings } from '../context';
import { readBody } from '../http';
import { getViewerMe } from '../viewer';
import { requireAttachmentRead, requireAttachmentWrite, adminScopeError, writeError } from './product-line-guards';
import { actorLabel } from './hr-route-shared';
import {
  assertAttachmentScope,
  createLinkAttachment,
  createUploadAttachment,
  deleteAttachmentRow,
  getAttachmentRaw,
  listProductAttachments,
  updateAttachmentRole,
} from '../../automations/product-line/attachments';

const PREFIX = 'product-line/';
const MAX_BYTES = 25 * 1024 * 1024;

async function actor(c: any): Promise<string> {
  return actorLabel(await getViewerMe(c).catch(() => null)) ?? 'Product team';
}

function safePid(v: string): string {
  return String(v || '').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 80) || 'product';
}

function safeName(name: unknown): string {
  return String(name || 'file').replace(/["\\\r\n]/g, '_').slice(0, 200) || 'file';
}

function inlineSafe(type: string): boolean {
  return /^(image\/(png|jpe?g|gif|webp|bmp|avif)|video\/|audio\/|application\/pdf$)/i.test(type);
}

function fileHeaders(type: string, name: string, download: boolean): Headers {
  const headers = new Headers();
  headers.set('Content-Type', type);
  headers.set('Cache-Control', 'private, max-age=31536000, immutable');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Accept-Ranges', 'bytes');
  const disposition = download || !inlineSafe(type) ? 'attachment' : 'inline';
  headers.set('Content-Disposition', `${disposition}; filename="${safeName(name)}"`);
  return headers;
}

export function registerProductLineAttachmentRoutes(app: Hono<{ Bindings: Bindings }>): void {
  app.get('/api/product-line/products/:id/attachments', async (c) => {
    try { await requireAttachmentRead(c); } catch (e) { return adminScopeError(c, e); }
    try {
      return c.json({ attachments: await listProductAttachments(c.req.param('id') ?? '') });
    } catch (e: any) { return writeError(c, e); }
  });

  app.post('/api/product-line/products/:id/attachments', async (c) => {
    try { await requireAttachmentWrite(c); } catch (e) { return adminScopeError(c, e); }
    if (!c.env.ENQUIRY_FILES) return c.json({ error: 'File storage is not configured' }, 501);
    let form: FormData;
    try { form = await c.req.formData(); } catch {
      return c.json({ error: 'Expected multipart/form-data with a file' }, 400);
    }
    const file = form.get('file');
    if (!(file instanceof File)) return c.json({ error: 'file field required' }, 400);
    if (file.size <= 0) return c.json({ error: 'Empty file' }, 400);
    if (file.size > MAX_BYTES) return c.json({ error: 'File too large (max 25MB)' }, 413);
    const productId = c.req.param('id') ?? '';
    const specKey = String(form.get('specKey') ?? '');
    const specValue = String(form.get('specValue') ?? '');
    const role = String(form.get('role') ?? '');
    const roleLabel = String(form.get('roleLabel') ?? '');
    const title = String(form.get('title') ?? '');
    try { await assertAttachmentScope(productId, specKey, specValue); } catch (e: any) { return writeError(c, e); }
    const mime = String(file.type || 'application/octet-stream').slice(0, 120);
    const ext = (file.name.split('.').pop() || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8);
    const key = `${PREFIX}${safePid(productId)}/${crypto.randomUUID()}${ext ? `.${ext}` : ''}`;
    const bytes = await file.arrayBuffer();
    try {
      await c.env.ENQUIRY_FILES.put(key, bytes, {
        httpMetadata: { contentType: mime },
        customMetadata: { name: safeName(file.name), mime },
      });
      const head = await c.env.ENQUIRY_FILES.head(key);
      if (!head || Number(head.size) !== bytes.byteLength) throw new Error('File storage verification failed — retry');
    } catch (e: any) {
      try { await c.env.ENQUIRY_FILES.delete(key); } catch { /* best-effort */ }
      return c.json({ error: String(e?.message ?? 'upload failed').slice(0, 300) }, 500);
    }
    try {
      const attachment = await createUploadAttachment({
        productId, specKey, specValue, role, roleLabel, title,
        fileName: file.name, mime, size: file.size, storageKey: key, createdBy: await actor(c),
      });
      notifyLive(c, { type: LiveEvent.ProductLine });
      return c.json({ attachment }, 201);
    } catch (e: any) {
      try { await c.env.ENQUIRY_FILES.delete(key); } catch { /* best-effort */ }
      return writeError(c, e);
    }
  });

  app.post('/api/product-line/products/:id/attachments/link', async (c) => {
    try { await requireAttachmentWrite(c); } catch (e) { return adminScopeError(c, e); }
    try {
      const body = await readBody(c);
      const attachment = await createLinkAttachment({
        productId: c.req.param('id') ?? '',
        specKey: body?.specKey,
        specValue: body?.specValue,
        role: body?.role,
        roleLabel: body?.roleLabel,
        title: body?.title,
        url: body?.url,
        createdBy: await actor(c),
      });
      notifyLive(c, { type: LiveEvent.ProductLine });
      return c.json({ attachment }, 201);
    } catch (e: any) { return writeError(c, e); }
  });

  app.patch('/api/product-line/attachments/:id', async (c) => {
    try { await requireAttachmentWrite(c); } catch (e) { return adminScopeError(c, e); }
    try {
      const body = await readBody(c);
      const attachment = await updateAttachmentRole(c.req.param('id') ?? '', body?.role, body?.roleLabel);
      notifyLive(c, { type: LiveEvent.ProductLine });
      return c.json({ attachment });
    } catch (e: any) { return writeError(c, e); }
  });

  app.delete('/api/product-line/attachments/:id', async (c) => {
    try { await requireAttachmentWrite(c); } catch (e) { return adminScopeError(c, e); }
    try {
      const id = c.req.param('id') ?? '';
      const row = await getAttachmentRaw(id);
      if (!row) return c.json({ error: 'Attachment not found' }, 404);
      if (row.storageKey && c.env.ENQUIRY_FILES) {
        try { await c.env.ENQUIRY_FILES.delete(String(row.storageKey)); } catch { /* row delete still proceeds */ }
      }
      await deleteAttachmentRow(id);
      notifyLive(c, { type: LiveEvent.ProductLine });
      return c.json({ ok: true });
    } catch (e: any) { return writeError(c, e); }
  });

  app.get('/api/product-line/attachments/:id/file', async (c) => {
    try { await requireAttachmentRead(c); } catch (e) { return adminScopeError(c, e); }
    if (!c.env.ENQUIRY_FILES) return c.json({ error: 'File storage is not configured' }, 501);
    const row = await getAttachmentRaw(c.req.param('id') ?? '');
    if (!row?.storageKey) return c.json({ error: 'File not found' }, 404);
    const key = String(row.storageKey);
    const rangeHeader = c.req.header('range');
    let obj: any = null;
    try {
      obj = await c.env.ENQUIRY_FILES.get(key, rangeHeader ? { range: c.req.raw.headers } : undefined);
    } catch {
      return c.json({ error: 'File read failed — retry' }, 500);
    }
    if (!obj) return c.json({ error: 'File not found' }, 404);
    const type = String(row.mime || obj.httpMetadata?.contentType || 'application/octet-stream');
    const headers = fileHeaders(type, row.fileName || key, c.req.query('download') === '1');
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
  });
}
