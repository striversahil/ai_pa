// ─────────────────────────────────────────────────────────────────────────────
// routes/core-quote-template-assets.ts — letterhead/header/footer/logo/
// signature image uploads for the quotation template builder.
//
// Bytes live in CHAT_FILES under an unguessable `quote-template/<uuid>.<ext>`
// key; template JSON stores only the URL. Uploads are sales-head/root only and
// the read endpoint is quote-viewer only (a signature is not public artwork).
// ─────────────────────────────────────────────────────────────────────────────
import type { Hono } from 'hono';
import type { Bindings } from '../context';
import { writeError } from '../http';
import { managerOr403, viewerOr403 } from './core-quote-access';
import { MAX_TEMPLATE_ASSET_BYTES, detectTemplateImage, templateAssetKey } from '../../shared/quote-template-asset';

const TYPE_BY_EXT: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', bmp: 'image/bmp' };
const KEY_RE = /^[a-z0-9-]+\.(png|jpe?g|bmp)$/;

export function registerCoreQuoteTemplateAssetRoutes(app: Hono<{ Bindings: Bindings }>): void {
  app.post('/api/core-quotes/template/assets', async (c) => {
    try {
      if (!c.env.CHAT_FILES) return c.json({ error: 'File storage is not configured' }, 501);
      await managerOr403(c);
      let form: FormData;
      try { form = await c.req.formData(); } catch { return c.json({ error: 'Expected multipart/form-data' }, 400); }
      const file = form.get('file');
      if (!(file instanceof File)) return c.json({ error: 'file field required' }, 400);
      if (file.size <= 0) return c.json({ error: 'Empty file' }, 400);
      if (file.size > MAX_TEMPLATE_ASSET_BYTES) return c.json({ error: 'Image too large (max 1 MB)' }, 413);
      const bytes = new Uint8Array(await file.arrayBuffer());
      const ext = detectTemplateImage(bytes);
      if (!ext) return c.json({ error: 'Only PNG, JPEG or BMP images are allowed' }, 400);
      const declared = String(file.type || '').toLowerCase();
      if (declared && !/^image\/(png|jpe?g|bmp|x-bmp)$/.test(declared)) {
        return c.json({ error: 'Only PNG, JPEG or BMP images are allowed' }, 400);
      }
      const key = templateAssetKey(ext);
      const type = TYPE_BY_EXT[ext];
      await c.env.CHAT_FILES.put(key, bytes, { metadata: { name: file.name, type, kind: 'quote-template' } });
      const stored = await c.env.CHAT_FILES.get(key, 'arrayBuffer');
      if (stored === null) return c.json({ error: 'Upload could not be verified' }, 500);
      return c.json({ ok: true, url: `/api/core-quotes/template/assets/${key.split('/').pop()}`, name: file.name, size: file.size, type }, 201);
    } catch (e) { return writeError(c, e, 'template image upload failed'); }
  });

  app.get('/api/core-quotes/template/assets/:key', async (c) => {
    try {
      if (!c.env.CHAT_FILES) return c.json({ error: 'File storage is not configured' }, 501);
      await viewerOr403(c);
      const key = String(c.req.param('key') || '');
      if (!KEY_RE.test(key)) return c.json({ error: 'Not found' }, 404);
      const obj = await c.env.CHAT_FILES.getWithMetadata(`quote-template/${key}`, 'arrayBuffer');
      if (obj.value === null) return c.json({ error: 'Not found' }, 404);
      const ext = key.split('.').pop()!.toLowerCase();
      const headers = new Headers();
      headers.set('Content-Type', String((obj.metadata as any)?.type || TYPE_BY_EXT[ext] || 'application/octet-stream'));
      headers.set('Cache-Control', 'private, max-age=31536000, immutable');
      headers.set('X-Content-Type-Options', 'nosniff');
      headers.set('Content-Disposition', 'inline');
      return new Response(obj.value, { headers });
    } catch (e) { return writeError(c, e, 'template image failed'); }
  });
}