// ─────────────────────────────────────────────────────────────────────────────
// routes/order-sheets.ts — rendered Product Order Sheets (preview + PDF HTML).
// Worker-only (Express is frozen — no Express mirror).
//
// Read gate: approved Sales workspace users + Product Line readers/writers
// (management/procurement) + Digital Marketing (template preview). The order
// sheet is preview/print-only — no submissions table.
// ─────────────────────────────────────────────────────────────────────────────
import type { Hono } from 'hono';
import { isApproved, adminScopeError, type Bindings } from '../context';
import { AuthError, ScopeKeys } from '../../modules/auth/types';
import { requireViewer } from '../viewer';
import { writeError } from './product-line-guards';
import { canReadCatalogue } from '../../automations/product-line/capability';
import { getLiveCatalog } from '../../automations/product-line/catalog-live';
import { listProductAttachments } from '../../automations/product-line/attachments';
import { getOrderSheetTemplate } from '../../automations/product-line/order-sheet-template';
import { renderOrderSheet } from '../../automations/product-line/order-sheet-render';

async function requireOrderSheetRead(c: any): Promise<void> {
  const me: any = await requireViewer(c);
  if (me?.isAdmin || me?.isRoot) return;
  if (!isApproved(me)) throw new AuthError('FORBIDDEN', 'Approved access required', 403);
  const scopes: string[] = ((me?.scopes ?? []) as string[]).map((s) => String(s).toLowerCase());
  const sales = scopes.includes(ScopeKeys.SalesHead) || scopes.includes(ScopeKeys.Telecalling) || scopes.includes(ScopeKeys.Sales);
  if (sales || canReadCatalogue(me) || scopes.includes(ScopeKeys.DigitalMarketing)) return;
  throw new AuthError('FORBIDDEN', 'Requires Sales, Product Line or Digital Marketing access', 403);
}

export function registerOrderSheetRoutes(app: Hono<{ Bindings: Bindings }>): void {
  app.get('/api/order-sheets/:productId', async (c) => {
    try { await requireOrderSheetRead(c); } catch (e) { return adminScopeError(c, e); }
    try {
      const productId = String(c.req.param('productId') ?? '');
      const catalog = await getLiveCatalog();
      const product = catalog.products.find((p) => String(p.id) === productId);
      if (!product) return c.json({ error: 'product not found' }, 404);
      const [attachments, tpl] = await Promise.all([listProductAttachments(productId), getOrderSheetTemplate()]);
      const origin = (() => { try { return new URL(c.req.url).origin; } catch { return ''; } })();
      const rendered = renderOrderSheet({
        product, attachments, template: tpl.template,
        type: c.req.query('type') ?? '',
        baseUrl: origin,
      });
      return c.json({
        ...rendered,
        product: { id: String(product.id), key: product.key, label: product.label, category: product.category },
        orderSheetEnabled: product.orderSheetEnabled,
      });
    } catch (e: any) { return writeError(c, e); }
  });
}
