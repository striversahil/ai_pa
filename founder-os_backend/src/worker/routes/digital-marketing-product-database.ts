// ─────────────────────────────────────────────────────────────────────────────
// routes/digital-marketing-product-database.ts — Digital Marketing
// Product Database tab read surface (catalogue + type choices + media counts)
// and the editable base Order Sheet template (HTML/CSS + placeholders).
// Product media itself is managed through the shared attachment routes
// (routes/product-line-attachments.ts) with `requireAttachmentWrite`.
// ─────────────────────────────────────────────────────────────────────────────
import type { Hono } from 'hono';
import { notifyLive, LiveEvent, type Bindings } from '../context';
import { readBody } from '../http';
import { getViewerMe } from '../viewer';
import { requireDigitalMarketing } from './digital-marketing-guards';
import { adminScopeError, writeError } from './product-line-guards';
import { getDmProductDatabase } from '../../automations/digital-marketing/product-database';
import {
  getOrderSheetTemplate,
  saveOrderSheetTemplate,
  resetOrderSheetTemplate,
  cleanOrderSheetTemplate,
} from '../../automations/product-line/order-sheet-template';
import { getLiveCatalog } from '../../automations/product-line/catalog-live';
import { listProductAttachments } from '../../automations/product-line/attachments';
import { renderOrderSheet } from '../../automations/product-line/order-sheet-render';

async function actorName(c: any): Promise<string> {
  const me: any = await getViewerMe(c).catch(() => null);
  return String(me?.user?.name ?? me?.user?.email ?? 'Digital Marketing');
}

export function registerDigitalMarketingProductDatabaseRoutes(app: Hono<{ Bindings: Bindings }>): void {
  app.get('/api/digital-marketing/product-database', async (c) => {
    try { await requireDigitalMarketing(c); } catch (e) { return adminScopeError(c, e); }
    try { return c.json(await getDmProductDatabase()); } catch (e: any) { return writeError(c, e); }
  });

  app.get('/api/digital-marketing/product-database/order-sheet-template', async (c) => {
    try { await requireDigitalMarketing(c); } catch (e) { return adminScopeError(c, e); }
    try { return c.json(await getOrderSheetTemplate()); } catch (e: any) { return writeError(c, e); }
  });

  app.put('/api/digital-marketing/product-database/order-sheet-template', async (c) => {
    try { await requireDigitalMarketing(c); } catch (e) { return adminScopeError(c, e); }
    try {
      const body = await readBody(c);
      const out = await saveOrderSheetTemplate(body?.template, await actorName(c));
      notifyLive(c, { type: LiveEvent.ProductLine });
      return c.json(out);
    } catch (e: any) { return writeError(c, e); }
  });

  app.delete('/api/digital-marketing/product-database/order-sheet-template', async (c) => {
    try { await requireDigitalMarketing(c); } catch (e) { return adminScopeError(c, e); }
    try {
      const out = await resetOrderSheetTemplate(await actorName(c));
      notifyLive(c, { type: LiveEvent.ProductLine });
      return c.json(out);
    } catch (e: any) { return writeError(c, e); }
  });

  app.patch('/api/digital-marketing/product-database/products/:id/order-sheet', async (c) => {
    try { await requireDigitalMarketing(c); } catch (e) { return adminScopeError(c, e); }
    try {
      const body = await readBody(c);
      const raw = body?.orderSheetEnabled ?? body?.enabled;
      const enabled = raw === true || raw === 1;
      const { updateProduct } = await import('../../automations/product-line/update');
      const row = await updateProduct(c.req.param('id') ?? '', { orderSheetEnabled: enabled }, 'full');
      notifyLive(c, { type: LiveEvent.ProductLine });
      return c.json({ ok: true, orderSheetEnabled: !!row?.orderSheetEnabled });
    } catch (e: any) { return writeError(c, e); }
  });

  app.post('/api/digital-marketing/product-database/order-sheet-template/preview', async (c) => {
    try { await requireDigitalMarketing(c); } catch (e) { return adminScopeError(c, e); }
    try {
      const body = await readBody(c);
      const catalog = await getLiveCatalog();
      const productId = String(body?.productId ?? '');
      const product = catalog.products.find((p) => String(p.id) === productId) ?? catalog.products[0];
      if (!product) return c.json({ error: 'no products in catalogue' }, 404);
      const saved = await getOrderSheetTemplate();
      const draft = cleanOrderSheetTemplate(body?.template);
      const template = draft || saved.template;
      const attachments = await listProductAttachments(String(product.id));
      const origin = (() => { try { return new URL(c.req.url).origin; } catch { return ''; } })();
      const rendered = renderOrderSheet({
        product, attachments, template, type: String(body?.type ?? ''), baseUrl: origin,
      });
      return c.json({ ...rendered, productId: String(product.id) });
    } catch (e: any) { return writeError(c, e); }
  });
}
