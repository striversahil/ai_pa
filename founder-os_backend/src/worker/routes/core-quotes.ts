// ─────────────────────────────────────────────────────────────────────────────
// routes/core-quotes.ts — Sales → Quotation (mig 0222, Qutation_Plan.md §5).
// Audience: root/admin or the `telecalling` scope (modules/core-quote/scopes).
//   GET   /api/core-quotes                 paged list (?status=a,b&region=&org=&q=&from=&to=&page=&limit=)
//   POST  /api/core-quotes                 create from a Quick Capture enquiry {enquiryId, items?}
//   GET   /api/core-quotes/:id             quotation + items + notes + template
//   PATCH /api/core-quotes/:id             header + individual items (until the client answers)
//   POST  /api/core-quotes/:id/comments    daily note
//   POST  /api/core-quotes/:id/(issue|send|accept|decline)
// Accept creates ONE local unscheduled Sales Order (idempotent) and broadcasts
// `crm` too, so the dispatch floor's Unscheduled tab shows it live.
// ─────────────────────────────────────────────────────────────────────────────
import type { Hono } from 'hono';
import { background, createEnquiryStore, notifyLive, LiveEvent, type Bindings } from '../context';
import { getViewer } from '../viewer';
import { readBody, writeError } from '../http';
import { parsePageQuery } from '../../shared/paging';
import { loadLabelResolver, resolvePlatformActorName } from '../../shared/employee-name-store';
import { listQuotes, listQuotesForExport } from '../../modules/core-quote/store';
import { quoteNeighbors } from '../../modules/core-quote/neighbors';
import type { ListFilters } from '../../modules/core-quote/query';
import { listQuoteAudit } from '../../modules/core-quote/audit';
import { getQuote } from '../../modules/core-quote/store';
import { addNote, createFromEnquiry, patchQuote, quoteDetail, transitionQuote } from '../../modules/core-quote/service';
import { enquiryUpdate } from '../../modules/enquiries/routes-parts/io';
import { revisionIncomplete } from '../../modules/enquiries/update';
import { cloneQuote } from '../../modules/core-quote/clone';
import { analyzeQuoteIfNeeded } from '../../modules/core-quote/analysis';
import { parseAnalysisFilters } from '../../modules/core-quote/analysis-pure';
import { campaignAccess } from '../../modules/campaigns/access';
import { canUseQuotes, QUOTE_LIVE_EVENT } from '../../modules/core-quote/scopes';
import { viewerReadOr403 } from './core-quote-access';
import { QUOTE_STATUSES } from '../../modules/core-quote/types';
import type { QuoteAction } from '../../modules/core-quote/pure';

/** Signed-in quote user → their active platform name (HR display name →
 *  auth displayName → auth name), never the raw roster/Google fallback. */
export async function actorOr403(c: any): Promise<string> {
  const viewer = await getViewer(c);
  if (!viewer.me) throw Object.assign(new Error('Authentication required'), { status: 401 });
  if (!canUseQuotes(viewer)) throw Object.assign(new Error('sales access required'), { status: 403 });
  return resolvePlatformActorName(viewer.me.user);
}

/** Team lead (roster row via campaign access), sales-head, root/admin only. */
export async function canCopyQuoteAnalysis(c: any): Promise<boolean> {
  const viewer = await getViewer(c).catch(() => null);
  const me: any = viewer?.me;
  if (!me) return false;
  if (me.isAdmin || me.isRoot) return true;
  const scopes: string[] = me.scopes ?? [];
  const roles: string[] = me.roles ?? [];
  if (scopes.includes('sales-head') || roles.includes('sales-head')) return true;
  const access = await campaignAccess(me).catch(() => null);
  return !!access?.canView && !access.manageAll;
}

/** Map stored legacy names to the active platform display name on read. */
async function nameFixer(): Promise<(label: unknown) => string> {
  try { return await loadLabelResolver(); } catch { return (label) => String(label ?? ''); }
}

