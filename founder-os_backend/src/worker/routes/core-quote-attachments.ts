// ─────────────────────────────────────────────────────────────────────────────
// routes/core-quote-attachments.ts — quote-level documents (customer PO, specs).
// Metadata in core_quote_attachment, bytes in CHAT_FILES KV. On Accept the
// files carry over to the sales order (SoAttachment).
// ─────────────────────────────────────────────────────────────────────────────
import type { Hono } from 'hono';
import { notifyLive, MAX_ATTACHMENT_BYTES, type Bindings } from '../context';
import { writeError } from '../http';
import { getQuote, listAttachments } from '../../modules/core-quote/store';
import { canEditQuote } from '../../modules/core-quote/pure';
import { QUOTE_LIVE_EVENT } from '../../modules/core-quote/scopes';
import {
  createQuoteAttachment, deleteQuoteAttachment, findQuoteAttachment, listQuoteAttachments,
} from '../../modules/core-quote/attachments';
import { actorOr403 } from './core-quotes';

function allowedMime(mime: string, name: string): boolean {
  if (mime === 'application/pdf' || mime.startsWith('image/')) return true;
  return /\.(pdf|png|jpe?g|webp|gif)$/i.test(name);
}

export function registerCoreQuoteAttachmentRoutes(app: Hono<{ Bindings: Bindings }>): void {
  app.get('/api/core-quotes/:id/attachments', async (c) => {
    try {
      await actorOr403(c);
      return c.json({ attachments: await listQuoteAttachments(c.req.param('id')) });
    } catch (e) { return writeError(c, e, 'attachments failed'); }
  });

  app.post('/api/core-quotes/:id/attachments', async (c) => {
    try {
      const actor = await actorOr403(c);
      if (!c.env.CHAT_FILES) return c.json({ error: 'File storage is not configured' }, 501);
      const quote = await getQuote(c.env.DB, c.req.param('id'));
      if (!quote) return c.json({ error: 'Quotation not found' }, 404);
      if (!canEditQuote(quote.status)) return c.json({ error: 'A closed quotation can no longer be edited' }, 409);
      let form: FormData;
      try { form = await c.req.formData(); } catch { return c.json({ error: 'Expected multipart/form-data' }, 400); }
      const file = form.get('file');
      const kind = String(form.get('kind') || 'other').trim().toLowerCase().slice(0, 32) || 'other';
      if (!(file instanceof File)) return c.json({ error: 'file field required' }, 400);
      if (file.size <= 0) return c.json({ error: 'Empty file' }, 400);
      if (file.size > MAX_ATTACHMENT_BYTES) return c.json({ error: 'File too large (max 20MB)' }, 413);
      const mime = file.type || 'application/octet-stream';
      if (!allowedMime(mime, file.name)) return c.json({ error: 'Only PDF and image files can be attached' }, 400);
      const ext = (file.name.split('.').pop() || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8);
      const key = `quote/${quote.id}/${crypto.randomUUID()}${ext ? `.${ext}` : ''}`;
      await c.env.CHAT_FILES.put(key, await file.arrayBuffer(), {
        metadata: { name: file.name, type: mime, quote: quote.id },
      });
      const row = await createQuoteAttachment({
        quoteId: quote.id, name: file.name, mime, size: file.size, kvKey: key, kind, createdBy: actor,
      });
      notifyLive(c, { type: QUOTE_LIVE_EVENT, action: 'attachments', id: quote.id });
      return c.json({ ok: true, attachment: row }, 201);
    } catch (e) { return writeError(c, e, 'attachment upload failed'); }
  });

  app.get('/api/core-quotes/files/:id', async (c) => {
    if (!c.env.CHAT_FILES) return c.json({ error: 'File storage is not configured' }, 501);
    const row = await findQuoteAttachment(c.req.param('id') ?? '');
    if (!row?.kvKey) return c.json({ error: 'Attachment not found' }, 404);
    const obj = await c.env.CHAT_FILES.getWithMetadata(row.kvKey, 'arrayBuffer');
    if (obj.value === null) return c.json({ error: 'File not found' }, 404);
    const meta = (obj.metadata || {}) as { name?: string; type?: string };
    const type = String(row.mime || meta.type || 'application/octet-stream');
    const name = String(row.name || meta.name || 'file');
    const headers = new Headers();
    headers.set('Content-Type', type);
    headers.set('Cache-Control', 'public, max-age=31536000, immutable');
    if (String(c.req.query('download') || '') === '1' || !/^image\/|^application\/pdf$/.test(type)) {
      headers.set('Content-Disposition', `attachment; filename="${name.replace(/["\\]/g, '')}"`);
    }
    return new Response(obj.value, { headers });
  });

  app.delete('/api/core-quotes/attachments/:id', async (c) => {
    try {
      await actorOr403(c);
      const row = await findQuoteAttachment(c.req.param('id') ?? '');
      if (!row) return c.json({ error: 'Attachment not found' }, 404);
      const quote = await getQuote(c.env.DB, row.quoteId);
      if (!quote) return c.json({ error: 'Quotation not found' }, 404);
      if (!canEditQuote(quote.status)) return c.json({ error: 'A closed quotation can no longer be edited' }, 409);
      try { if (c.env.CHAT_FILES && row.kvKey) await c.env.CHAT_FILES.delete(row.kvKey); } catch { /* best effort */ }
      await deleteQuoteAttachment(row.id);
      notifyLive(c, { type: QUOTE_LIVE_EVENT, action: 'attachments', id: quote.id });
      return c.json({ ok: true, attachments: await listAttachments(quote.id) });
    } catch (e) { return writeError(c, e, 'attachment delete failed'); }
  });
}
