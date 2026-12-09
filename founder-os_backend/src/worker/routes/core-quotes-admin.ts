// ─────────────────────────────────────────────────────────────────────────────
// routes/core-quotes-admin.ts — Sales → Quotation, fixed paths (registered
// BEFORE routes/core-quotes.ts so `/:id` never swallows them).
//   GET  /api/core-quotes/template            any quote viewer (agents inherit it)
//   PUT  /api/core-quotes/template            sales-head / root
//   GET  /api/core-quotes/numbering           sales-head / root
//   PUT  /api/core-quotes/numbering           sales-head / root   {next}
//   POST /api/core-quotes/numbering/rebase    sales-head / root   {start}
//   GET  /api/core-quotes/ready               Quick Capture "Ready to quote"
//   GET  /api/core-quotes/prefill/:enquiryId  per-item prefill (no vendor/markup)
//   GET  /api/core-quotes/zoho/:estimateId    Zoho-sent quotation lines (read-only)
// ─────────────────────────────────────────────────────────────────────────────
import type { Hono } from 'hono';
import { createEnquiryStore, notifyLive, type Bindings } from '../context';
import { getViewer } from '../viewer';
import { readBody, writeError } from '../http';
import { requireSalesManager } from './sales-access';
import { getTemplate, numberingState, rebaseQuoteNos, saveTemplate, setNextQuoteNo } from '../../modules/core-quote/admin';
import { prefillFor, readyEnquiries } from '../../modules/core-quote/service';
import { canUseQuotes, QUOTE_LIVE_EVENT } from '../../modules/core-quote/scopes';
import { estimateItems } from '../../modules/client-link/estimate-items';

type Ctx = any;
const viewerOr403 = async (c: Ctx) => {
  const viewer = await getViewer(c);
  if (!viewer.me) throw Object.assign(new Error('Authentication required'), { status: 401 });
  if (!canUseQuotes(viewer)) throw Object.assign(new Error('sales access required'), { status: 403 });
  return viewer;
};
const managerOr403 = async (c: Ctx) => {
  if (!(await requireSalesManager(c))) throw Object.assign(new Error('sales-head or root only'), { status: 403 });
};

export function registerCoreQuoteAdminRoutes(app: Hono<{ Bindings: Bindings }>): void {
  app.get('/api/core-quotes/template', async (c) => {
    try { await viewerOr403(c); return c.json({ template: await getTemplate() }); } catch (e) { return writeError(c, e, 'template failed'); }
  });
  app.put('/api/core-quotes/template', async (c) => {
    try {
      await managerOr403(c);
      const viewer = await getViewer(c);
      const template = await saveTemplate((await readBody(c))?.template, String(viewer.me?.user?.name || viewer.me?.user?.email || 'Sales head'));
      notifyLive(c, { type: QUOTE_LIVE_EVENT, action: 'template' });
      return c.json({ ok: true, template });
    } catch (e) { return writeError(c, e, 'template save failed'); }
  });
  app.get('/api/core-quotes/numbering', async (c) => {
    try { await managerOr403(c); return c.json(await numberingState()); } catch (e) { return writeError(c, e, 'numbering failed'); }
  });
  app.put('/api/core-quotes/numbering', async (c) => {
    try {
      await managerOr403(c);
      const r = await setNextQuoteNo((await readBody(c))?.next);
      notifyLive(c, { type: QUOTE_LIVE_EVENT, action: 'numbering' });
      return c.json({ ok: true, ...r });
    } catch (e: any) { return e?.used ? c.json({ error: e.message, used: e.used }, 409) : writeError(c, e, 'numbering failed'); }
  });
  app.post('/api/core-quotes/numbering/rebase', async (c) => {
    try {
      await managerOr403(c);
      const r = await rebaseQuoteNos((await readBody(c))?.start);
      notifyLive(c, { type: QUOTE_LIVE_EVENT, action: 'renumbered' });
      return c.json({ ok: true, ...r });
    } catch (e) { return writeError(c, e, 'rebase failed'); }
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
      return c.json(await prefillFor(e));
    } catch (e) { return writeError(c, e, 'prefill failed'); }
  });
  app.get('/api/core-quotes/zoho/:estimateId', async (c) => {
    try {
      await viewerOr403(c);
      return c.json({ detail: await estimateItems(c.env.DB, c.req.param('estimateId')) });
    } catch (e) { return writeError(c, e, 'zoho items failed'); }
  });
}