function presentQuote<T extends { createdBy?: string; issuedBy?: string }>(q: T, fix: (label: unknown) => string): T {
  return {
    ...q,
    ...(q.createdBy !== undefined ? { createdBy: fix(q.createdBy) } : {}),
    ...(q.issuedBy !== undefined ? { issuedBy: fix(q.issuedBy) } : {}),
  } as T;
}

function presentDetail(detail: any, fix: (label: unknown) => string) {
  return {
    ...detail,
    quote: detail?.quote ? presentQuote(detail.quote, fix) : detail?.quote,
    comments: Array.isArray(detail?.comments)
      ? detail.comments.map((cm: any) => ({ ...cm, author: fix(cm.author) }))
      : detail?.comments,
  };
}

const ACTIONS: QuoteAction[] = ['issue', 'send', 'accept', 'decline'];
/** An optional inclusive IST day window (?from=YYYY-MM-DD&to=YYYY-MM-DD). */
const day = (raw: string | undefined): string => {
  const v = String(raw ?? '').trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '';
};
const num = (raw: string | undefined): number | undefined => {
  const v = String(raw ?? '').trim();
  if (!v) return undefined;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
};
const flag = (raw: string | undefined): boolean => ['1', 'true', 'yes'].includes(String(raw ?? '').trim().toLowerCase());

/** Parse the shared Quotes-board list filters (list + drawer neighbours). */
function listFilters(c: any, viewerUserId = ''): ListFilters {
  const hasSoRaw = String(c.req.query('hasSo') ?? '').trim().toLowerCase();
  const delegatedToMe = flag(c.req.query('delegatedToMe')) && !!viewerUserId;
  const status = String(c.req.query('status') ?? '').split(',').filter((s) => (QUOTE_STATUSES as readonly string[]).includes(s));
  return {
    status: delegatedToMe ? ['sent'] : status,
    delegatedToUserId: delegatedToMe ? viewerUserId : undefined,
    region: String(c.req.query('region') ?? ''),
    org: String(c.req.query('org') ?? ''),
    segment: String(c.req.query('segment') ?? ''),
    from: day(c.req.query('from')),
    to: day(c.req.query('to')),
    valueMin: num(c.req.query('valueMin')),
    valueMax: num(c.req.query('valueMax')),
    followUpDue: flag(c.req.query('followUpDue')),
    hasSo: hasSoRaw === 'yes' || hasSoRaw === 'no' ? hasSoRaw : '',
    analysis: parseAnalysisFilters(c.req.query('analysis')),
    sort: String(c.req.query('sort') ?? ''),
  };
}

