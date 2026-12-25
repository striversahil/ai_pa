// ─────────────────────────────────────────────────────────────────────────────
// routes/digital-marketing-product-database.ts — Digital Marketing
// Product Database tab read surface (catalogue + type choices + media counts).
// Product media itself is managed through the shared attachment routes
// (routes/product-line-attachments.ts) with `requireAttachmentWrite`.
// ─────────────────────────────────────────────────────────────────────────────
import type { Hono } from 'hono';
import type { Bindings } from '../context';
import { requireDigitalMarketing } from './digital-marketing-guards';
import { adminScopeError, writeError } from './product-line-guards';
import { getDmProductDatabase } from '../../automations/digital-marketing/product-database';

export function registerDigitalMarketingProductDatabaseRoutes(app: Hono<{ Bindings: Bindings }>): void {
  app.get('/api/digital-marketing/product-database', async (c) => {
    try { await requireDigitalMarketing(c); } catch (e) { return adminScopeError(c, e); }
    try { return c.json(await getDmProductDatabase()); } catch (e: any) { return writeError(c, e); }
  });
}
