// ─────────────────────────────────────────────────────────────────────────────
// routes/product-line-panels.ts — the Product Line capabilities added when it
// moved inside the Procurement / Management panels (2026-12-16, mig 0245):
//
//   POST   /api/product-line/products/:id/conclude   management: lock/reopen
//   GET    /api/product-line/selling-rates           management (Sales Rate)
//   POST   /api/product-line/selling-rates           management
//   PATCH  /api/product-line/selling-rates/:id       management
//   DELETE /api/product-line/selling-rates/:id       management
//   POST   /api/product-line/selling-rates/import    management (AI paste)
//   GET    /api/product-line/requests                catalogue writers
//   POST   /api/product-line/requests                procurement raises
//   PATCH  /api/product-line/requests/:id            management decides
//   POST   /api/product-line/price-chat              catalogue writers
//
// Kept in its own module so routes/product-line.ts stays inside the 400-line
// budget (registered from there, like product-line-batches).
// ─────────────────────────────────────────────────────────────────────────────
import type { Hono } from 'hono';
import { notifyLive, LiveEvent, type Bindings } from '../context';
import { readBody } from '../http';
import { getViewerMe } from '../viewer';
import { requireCatalogueWrite, requireFullCatalogue, adminScopeError, writeError } from './product-line-guards';
import { actorLabel } from './hr-route-shared';
import { gatewayForRequest } from './ai-shared';

async function actor(c: any): Promise<string> {
  return actorLabel(await getViewerMe(c).catch(() => null)) ?? 'Product team';
}

export function registerProductLinePanelRoutes(app: Hono<{ Bindings: Bindings }>): void {
  // ── Conclude / reopen a product's whole definition (management only) ──
  app.post('/api/product-line/products/:id/conclude', async (c) => {
    try { await requireFullCatalogue(c); } catch (e) { return adminScopeError(c, e); }
    try {
      const body = await readBody(c);
      const { concludeProduct } = await import('../../automations/product-line/update');
      const row = await concludeProduct(String(c.req.param('id') ?? ''), body?.concluded !== false, await actor(c));
      notifyLive(c, { type: LiveEvent.ProductLine });
      return c.json(row);
    } catch (e: any) { return writeError(c, e); }
  });

  // ── Sales Rate (management-authored selling price) ──
  app.get('/api/product-line/selling-rates', async (c) => {
    try { await requireFullCatalogue(c); } catch (e) { return adminScopeError(c, e); }
    try {
      const { listSellingRates } = await import('../../automations/product-line/selling-rates');
      return c.json({ rows: await listSellingRates({ productId: c.req.query('productId') }) });
    } catch (e: any) { return writeError(c, e); }
  });
  app.post('/api/product-line/selling-rates', async (c) => {
    try { await requireFullCatalogue(c); } catch (e) { return adminScopeError(c, e); }
    try {
      const { createSellingRate } = await import('../../automations/product-line/selling-rates');
      const row = await createSellingRate(await readBody(c), await actor(c));
      notifyLive(c, { type: LiveEvent.ProductLine });
      return c.json(row, 201);
    } catch (e: any) { return writeError(c, e); }
  });
  app.patch('/api/product-line/selling-rates/:id', async (c) => {
    try { await requireFullCatalogue(c); } catch (e) { return adminScopeError(c, e); }
    try {
      const { updateSellingRate } = await import('../../automations/product-line/selling-rates');
      const row = await updateSellingRate(String(c.req.param('id') ?? ''), await readBody(c), await actor(c));
      notifyLive(c, { type: LiveEvent.ProductLine });
      return c.json(row);
    } catch (e: any) { return writeError(c, e); }
  });
  app.delete('/api/product-line/selling-rates/:id', async (c) => {
    try { await requireFullCatalogue(c); } catch (e) { return adminScopeError(c, e); }
    try {
      const { deleteSellingRate } = await import('../../automations/product-line/selling-rates');
      const out = await deleteSellingRate(String(c.req.param('id') ?? ''));
      notifyLive(c, { type: LiveEvent.ProductLine });
      return c.json(out);
    } catch (e: any) { return writeError(c, e); }
  });
  app.post('/api/product-line/selling-rates/import', async (c) => {
    try { await requireFullCatalogue(c); } catch (e) { return adminScopeError(c, e); }
    try {
      const body = await readBody(c);
      const { importSellingRates } = await import('../../automations/product-line/selling-rates');
      const out = await importSellingRates(String(body?.json ?? ''), String(body?.label ?? 'Sales Rate paste'), await actor(c));
      notifyLive(c, { type: LiveEvent.ProductLine });
      return c.json(out, 201);
    } catch (e: any) { return writeError(c, e); }
  });

  // ── Change requests (procurement → management) ──
  app.get('/api/product-line/requests', async (c) => {
    try { await requireCatalogueWrite(c); } catch (e) { return adminScopeError(c, e); }
    try {
      const { listPriceRequests } = await import('../../automations/product-line/requests');
      return c.json({ rows: await listPriceRequests(c.req.query('status')) });
    } catch (e: any) { return writeError(c, e); }
  });
  app.post('/api/product-line/requests', async (c) => {
    try { await requireCatalogueWrite(c); } catch (e) { return adminScopeError(c, e); }
    try {
      const { createPriceRequest } = await import('../../automations/product-line/requests');
      const row = await createPriceRequest(await readBody(c), await actor(c));
      notifyLive(c, { type: LiveEvent.ProductLine });
      return c.json(row, 201);
    } catch (e: any) { return writeError(c, e); }
  });
  app.patch('/api/product-line/requests/:id', async (c) => {
    try { await requireFullCatalogue(c); } catch (e) { return adminScopeError(c, e); }
    try {
      const body = await readBody(c);
      const { decidePriceRequest } = await import('../../automations/product-line/requests');
      const row = await decidePriceRequest(String(c.req.param('id') ?? ''), String(body?.status ?? 'open'), String(body?.note ?? ''), await actor(c));
      notifyLive(c, { type: LiveEvent.ProductLine });
      return c.json(row);
    } catch (e: any) { return writeError(c, e); }
  });

  // ── Run-query → final price (dedicated price chat) ──
  app.post('/api/product-line/price-chat', async (c) => {
    try { await requireCatalogueWrite(c); } catch (e) { return adminScopeError(c, e); }
    try {
      const body = await readBody(c);
      const kind = body?.kind === 'selling' ? 'selling' : 'vendor';
      const messages = Array.isArray(body?.messages) ? body.messages : [];
      if (!messages.length) return c.json({ error: 'messages[] required' }, 400);
      const { getLiveCatalog } = await import('../../automations/product-line/catalog-live');
      const { catalogueContext, priceChatPrompt, parsePriceChatReply } = await import('../../automations/product-line/price-chat');
      const catalog = await getLiveCatalog().catch(() => ({ categories: [], products: [] as any[] }));
      const gw = await gatewayForRequest(c);
      const out = await gw.complete({
        messages: [
          { role: 'system', content: priceChatPrompt(kind, catalogueContext(catalog.products as any)) },
          ...messages.slice(0, 20).map((m: any) => ({ role: m?.role === 'assistant' ? 'assistant' : 'user', content: String(m?.content ?? '').slice(0, 4000) })),
        ],
        json: true,
        temperature: 0.1,
      });
      return c.json(parsePriceChatReply(out.content));
    } catch (e: any) {
      const status = typeof e?.status === 'number' ? e.status : 500;
      return c.json({ error: String(e?.message ?? 'price chat failed').slice(0, 300) }, status as any);
    }
  });
}