export function registerCoreQuoteRoutes(app: Hono<{ Bindings: Bindings }>): void {
  app.get('/api/core-quotes', async (c) => {
    try {
      const viewer = await viewerReadOr403(c);
      const userId = String(viewer.me?.user?.id ?? '');
      const page = await listQuotes(c.env.DB, parsePageQuery((k) => c.req.query(k)), listFilters(c, userId), userId);
      const fix = await nameFixer();
      return c.json({ ...page, rows: page.rows.map((r) => presentQuote(r, fix)) });
    } catch (e) { return writeError(c, e, 'quotations failed'); }
  });

  // All matching quotes (every page) for Copy Filtered Quotes / Analytics / Prompt.
  app.get('/api/core-quotes/export', async (c) => {
    try {
      await actorOr403(c);
      if (!(await canCopyQuoteAnalysis(c))) return c.json({ error: 'Team lead or sales head only' }, 403);
      const viewer = await getViewer(c);
      const req = parsePageQuery((k) => c.req.query(k));
      const rows = await listQuotesForExport(c.env.DB, listFilters(c, String(viewer.me?.user?.id ?? '')), req.q);
      const fix = await nameFixer();
      return c.json({ rows: rows.map((r) => presentQuote(r, fix)), total: rows.length });
    } catch (e) { return writeError(c, e, 'quote export failed'); }
  });

  app.get('/api/core-quotes/:id/neighbors', async (c) => {
    try {
      const viewer = await viewerReadOr403(c);
      const req = parsePageQuery((k) => c.req.query(k));
      const nav = await quoteNeighbors(c.env.DB, listFilters(c, String(viewer.me?.user?.id ?? '')), req.q, c.req.param('id'));
      return c.json(nav);
    } catch (e) { return writeError(c, e, 'quote neighbours failed'); }
  });

  app.post('/api/core-quotes', async (c) => {
    try {
      const actor = await actorOr403(c);
      const body = await readBody(c);
      const store = createEnquiryStore(c.env);
      const enquiry = await store.getEnquiry(String(body?.enquiryId ?? ''));
      // The local quotation IS the client-facing document (Zoho retired): the
      // enquiry is marked sent in the same transaction, so its status chip can
      // never disagree with the quotation.
      const quote = await createFromEnquiry(c.env.DB, enquiry, body, actor, { rateStatus: 'sent' });
      const enquiryId = String((enquiry as any)?.id ?? quote.enquiryId ?? '');
      notifyLive(c, { type: QUOTE_LIVE_EVENT, action: 'created', id: quote.id });
      notifyLive(c, { type: 'estimates', action: 'quote-created', id: quote.id });
      if (enquiryId) notifyLive(c, { type: LiveEvent.Enquiries, action: 'quoted', id: enquiryId });
      return c.json({ ok: true, quote: presentQuote(quote, await nameFixer()) });
    } catch (e: any) {
      if (e?.quoteId) return c.json({ error: e.message, quoteId: e.quoteId }, 409);
      return writeError(c, e, 'create failed');
    }
  });

  app.get('/api/core-quotes/:id', async (c) => {
    try {
      await viewerReadOr403(c);
      return c.json(presentDetail(await quoteDetail(c.env.DB, c.req.param('id')), await nameFixer()));
    } catch (e) { return writeError(c, e, 'quotation failed'); }
  });

  app.get('/api/core-quotes/:id/audit', async (c) => {
    try {
      await viewerReadOr403(c);
      const rows = await listQuoteAudit(c.req.param('id'));
      const fix = await nameFixer();
      return c.json({ rows: rows.map((r) => ({ ...r, actorName: r.actorName ? fix(r.actorName) : r.actorName })) });
    } catch (e) { return writeError(c, e, 'quotation audit failed'); }
  });

  app.patch('/api/core-quotes/:id', async (c) => {
    try {
      const actor = await actorOr403(c);
      const detail = await patchQuote(c.env.DB, c.req.param('id'), await readBody(c), actor);
      notifyLive(c, { type: QUOTE_LIVE_EVENT, action: 'edited', id: detail.quote.id });
      notifyLive(c, { type: 'estimates', action: 'quote-edited', id: detail.quote.id });
      return c.json({ ok: true, ...presentDetail(detail, await nameFixer()) });
    } catch (e) { return writeError(c, e, 'save failed'); }
  });

  app.post('/api/core-quotes/:id/comments', async (c) => {
    try {
      const viewer = await viewerReadOr403(c);
      const actor = await resolvePlatformActorName(viewer.me!.user);
      const body = await readBody(c);
      const r = await addNote(c.env.DB, c.req.param('id'), body?.text, actor, body?.nextFollowUpAt);
      notifyLive(c, { type: QUOTE_LIVE_EVENT, action: 'comment', id: r.comment.quoteId, hasFollowUp: !!r.comment.nextFollowUpAt });
      background(c, analyzeQuoteIfNeeded(c.env, r.comment.quoteId));
      return c.json({ ok: true, ...r });
    } catch (e) { return writeError(c, e, 'comment failed'); }
  });

  app.post('/api/core-quotes/:id/clone', async (c) => {
    try {
      const actor = await actorOr403(c);
      const quote = await cloneQuote(c.env.DB, c.req.param('id'), actor);
      notifyLive(c, { type: QUOTE_LIVE_EVENT, action: 'created', id: quote.id });
      notifyLive(c, { type: 'estimates', action: 'quote-created', id: quote.id });
      return c.json({ ok: true, quote: presentQuote(quote, await nameFixer()) });
    } catch (e) { return writeError(c, e, 'clone failed'); }
  });

  app.post('/api/core-quotes/:id/return-to-quote', async (c) => {
    try {
      const viewer = await getViewer(c);
      const actor = await actorOr403(c);
      const quote = await getQuote(c.env.DB, c.req.param('id'));
      if (!quote) return c.json({ error: 'quotation not found' }, 404);
      const store = createEnquiryStore(c.env, { actorName: actor, actorId: String(viewer.me?.user?.id ?? '') });
      const enquiry = quote.enquiryId ? await store.getEnquiry(quote.enquiryId) : null;
      if (!enquiry || !String((enquiry as any).sentRevisionAt ?? '').trim()) {
        return c.json({ error: 'This enquiry has no open revision' }, 409);
      }
      if (revisionIncomplete(Array.isArray((enquiry as any).items) ? (enquiry as any).items : [], 'finalized') >= 0) {
        return c.json({ error: 'Revision still open — decide every new item before you conclude the revision' }, 400);
      }
      // Save the reviewed quotation first; the enquiry returns only after the
      // quotation write succeeds. The enquiry update re-checks its own scope.
      const detail = await patchQuote(c.env.DB, quote.id, await readBody(c), actor);
      const returned = await enquiryUpdate(store, viewer.me as any, quote.enquiryId, { concludeRevision: true });
      if (returned.status !== 200) {
        throw Object.assign(new Error(String((returned.body as any)?.error ?? 'Could not return to Quote Stage')), { status: returned.status });
      }
      notifyLive(c, { type: QUOTE_LIVE_EVENT, action: 'edited', id: quote.id });
      notifyLive(c, { type: 'estimates', action: 'quote-edited', id: quote.id });
      notifyLive(c, { type: LiveEvent.Enquiries, action: 'updated', id: quote.enquiryId });
      return c.json({ ok: true, ...presentDetail(detail, await nameFixer()), enquiry: returned.body });
    } catch (e) { return writeError(c, e, 'return to Quote Stage failed'); }
  });

  app.post('/api/core-quotes/:id/:action', async (c) => {
    const action = c.req.param('action') as QuoteAction;
    if (!ACTIONS.includes(action)) return c.json({ error: 'unknown action' }, 404);
    try {
      const actor = await actorOr403(c);
      const body = await readBody(c);
      const r = await transitionQuote(c.env.DB, c.req.param('id'), action, actor, String(body?.reason ?? ''), {
        note: body?.dispatchNote, refNo: body?.dispatchRefNo,
        category: body?.dispatchCategory, method: body?.dispatchMethod, remarks: body?.dispatchRemarks,
      });
      notifyLive(c, { type: QUOTE_LIVE_EVENT, action, id: r.quote.id });
      // The quote is mirrored onto its Estimate row → the leaderboard refreshes now.
      notifyLive(c, { type: 'estimates', action: `quote-${action}`, id: r.quote.id });
      // The enquiry chip follows the local quote through its lifecycle
      // (Sent → Accepted / Declined) — refresh the enquiry list too.
      if (r.quote?.enquiryId) notifyLive(c, { type: LiveEvent.Enquiries, action: 'quoted', id: String(r.quote.enquiryId) });
      if (r.so && !r.so.replay) notifyLive(c, { type: 'crm', action: 'created-from-quotation', soNumber: r.so.soNumber });
      if (action === 'send' && r.quote?.status === 'sent') {
        background(c, analyzeQuoteIfNeeded(c.env, r.quote.id));
      }
      return c.json({ ok: true, ...r, quote: presentQuote(r.quote, await nameFixer()) });
    } catch (e) { return writeError(c, e, `${action} failed`); }
  });
}
