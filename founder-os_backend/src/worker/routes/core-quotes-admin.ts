// ─────────────────────────────────────────────────────────────────────────────
// routes/core-quotes-admin.ts — Sales → Quotation, fixed paths (registered
// BEFORE routes/core-quotes.ts so `/:id` never swallows them).
//   GET  /api/core-quotes/template            any quote viewer (?org=<code>)
//   PUT  /api/core-quotes/template            sales-head / root (?org=<code>)
//   GET  /api/core-quotes/ready               Quick Capture "Ready to quote"
//   GET  /api/core-quotes/prefill/:enquiryId  per-item prefill (no vendor/markup)
// ─────────────────────────────────────────────────────────────────────────────
import type { Hono } from 'hono';
import { createEnquiryStore, notifyLive, type Bindings } from '../context';
import { getViewer } from '../viewer';
import { readBody, writeError } from '../http';
import { managerOr403, viewerOr403, viewerReadOr403 } from './core-quote-access';
import { getTemplate, saveTemplate } from '../../modules/core-quote/admin';
import { prefillFor, readyEnquiries } from '../../modules/core-quote/service';
import { quoteClientDefaults } from '../../modules/core-quote/client-defaults';
import { QUOTE_LIVE_EVENT } from '../../modules/core-quote/scopes';
import { resolvePlatformActorName } from '../../shared/employee-name-store';
import { eligibleDelegates } from '../../modules/core-quote/delegation-resolve';
import { countDelegatedToMe, getQuoteDelegationView } from '../../modules/core-quote/delegation-store';
import { escalateQuote } from '../../modules/core-quote/delegation';
import { getQuote } from '../../modules/core-quote/store';

export function registerCoreQuoteAdminRoutes(app: Hono<{ Bindings: Bindings }>): void {
  app.get('/api/core-quotes/template', async (c) => {
    try { await viewerOr403(c); return c.json({ template: await getTemplate(String(c.req.query('org') ?? '')) }); } catch (e) { return writeError(c, e, 'template failed'); }
  });
  app.put('/api/core-quotes/template', async (c) => {
    try {
      await managerOr403(c);
      const viewer = await getViewer(c);
      const actor = String(viewer.me?.user?.name || viewer.me?.user?.email || 'Sales head');
      const template = await saveTemplate((await readBody(c))?.template, actor, String(c.req.query('org') ?? ''));
      notifyLive(c, { type: QUOTE_LIVE_EVENT, action: 'template' });
      return c.json({ ok: true, template });
    } catch (e) { return writeError(c, e, 'template save failed'); }
  });
  app.get('/api/core-quotes/ready', async (c) => {
    try {
      await viewerOr403(c);
      return c.json({ enquiries: await readyEnquiries(await createEnquiryStore(c.env).listEnquiries()) });
    } catch (e) { return writeError(c, e, 'ready list failed'); }
  });
  app.get('/api/core-quotes/prefill/:enquiryId', async (c) => {
    try {
      await viewerOr403(c);
      const e = await createEnquiryStore(c.env).getEnquiry(c.req.param('enquiryId'));
      if (!e) return c.json({ error: 'enquiry not found' }, 404);
      return c.json(await prefillFor(e, c.env.DB));
    } catch (e) { return writeError(c, e, 'prefill failed'); }
  });
  app.get('/api/core-quotes/delegates', async (c) => {
    try {
      const viewer = await viewerReadOr403(c);
      const delegates = await eligibleDelegates(c.env.DB, String(viewer.me?.user?.id ?? ''));
      return c.json({ delegates });
    } catch (e) { return writeError(c, e, 'delegates failed'); }
  });
  app.get('/api/core-quotes/delegated-to-me/count', async (c) => {
    try {
      const viewer = await viewerReadOr403(c);
      const count = await countDelegatedToMe(c.env.DB, String(viewer.me?.user?.id ?? ''));
      return c.json({ count });
    } catch (e) { return writeError(c, e, 'delegated count failed'); }
  });
  app.get('/api/core-quotes/:id/delegation', async (c) => {
    try {
      await viewerReadOr403(c);
      const quote = await getQuote(c.env.DB, c.req.param('id'));
      if (!quote) return c.json({ error: 'quotation not found' }, 404);
      return c.json(await getQuoteDelegationView(c.env.DB, quote.id));
    } catch (e) { return writeError(c, e, 'delegation failed'); }
  });
  app.post('/api/core-quotes/:id/escalate', async (c) => {
    try {
      const viewer = await viewerReadOr403(c);
      const body = await readBody(c);
      const actor = {
        userId: String(viewer.me?.user?.id ?? ''),
        name: await resolvePlatformActorName(viewer.me!.user),
      };
      const delegation = await escalateQuote(c.env.DB, {
        quoteId: c.req.param('id'), userId: body?.userId, memberId: body?.memberId, remark: body?.remark,
        expectedVersion: body?.expectedVersion,
      }, actor);
      notifyLive(c, { type: QUOTE_LIVE_EVENT, action: 'escalated', id: c.req.param('id') });
      return c.json({ ok: true, delegation });
    } catch (e) { return writeError(c, e, 'escalation failed'); }
  });
  app.get('/api/core-quotes/client-defaults/:customerId', async (c) => {
    try {
      await viewerOr403(c);
      const customerId = c.req.param('customerId');
      const defaults = await quoteClientDefaults(c.env.DB, customerId, String(c.req.query('unitId') ?? ''));
      if (!defaults) return c.json({ error: 'client not found' }, 404);
      const units: any = await c.env.DB.prepare(
        `SELECT id, name, district, state, region FROM "CustomerUnit" WHERE customerId = ? ORDER BY name COLLATE NOCASE, id`,
      ).bind(customerId).all().catch(() => ({ results: [] }));
      return c.json({ ...defaults, units: units?.results ?? [] });
    } catch (e) { return writeError(c, e, 'client defaults failed'); }
  });
}
