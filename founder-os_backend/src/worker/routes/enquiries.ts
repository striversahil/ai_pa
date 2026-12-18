// ─────────────────────────────────────────────────────────────────────────────
// routes/enquiries.ts — live sales-pipeline enquiry tracker.
// ─────────────────────────────────────────────────────────────────────────────
import type { Hono } from 'hono';
import { enquiryMe, enquirySend, EnquiryRoutes, createEnquiryStore, deps, getEstimatesPayload, adminGuard, type Bindings } from '../context';
import { chatTurn, clearSalesChat, executeProposal } from '../../modules/enquiries/chat';
import { cacheDel } from '../../shared/cache';
import { gatewayForRequest } from './ai-shared';
import { runEnquiryExtraction } from '../../modules/enquiries/enrichment';
import { runVisionIntake } from '../../modules/enquiries/vision-intake';
import { isZohoClosedStatus } from '../../modules/enquiries/queues';
import { getManagementQueues, invalidateManagementQueues } from '../../modules/enquiries/queues-cache';
import { canManageRates, canSeeProcurementRequests } from '../../modules/enquiries/scopes';
import { lookupKnownRates } from '../../modules/enquiries/product-rates';
import { listActiveTelecallers } from '../../modules/telecalling/self-roster';
import { istDayKey } from '../../modules/enquiries/types';
import { NUMBERING_MAX, numbersAtOrAbove, parseSerial, planRebase } from '../../modules/enquiries/numbering';
import { getAppSetting, setAppSetting } from '../../shared/app-settings';
import { requireSalesManager } from './sales-access';
import { readBody, writeError } from '../http';
import { applyClientLink, planClientLink } from '../../modules/client-link/service';
import { logEnquiry } from '../../modules/enquiries/audit';

/** Actor name for the audit trail (login name, else email). */
function actorOf(me: any): string {
  const n = String(me?.user?.name ?? '').trim();
  return n || String(me?.user?.email ?? '').trim();
}

/** One PATCH = one 'enquiry.updated', plus the specific lifecycle event the
 *  patch actually carries. Best-effort (never blocks the save). */
async function recordEnquiryPatch(id: string, number: string, patchBody: any, actorName: string): Promise<void> {
  const items = Array.isArray(patchBody?.items) ? patchBody.items : null;
  const notes: Array<{ eventType: string; note?: string; from?: string; to?: string }> = [{ eventType: 'enquiry.updated' }];
  if (patchBody && 'procurementSubmittedAt' in patchBody) notes.push({ eventType: 'enquiry.concluded' });
  if (String(patchBody?.sentRevisionAt ?? '').trim()) notes.push({ eventType: 'enquiry.reopened' });
  if (items && items.some((it: any) => Number(it?.finalRate) > 0)) notes.push({ eventType: 'enquiry.rates_received' });
  if (String(patchBody?.rateStatus ?? '') === 'sent') notes.push({ eventType: 'enquiry.sent_for_rates' });
  for (const n of notes) {
    await logEnquiry({ enquiryId: id, enquiryNumber: number, eventType: n.eventType, actorName, source: 'UI', note: n.note }).catch(() => {});
  }
}

// Fire-and-forget queue-cache bust (never blocks the response): the next
// queues read recomputes once, coalesced across isolates.
function bustQueues(c: any): void {
  try {
    const p = invalidateManagementQueues();
    if (c.executionCtx?.waitUntil) c.executionCtx.waitUntil(p);
    else void p;
  } catch { /* best-effort */ }
}

// Write-time AI. Handlers either await it (additional-requirements) or hand
// it to waitUntil (create/PATCH). Intake runs FIRST: the split is the sales
// user's visible action, and a 20-90 s extraction pass ahead of it is what
// starved the create path — waitUntil is cancelled seconds after the
// response, so the split never even started. Never throws: a failed AI pass
// must never fail the save (it logs, and the next save retries from scratch).
async function runEnquiryAi(c: any, id: string, withIntake: boolean): Promise<void> {
  const eid = String(id ?? '');
  if (!eid) return;
  // Two-phase intake: the split persists + broadcasts first (items render in
  // ~10-20s), classification merges + broadcasts second (chips stream in).
  // Each stage invalidates independently so no view waits on the other.
  const onStage = async (stage: 'split' | 'classified') => {
    try {
      const { LiveEvent, broadcastLive } = await import('../../live');
      broadcastLive(c, LiveEvent.Enquiries, { action: 'updated', id: eid, stage });
    } catch {}
  };
  try {
    const store = createEnquiryStore(c.env);
    if (withIntake) {
      try {
        await runVisionIntake(c.env as any, store, eid, onStage);
      } catch (e: any) {
        console.error(`[enquiry-ai] ${eid}: intake failed (${String(e?.message ?? e).slice(0, 160)})`);
      }
      try { await cacheDel(`enquiry:redacted:${eid}`); } catch {}
    }
    // Enrichment (client fields + the procurement redaction cache) is
    // secondary: it goes after the split, and a slow or failed pass is
    // logged and retried by the next write.
    try {
      await runEnquiryExtraction(c.env, store, eid);
    } catch (e: any) {
      console.error(`[enquiry-ai] ${eid}: extraction failed (${String(e?.message ?? e).slice(0, 160)})`);
    }
    // Broadcast so EnquiryDetail auto-populates without refresh.
    try {
      const { LiveEvent, broadcastLive } = await import('../../live');
      broadcastLive(c, LiveEvent.Enquiries, { action: 'updated', id: eid });
    } catch {}
  } catch {}
}

async function aiConfigured(c: any): Promise<boolean> {
  try {
    return (await gatewayForRequest(c)).keyCount > 0;
  } catch {
    // If Settings cannot be read, do not hide the AI affordance.
    return true;
  }
}

  // Live Zoho status chip: enrich enquiries with Estimate.status (from the
  // 5-min zoho-sent sync's 400 last-modified window). Single D1 IN query,
  // no extra Zoho reads, no AI — status goes live via the same 5-min tick.
  // When Zoho is no longer `draft` (sent/accepted/declined…), the internal
  // `rateStatus` is auto-promoted to `sent` (Zoho = source of truth — the
  // manual "Mark as sent" button is being eliminated). The read stays fast:
  // the promotion runs as a fire-and-forget `waitUntil` and the chip already
  // reads as sent via `zohoStatus` on this same response.
  async function attachZohoStatus(enquiries: any[]): Promise<void> {
    const nums = [...new Set((enquiries as any[]).map((e) => String((e as any)?.estNumber ?? '').trim()).filter(Boolean))];
    if (!nums.length) return;
    try {
      const { prisma } = deps();
      // D1 caps bound SQL variables per statement (100) — chunk the IN query
      // (122+ linked enquiries silently killed this lookup for the WHOLE list).
      const rows: any[] = [];
      for (let i = 0; i < nums.length; i += 80) {
        const chunk = nums.slice(i, i + 80);
        const part = await (prisma as any).estimate.findMany({
          where: { estimateNumber: { in: chunk } },
          select: { estimateNumber: true, status: true, customerName: true, organizationId: true, date: true, lastSyncTime: true },
        });
        for (const r of (part as any[]) ?? []) rows.push(r);
      }
      // Group by number: BUI + DPG share the EST series, so one number can
      // have two rows with different statuses. Pick per-enquiry by org;
      // untagged/conflict fallback = most-recent creation date wins.
      const rowsByNum = new Map<string, any[]>();
      for (const r of (rows as any[]) ?? []) {
        const k = String((r as any)?.estimateNumber ?? '');
        if (!rowsByNum.has(k)) rowsByNum.set(k, []);
        rowsByNum.get(k)!.push(r);
      }
      const latestOf = (matches: any[]): any => {
        let best = matches[0];
        let bestT = Date.parse(String(best?.date ?? ''));
        if (!Number.isFinite(bestT)) bestT = -Infinity;
        let bestS = Date.parse(String(best?.lastSyncTime ?? ''));
        if (!Number.isFinite(bestS)) bestS = -Infinity;
        for (let i = 1; i < matches.length; i++) {
          const r = matches[i];
          let t = Date.parse(String(r?.date ?? ''));
          if (!Number.isFinite(t)) t = -Infinity;
          let s = Date.parse(String(r?.lastSyncTime ?? ''));
          if (!Number.isFinite(s)) s = -Infinity;
          if (t > bestT || (t === bestT && s > bestS)) { best = r; bestT = t; bestS = s; }
        }
        return best;
      };
      const pickFor = (num: string, org: string): any | undefined => {
        const matches = rowsByNum.get(num) ?? [];
        if (!matches.length) return undefined;
        const want = String(org ?? '').trim();
        if (want) {
          const hit = matches.find((r) => String((r as any)?.organizationId ?? '') === want);
          if (hit) return hit;
        }
        return latestOf(matches);
      };
      for (const e of enquiries as any[]) {
        const key = String((e as any)?.estNumber ?? '').trim();
        // Redacted (procurement) rows carry no estNumber but may already
        // carry a pre-attached zohoStatus from `enquiryList` — keep it.
        if (!key) {
          if ((e as any).zohoStatus === undefined) {
            (e as any).zohoStatus = null;
            (e as any).zohoCustomerName = null;
          }
          (e as any)._origRateStatus = String((e as any)?.rateStatus ?? '');
          continue;
        }
        const hit = pickFor(key, String((e as any)?.organizationId ?? ''));
        const s = hit ? String((hit as any)?.status ?? '') : undefined;
        if (s !== undefined) {
          (e as any).zohoStatus = s;
          (e as any).zohoCustomerName = String((hit as any)?.customerName ?? '') || null;
        } else if ((e as any).zohoStatus === undefined) {
          (e as any).zohoStatus = null;
          (e as any).zohoCustomerName = null;
        }
        // Stash original so the background promotion can tell whether DB was
        // already `sent` before we derived it for this response.
        (e as any)._origRateStatus = String((e as any)?.rateStatus ?? '');
        // Derive `rateStatus` for this response so the UI reads as sent even
        // before the background DB promotion lands. Skipped while a
        // sent-revision is open — the row loops again (procurement →
        // management → sent) and must NOT read as sent mid-revision.
        const reopened = !!String((e as any)?.sentRevisionAt ?? '').trim();
        const zs = String(s ?? '').toLowerCase();
        if (!reopened && zs && zs !== 'draft' && String((e as any)?.rateStatus ?? '') !== 'sent') {
          (e as any).rateStatus = 'sent';
        }
      }
    } catch {}
  }

  // Zoho-cancelled requirement (client side): declined / void / cancelled /
  // rejected. Mirrors the DailyMovementTracker bucketing in ZohoEstimates.tsx.
  function isZohoCancelled(s: unknown): boolean {
    const v = String(s ?? '').toLowerCase().trim();
    if (!v) return false;
    return v.includes('declin') || v.includes('cancel') || v === 'void' || v.includes('reject');
  }

  // Fire-and-forget DB promotion: Zoho non-draft → Enquiry `sent`.
  // Auto-conclude (`procurementSubmittedAt`) is now reserved for DEAD rows
  // only — cancelled/declined/void/rejected (and client-accepted = order
  // placed) — which nobody can quote any more and which close their open
  // loops with an audit answer.
  //
  // FOUNDER DECISION 2026-11-21 (supersedes 2026-09-23/09-25 "Zoho not draft
  // → procurement done"): sending the estimate does NOT end procurement's
  // work. They conclude the enquiry themselves ("Enquiry Concluded"); until
  // then the row stays in their Active queue and accepts further vendor
  // quotes, including late ones after management finalized (a late quote
  // reopens the decision). Never clears an existing stamp. Never blocks the
  // request.
  function maybePromoteEnquiriesSent(c: any, enquiries: any[]): void {
    try {
      const ids: string[] = [];
      // id → 'terminal': only dead rows auto-conclude.
      const conclude = new Map<string, 'terminal'>();
      for (const e of enquiries as any[]) {
        const s = String((e as any)?.zohoStatus ?? '').toLowerCase();
        if (!s || s === 'draft') continue;
        // Open sent-revision: the row loops again — never auto-promote or
        // auto-conclude mid-revision (management owns it until re-sent).
        if (String((e as any)?.sentRevisionAt ?? '').trim()) continue;
        // Promote from the PRE-DERIVED status: attachZohoStatus already
        // flipped the in-memory copy to sent, so testing the copy (the old
        // code) made this branch unreachable and left the DB at finalized
        // while every screen showed sent. _origRateStatus is the DB value
        // stashed by the attach pass (and by the no-estNumber branch).
        const origRateStatus = String((e as any)?._origRateStatus ?? (e as any)?.rateStatus ?? '');
        if (origRateStatus !== 'sent' && e?.id) ids.push(String(e.id));
        // Auto-conclude ONLY dead rows (cancelled/accepted). A live sent
        // estimate leaves procurement working (founder 2026-11-21).
        if (e?.id && isZohoClosedStatus(s) && !String((e as any)?.procurementSubmittedAt ?? '').trim()) {
          conclude.set(String(e.id), 'terminal');
        }
      }
      if (!ids.length && !conclude.size) return;
      const task = (async () => {
        try {
          const { prisma } = deps();
          // One bulk update per tick is enough; do them individually to avoid
          // D1 `IN` chunking quirks inside updateMany.
          for (const id of ids) {
            try {
              await (prisma as any).enquiry.updateMany({
                where: { id, rateStatus: { not: 'sent' } as any },
                data: { rateStatus: 'sent' },
              });
            } catch {}
          }
          // Auto-conclude (guarded: only stamp when still empty so a manual
          // conclude timestamp is never overwritten). Non-draft stamps
          // outright — flags and unquoted items never block it.
          const concluded: string[] = [];
          for (const [id, kind] of conclude) {
            try {
              let current: any = null;
              try {
                current = await (prisma as any).enquiry.findUnique?.({ where: { id } });
              } catch {
                current = null;
              }
              const already = String((current as any)?.procurementSubmittedAt ?? '').trim();
              if (already) continue;
              // Zoho not draft → procurement done even if no rates (per founder 2026-09-23)
              const stamped = new Date().toISOString();
              try {
                await (prisma as any).enquiry.updateMany({
                  where: { id } as any,
                  data: { procurementSubmittedAt: stamped } as any,
                });
              } catch {
                await (prisma as any).enquiry.update({
                  where: { id } as any,
                  data: { procurementSubmittedAt: stamped } as any,
                });
              }
              concluded.push(id);
              // Dead requirement (declined/cancelled/accepted) auto-answers
              // open loops: no desk can act on a concluded row, so every open
              // ask closes with an audit answer instead of lingering.
              if (kind === 'terminal') {
                try {
                  let cur: any = null;
                  try { cur = await (prisma as any).enquiry.findUnique?.({ where: { id } }); } catch { cur = null; }
                  const items = Array.isArray((cur as any)?.items) ? (cur as any).items : [];
                  let changed = false;
                  const nowIso = new Date().toISOString();
                  const { answerAllOpen } = await import('../../modules/enquiries/loops');
                  const next = items.map((it: any) => {
                    const loops = Array.isArray(it?.loops) ? it.loops : [];
                    if (!loops.some((l: any) => l && l.status === 'open')) return it;
                    changed = true;
                    return { ...it, loops: answerAllOpen(loops, 'management', 'Closed on Zoho terminal', nowIso) };
                  });
                  if (changed) {
                    try { await (prisma as any).enquiry.updateMany({ where: { id } as any, data: { items: JSON.stringify(next) } as any }); } catch { await (prisma as any).enquiry.update({ where: { id } as any, data: { items: next } as any }); }
                  }
                } catch {}
              }
            } catch {}
          }
          // Wake open tabs: the concluded rows moved Active → History.
          if (concluded.length) {
            try {
              const { LiveEvent, broadcastLive } = await import('../../live');
              broadcastLive(c, LiveEvent.Enquiries, { action: 'auto-concluded', ids: concluded, reason: 'zoho-cancelled' });
            } catch {}
            // Concluded rows change queue membership — bust the cached queues.
            try { await invalidateManagementQueues(); } catch {}
          }
        } catch {}
      })();
      if (c.executionCtx && typeof c.executionCtx.waitUntil === 'function') c.executionCtx.waitUntil(task);
      else void task;
    } catch {}
  }

export function registerEnquiryRoutes(app: Hono<{ Bindings: Bindings }>): void {
  app.get('/api/enquiries', async (c) => {
    const me = await enquiryMe(c);
    if (!me) return c.json({ error: 'Authentication required' }, 401);
    // ?view=procurement lets privileged users (root) preview exactly what
    // procurement sees — the AI-redacted payload, not their full data.
    // ?page=&limit= (10/50) pages newest-first for the queue tables.
    // ?cursor=&limit= (≤100) keyset-pages newest-first — the queue
    // dashboards take the newest 100 and Load-more the rest, so D1 bills a
    // flat ~100 rows per page no matter how large the table grows.
    const restricted = c.req.query('view') === 'procurement' || EnquiryRoutes.isRestrictedViewer(me);
    const pageQ = c.req.query('page');
    const limitQ = c.req.query('limit');
    const cursorQ = c.req.query('cursor');
    const qQ = c.req.query('q');
    const agentIdQ = c.req.query('agentId');
    const sourceQ = c.req.query('source');
    const opts: { redact?: boolean; page?: number; limit?: number; cursor?: string; q?: string; agentId?: string; source?: string; aiConfigured?: boolean } | undefined =
      restricted || pageQ !== undefined || limitQ !== undefined || cursorQ !== undefined || qQ !== undefined
        ? {
            ...(restricted ? { redact: true, aiConfigured: await aiConfigured(c) } : {}),
            ...(pageQ !== undefined ? { page: Number(pageQ) } : {}),
            ...(limitQ !== undefined ? { limit: Number(limitQ) } : {}),
            ...(cursorQ !== undefined ? { cursor: cursorQ } : {}),
            ...(qQ !== undefined ? { q: qQ } : {}),
            ...(agentIdQ !== undefined ? { agentId: agentIdQ } : {}),
            ...(sourceQ !== undefined ? { source: sourceQ } : {}),
          }
        : undefined;
    const r = await EnquiryRoutes.enquiryList(createEnquiryStore(c.env), me, opts);
    // Enrich with live Zoho status (from Estimate table, already synced every 5min)
    try {
      const list = (r.body as any)?.enquiries;
      if (Array.isArray(list)) {
        await attachZohoStatus(list);
        maybePromoteEnquiriesSent(c, list);
      }
    } catch {}
    // List payloads ship WITHOUT item media bytes (same strip as the queue
    // endpoints — one inline-photo row is megabytes, and the sales dashboard
    // refetches this list on every poll/event). Full media returns on
    // single-row reads (`GET /api/enquiries/:id`), which the dashboards fetch
    // when a row is opened; saves from slim rows are safe (the write path
    // preserves stored media on empty incoming — update.ts `isStaleEmpty`).
    try {
      const list = (r.body as any)?.enquiries;
      if (Array.isArray(list)) (r.body as any).enquiries = EnquiryRoutes.stripQueueMediaUrls(list);
    } catch {}
    // No background re-enrichment on reads: every write path enriches inline,
    // so the cache is fresh after any save. A stale row heals on next edit.
    return c.json(r.body, r.status as any);
  });

  // ── Enquiry number & integration lead intake (Sales Controller) ──────────
  // ONE numbering source: these handlers point the daily counter below the
  // create path, never around it (see modules/enquiries/numbering.ts).
  // Controller surface: re-base the running series (8, 9, 10 → 2, 3, 4),
  // set what the next enquiry will be, and pause integration lead intake.
  app.get('/api/enquiries/numbering', async (c) => {
    if (!(await requireSalesManager(c))) return c.json({ error: 'sales-head or root only' }, 403);
    const store = createEnquiryStore(c.env);
    const day = istDayKey(new Date());
    const [counter, today, intake] = await Promise.all([
      store.dailyCounter(day),
      store.listDayNumbers(day),
      getAppSetting('enquiries:integration_intake'),
    ]);
    return c.json({ day, counter, next: counter + 1, today, intake: intake === 'on' ? 'on' : 'off' });
  });
  app.put('/api/enquiries/numbering', async (c) => {
    if (!(await requireSalesManager(c))) return c.json({ error: 'sales-head or root only' }, 403);
    const body = await readBody(c);
    const next = parseSerial(body?.next);
    if (next === null) return c.json({ error: 'next must be a whole number 1–' + NUMBERING_MAX }, 400);
    const store = createEnquiryStore(c.env);
    const day = istDayKey(new Date());
    const held = numbersAtOrAbove(await store.listDayNumbers(day), next);
    if (held.length) {
      return c.json({ error: 'No ' + next + ' is already in use today (' + held.join(', ') + '). Use "Renumber running" to re-base the series.', used: held }, 409);
    }
    await store.setDailyNext(day, next);
    bustQueues(c);
    try { const { LiveEvent, broadcastLive } = await import('../../live'); broadcastLive(c, LiveEvent.Enquiries, { action: 'numbering', next }); } catch {}
    return c.json({ ok: true, day, next });
  });
  app.post('/api/enquiries/numbering/rebase', async (c) => {
    if (!(await requireSalesManager(c))) return c.json({ error: 'sales-head or root only' }, 403);
    const body = await readBody(c);
    const start = parseSerial(body?.start);
    if (start === null) return c.json({ error: 'start must be a whole number 1–' + NUMBERING_MAX }, 400);
    const store = createEnquiryStore(c.env);
    const day = istDayKey(new Date());
    const plan = planRebase(await store.listDayNumbers(day), start);
    if (!plan) return c.json({ error: 'The series would pass No ' + NUMBERING_MAX }, 400);
    await store.setDailyNos(plan.rows);
    await store.setDailyNext(day, plan.next);
    bustQueues(c);
    try { const { LiveEvent, broadcastLive } = await import('../../live'); broadcastLive(c, LiveEvent.Enquiries, { action: 'renumbered', start, count: plan.rows.length }); } catch {}
    return c.json({ ok: true, day, next: plan.next, renumbered: plan.rows.length });
  });
  app.put('/api/enquiries/intake', async (c) => {
    if (!(await requireSalesManager(c))) return c.json({ error: 'sales-head or root only' }, 403);
    const body = await readBody(c);
    const value = String(body?.value ?? '') === 'on' ? 'on' : String(body?.value ?? '') === 'off' ? 'off' : '';
    if (!value) return c.json({ error: 'value must be "on" or "off"' }, 400);
    await setAppSetting('enquiries:integration_intake', value);
    try { const { LiveEvent, broadcastLive } = await import('../../live'); broadcastLive(c, LiveEvent.Settings, { key: 'enquiries:integration_intake' }); } catch {}
    return c.json({ ok: true, intake: value });
  });
  // ── Management Review queues (KV-cached, root-only) ─────────────────────
  // Active + Unprocessed arrive COMPLETE (every open row, however old — no
  // page boundary may ever hide a pending estimate); History pages
  // server-side (`?queue=history&page=&limit=`, newest-first). Per render
  // this costs ONE KV read: the full scan runs at most once per TTL
  // (single-flight coalesced) and is busted on every write below. Must stay
  // above `/api/enquiries/:id`.
  app.get('/api/enquiries/queues', async (c) => {
    const me = await enquiryMe(c);
    if (!me) return c.json({ error: 'Authentication required' }, 401);
    // Procurement queues: any signed-in viewer (payload is redacted by
    // design, same bytes as `?view=procurement`). Pending arrives COMPLETE;
    // history pages by cursor (`limit` + `cursor`, `all=1` forces complete
    // for compat) — KV reads, zero D1.
    const qq = c.req.query('queue');
    if (qq === 'proc-pending' || qq === 'proc-history') {
      try {
        const r = await EnquiryRoutes.procurementQueueList(createEnquiryStore(c.env), me, {
          queue: qq === 'proc-pending' ? 'pending' : 'history',
          cursor: c.req.query('cursor'),
          limit: Number(c.req.query('limit')),
          aiConfigured: await aiConfigured(c),
          all: c.req.query('all') === '1',
        });
        return c.json(r.body, r.status as any);
      } catch (e: any) {
        return c.json({ error: e?.message ?? 'queues failed' }, 500);
      }
    }
    // Sales Lead Engine: every enquiry without a quotation (or under
    // revision), complete — the unredacted sales view, so restricted
    // (procurement-only) viewers are refused.
    if (qq === 'sales-pending') {
      if (EnquiryRoutes.isRestrictedViewer(me)) return c.json({ error: 'Sales access only' }, 403);
      try {
        const { salesQueueList } = await import('../../modules/enquiries/routes-parts/sales-queue');
        const r = await salesQueueList(createEnquiryStore(c.env), me as any);
        return c.json(r.body, r.status as any);
      } catch (e: any) {
        return c.json({ error: e?.message ?? 'queues failed' }, 500);
      }
    }
    if (!canManageRates(me as any)) return c.json({ error: 'Management access only' }, 403);
    try {
      const all = await getManagementQueues(createEnquiryStore(c.env));
      if (c.req.query('queue') === 'history') {
        // Sorting + a date window over the COMPLETE history (not the page).
        const { historyView } = await import('../../modules/enquiries/queue-sort');
        const history = historyView(all.history, {
          sort: c.req.query('sort'), from: c.req.query('from'), to: c.req.query('to'),
        });
        if (c.req.query('all') === '1') {
          return c.json({ rows: EnquiryRoutes.stripQueueMediaUrls(history), total: history.length, computedAt: all.computedAt });
        }
        const page = Math.max(1, Math.floor(Number(c.req.query('page')) || 1));
        const limit = Math.min(100, Math.max(1, Math.floor(Number(c.req.query('limit')) || 50)));
        const total = history.length;
        const rows = EnquiryRoutes.stripQueueMediaUrls(history.slice((page - 1) * limit, page * limit));
        return c.json({ rows, total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)), computedAt: all.computedAt });
      }
      return c.json({
        active: EnquiryRoutes.stripQueueMediaUrls(all.active),
        unprocessed: EnquiryRoutes.stripQueueMediaUrls(all.unprocessed),
        empty: all.empty,
        historyTotal: all.historyTotal,
        query: EnquiryRoutes.stripQueueMediaUrls(all.query),
        queryResolved: EnquiryRoutes.stripQueueMediaUrls(all.queryResolved),
        computedAt: all.computedAt,
      });
    } catch (e: any) {
      return c.json({ error: e?.message ?? 'queues failed' }, 500);
    }
  });
  app.get('/api/enquiries/agents', async (c) => {
    const me = await enquiryMe(c);
    if (!me) return c.json({ error: 'Authentication required' }, 401);
    // Restricted (procurement) viewers get NO roster — without names, the
    // stored lead ids can't be resolved to a person on their screen.
    if (c.req.query('view') === 'procurement' || EnquiryRoutes.isRestrictedViewer(me)) return c.json([]);
    // "Lead by" roster = ACTIVE + PRESENT sales staff, exactly like the
    // telecalling dashboard: Telecaller rows that are not soft-deleted and not
    // marked absent (absentSince set by the sales Controller). Filtered in code
    // (not in the D1 where-clause) so a shim null-handling quirk can never
    // leak absent staff into the list.
    const { prisma } = deps();
    const roster = await listActiveTelecallers(prisma);
    const agents = (roster as any[])
      .filter((t) => t && !(t as any).absentSince)
      .map((t: any) => ({
        id: String(t.id),
        name: t.name,
        email: t.email ?? null,
        // Sales-roster type/region: the enquiry form lists Field Staff from
        // this active+present roster; rows badge field-staff leads.
        type: String(t.type ?? 'telecaller'),
        region: String(t.region ?? ''),
        tlLevel: String(t.tlLevel ?? ''),
        picture: null,
      }));
    return c.json(agents);
  });
  app.get('/api/enquiries/clients', async (c) => {
    const me = await enquiryMe(c);
    if (!me) return c.json({ error: 'Authentication required' }, 401);
    // Restricted (procurement) viewers get NO client names — the pipeline
    // hides client PII for them (same rule as the agents roster above).
    if (c.req.query('view') === 'procurement' || EnquiryRoutes.isRestrictedViewer(me)) return c.json([]);
    const [payload, enquiries] = await Promise.all([
      getEstimatesPayload().catch(() => ({ estimates: [] as any[] })),
      createEnquiryStore(c.env).listEnquiries().catch(() => [] as any[]),
    ]);
    // Merge Zoho customers (with open-estimate counts) + companies already
    // used on enquiries (covers "+ New client" entries pre-Zoho-sync).
    const byKey = new Map<string, { name: string; openEstimates: number; enquiries: number }>();
    for (const e of (payload as any).estimates ?? []) {
      const name = String(e?.customerName ?? '').trim();
      if (!name) continue;
      const key = name.toLowerCase();
      const row = byKey.get(key) ?? { name, openEstimates: 0, enquiries: 0 };
      row.openEstimates += 1;
      byKey.set(key, row);
    }
    for (const e of (enquiries as any[]) ?? []) {
      const name = String((e as any)?.clientCompany ?? '').trim();
      if (!name) continue;
      const key = name.toLowerCase();
      const row = byKey.get(key) ?? { name, openEstimates: 0, enquiries: 0 };
      row.enquiries += 1;
      byKey.set(key, row);
    }
    const clients = [...byKey.values()].sort((a, b) => a.name.localeCompare(b.name));
    return c.json(clients);
  });
  // Known Product Line vendor rates for one enquiry item (name-mapped).
  // Privileged desks only — procurement scope or Management Review. Sales
  // never reaches this (no picker on the sales surface, redaction intact).
  app.get('/api/enquiries/product-rates', async (c) => {
    try {
      const me = await enquiryMe(c);
      if (!me) return c.json({ error: 'Authentication required' }, 401);
      if (!canSeeProcurementRequests(me as any)) {
        return c.json({ error: 'Requires procurement or Management Review access' }, 403);
      }
      const result = await lookupKnownRates(c.env, {
        name: c.req.query('name'),
        spec: c.req.query('spec'),
        dims: c.req.query('dims'),
        qty: c.req.query('qty'),
        productId: c.req.query('productId'),
      });
      return c.json(result);
    } catch (e: any) {
      return c.json({ error: e?.message ?? 'product rates failed' }, 500);
    }
  });
  app.post('/api/enquiries', async (c) => {
    const me = await enquiryMe(c);
    if (!me) return c.json({ error: 'Authentication required' }, 401);
    const body = await readBody(c);
    // Every new enquiry names its Customer Master account (founder decision
    // 2026-12-08): an existing account, or a new-account request a team lead /
    // the sales head approves. Checked BEFORE the row exists so a refusal never
    // leaves an unmapped enquiry behind.
    let linkPlan: Awaited<ReturnType<typeof planClientLink>>;
    try {
      linkPlan = await planClientLink(c.env.DB, body?.clientLink);
    } catch (e) { return writeError(c, e, 'client account required'); }
    if (!String(body?.clientCompany ?? '').trim()) {
      body.clientCompany = linkPlan.mode === 'existing' ? linkPlan.name : linkPlan.account.name;
    }
    // Lead auto-detect: no selector in the form — the creator's roster row
    // (matched by login email, telecalling creator-first pattern) owns it.
    if (!String(body?.assignedAgentId ?? '').trim()) {
      try {
        body.assignedAgentId = (await EnquiryRoutes.resolveCreatorAgentId(deps().prisma, me)) ?? '';
      } catch { /* fallback below (auth id) */ }
    }
    const r = await EnquiryRoutes.enquiryCreate(createEnquiryStore(c.env), me, body);
    enquirySend(c, r);
    // New free text needs its procurement-safe rewrite now — otherwise the
    // redacted copy only appears after the next list fetch kicks enrichment.
    // It runs OFF the response path (waitUntil), exactly like PATCH below:
    // awaiting the extraction + vision intake here held the create open for
    // 10-60s, the browser got a non-JSON error page ("request failed") for an
    // enquiry that was ALREADY saved, and the retry duplicated the row. The D1
    // write is committed; the tracker converges from the live
    // `enquiries/updated` event (useEnquiryData merges it, no polling).
    // No executionCtx in tests/smoke — fall back to inline there.
    if ((r as any).status === 201 && (r.body as any)?.id) {
      const newId = String((r.body as any).id);
      try {
        const linked = await applyClientLink(c.env.DB, newId, linkPlan, me);
        (r.body as any).clientLink = linked;
      } catch (e) { console.error('[client-link] enquiry link failed', newId, (e as Error)?.message); }
      await logEnquiry({
        enquiryId: newId, enquiryNumber: String((r.body as any)?.enquiryNumber ?? ''),
        eventType: 'enquiry.created', actorName: actorOf(me), source: 'UI',
        note: String((r.body as any)?.clientCompany ?? '') || undefined,
      }).catch(() => {});
      const after = (async () => {
        await runEnquiryAi(c, newId, true);
        bustQueues(c);        // Phase 3c dual-write: project the new enquiry header (linked only).
        try {
          const { mirrorEnquiries } = await import('../../modules/core/sales');
          await mirrorEnquiries([newId]);
        } catch { /* non-fatal */ }
        // Phase 7b dual-write: new enquiry = unqualified lead until quoted.
        try {
          const { mirrorLeadsForEnquiries } = await import('../../modules/core/leads');
          await mirrorLeadsForEnquiries([newId]);
        } catch { /* non-fatal */ }
        // Lead Engine: every new enquiry is its own qualified capture row
        // (exact description as rawText); a captureLeadId from Quick Capture
        // links that lead instead of duplicating it.
        try {
          const { linkCaptureLead, captureLeadForNewEnquiry } = await import('../../modules/core/leads');
          const capId = String((body as any)?.captureLeadId ?? '').trim();
          const actor = { name: actorOf(me), role: '', regions: null as string[] | null };
          if (capId) await linkCaptureLead(c.env.DB, capId, newId, actor).catch(() => {});
          else await captureLeadForNewEnquiry(c.env.DB, newId);
          const { LiveEvent, broadcastLive } = await import('../../live');
          broadcastLive(c, LiveEvent.Leads, { action: 'captured', id: newId });
        } catch { /* non-fatal */ }
      })();
      if (c.executionCtx?.waitUntil) c.executionCtx.waitUntil(after);
      else await after;
    }
    return c.json(r.body, r.status as any);
  });
  app.patch('/api/enquiries/:id', async (c) => {
    const me = await enquiryMe(c);
    if (!me) return c.json({ error: 'Authentication required' }, 401);
    const patchBody = await readBody(c);
    const r = await EnquiryRoutes.enquiryUpdate(createEnquiryStore(c.env), me, c.req.param('id') ?? '', patchBody);
    enquirySend(c, r);
    if ((r as any).status === 200 && (r.body as any)?.id) {
      const hasAiBulk = Array.isArray((patchBody as any)?.items)
        && (patchBody as any).items.some((it: any) => it?.aiPending === true);
      const eid = String((r.body as any).id);
      const withIntake = (patchBody as any)?.description !== undefined || hasAiBulk;
      // The state changes that matter are audit facts (core_log, domain
      // 'enquiry'): a plain edit, plus the specific lifecycle move when the
      // patch carries one (conclude / reopen / rates received / sent).
      await recordEnquiryPatch(eid, String((r.body as any)?.enquiryNumber ?? ''), patchBody, actorOf(me));
      // AI enrichment runs OFF the response path (waitUntil): every item
      // micro-save (remark, delete, toggle) used to block on a full LLM
      // extraction pass, which is why saves felt stuck for 10-60s. The D1
      // write above is already committed; enrichment + broadcast converge
      // live within seconds. Never throws (runEnquiryAi swallows AI faults).
      // No executionCtx in tests/smoke — fall back to inline there.
      if (c.executionCtx?.waitUntil) c.executionCtx.waitUntil(runEnquiryAi(c, eid, withIntake));
      else await runEnquiryAi(c, eid, withIntake);
      bustQueues(c);
      // Phase 3c dual-write: project the edited enquiry header.
      try {
        const { mirrorEnquiries } = await import('../../modules/core/sales');
        await mirrorEnquiries([eid]);
      } catch { /* non-fatal */ }
      // Phase 7b dual-write: edits converge the lead (linked rows via estimate).
      try {
        const { mirrorLeadsForEnquiries } = await import('../../modules/core/leads');
        await mirrorLeadsForEnquiries([eid]);
      } catch { /* non-fatal */ }
    }
    return c.json(r.body, r.status as any);
  });
  app.post('/api/enquiries/:id/additional-requirements', async (c) => {
    const me = await enquiryMe(c);
    if (!me) return c.json({ error: 'Authentication required' }, 401);
    const r = await EnquiryRoutes.enquiryAddRequirement(createEnquiryStore(c.env), me, c.req.param('id') ?? '', await readBody(c));
    enquirySend(c, r);
    if ((r as any).status === 201) {
      // Requirement arrives as an aiPending raw item — split inline, same as Add-via-AI.
      await runEnquiryAi(c, String(c.req.param('id') ?? ''), true);
      bustQueues(c);
    }
    return c.json(r.body, r.status as any);
  });
  app.delete('/api/enquiries/:id', async (c) => {
    const me = await enquiryMe(c);
    if (!me) return c.json({ error: 'Authentication required' }, 401);
    const r = await EnquiryRoutes.enquiryDelete(createEnquiryStore(c.env), me, c.req.param('id') ?? '');
    enquirySend(c, r);
    if ((r as any).status === 200) {
      await logEnquiry({ enquiryId: String(c.req.param('id') ?? ''), eventType: 'enquiry.deleted', actorName: actorOf(me), source: 'UI' }).catch(() => {});
      try {
        await cacheDel(`enquiry:redacted:${c.req.param('id') ?? ''}`);
      } catch { /* best-effort */ }
      bustQueues(c);
    }
    return c.json(r.body, r.status as any);
  });
  // Scoped single-row read for live merge (see enquiryGet): the broadcast
  // carries ids only, so views fetch the one changed row. Restricted
  // (procurement) viewers get 403 — their payload only comes from the list.
  app.get('/api/enquiries/:id', async (c) => {
    const me = await enquiryMe(c);
    if (!me) return c.json({ error: 'Authentication required' }, 401);
    // Restricted (procurement) viewers get the redacted single row WITH full
    // media — queue payloads strip media bytes for size, so the modal fetches
    // the open row whole here on demand (same redaction as the queues).
    if (c.req.query('view') === 'procurement' || EnquiryRoutes.isRestrictedViewer(me)) {
      try {
        const r = await EnquiryRoutes.enquiryGetRedacted(createEnquiryStore(c.env), c.req.param('id') ?? '', await aiConfigured(c));
        return c.json(r.body, r.status as any);
      } catch (e: any) {
        return c.json({ error: e?.message ?? 'not found' }, 404);
      }
    }
    const r = await EnquiryRoutes.enquiryGet(createEnquiryStore(c.env), me, c.req.param('id') ?? '');
    try {
      const enq = (r.body as any)?.enquiry;
      if (enq) {
        await attachZohoStatus([enq]);
        maybePromoteEnquiriesSent(c, [enq]);
      }
    } catch {}
    return c.json(r.body, r.status as any);
  });
  app.get('/api/enquiries/:id/comments', async (c) => {    const me = await enquiryMe(c);
    if (!me) return c.json({ error: 'Authentication required' }, 401);
    const restricted = c.req.query('view') === 'procurement' || EnquiryRoutes.isRestrictedViewer(me);
    const r = await EnquiryRoutes.enquiryComments(createEnquiryStore(c.env), me, c.req.param('id') ?? '', restricted ? { redact: true, aiConfigured: await aiConfigured(c) } : undefined);
    return c.json(r.body, r.status as any);
  });
  app.get('/api/enquiries/:id/intake', async (c) => {
    const me = await enquiryMe(c);
    if (!me) return c.json({ error: 'Authentication required' }, 401);
    const r = await EnquiryRoutes.enquiryIntake(me, c.req.param('id') ?? '');
    return c.json(r.body, r.status as any);
  });
  // Per-enquiry copilot: agentic sidebar chat (single-gateway tools loop).
  app.post('/api/enquiries/:id/chat', async (c) => {
    const me = await enquiryMe(c);
    if (!me) return c.json({ error: 'Authentication required' }, 401);
    const body = await readBody(c);
    const message = String(body?.message ?? '').trim().slice(0, 2000);
    if (!message) return c.json({ error: 'message required' }, 400);
    try {
      const out = await chatTurn(c.env as any, createEnquiryStore(c.env), me, c.req.param('id') ?? '', message);
      return c.json(out);
    } catch (e: any) {
      const msg = String(e?.message ?? 'chat failed');
      const is429 = /429|rate-limit/i.test(msg) || (e as any)?.status === 429;
      console.error('chatTurn failed', e?.stack ?? msg);
      if (is429) return c.json({ error: 'Rate-limited — please wait a minute and retry.', reply: 'The AI is busy (rate-limited). Please retry in 60 seconds.' }, 429);
      return c.json({ error: msg.slice(0, 500), reply: 'Chat failed — please retry.' }, 500);
    }
  });
  app.get('/api/debug/ai-health', async (c) => {
    // Root-gated: usage readout carries per-user emails, and key health is
    // owner-sensitive. Only users granted access via the admin panel pass.
    const denied = await adminGuard(c); if (denied) return denied;
    try {
      const gw = await gatewayForRequest(c);
      const { cacheGet, hasKvCache } = await import('../../shared/cache');
      // Pool-wide storm flag: when true, every copilot answers "busy" without
      // touching any key (set on any 429, 120s TTL, refreshed by each new 429).
      const storm = !!(await cacheGet('ai:storm:chat', 120_000).catch(() => null));
      // Per-user chat usage (?days=7, max 30): who used the copilots and how
      // much. Logged awaitedly per served turn (refusals excluded, root included).
      const { readChatUsage } = await import('../../copilot/engine');
      const days = Math.min(30, Math.max(1, Number(c.req.query('days') ?? 7) || 7));
      const usage = await readChatUsage(days).catch(() => ({ total: 0, users: [], byDay: [] }));
      const health = gw.health();
      const now = Date.now();
      const providers = [...new Set(health.map((h: any) => h.provider))].map((p) => ({
        provider: p,
        total: health.filter((h: any) => h.provider === p).length,
        usable: health.filter((h: any) => h.provider === p && h.enabled && h.cooldownUntil <= now).length,
      }));
      return c.json({ keys: health, count: gw.keyCount, strategy: gw.strategy(), providers, storm, usageDays: days, usage, kvCache: hasKvCache() });
    } catch (e: any) {
      return c.json({ error: String(e?.message ?? e) }, 500);
    }
  });
  app.post('/api/debug/chat-test', async (c) => {
    const body = await readBody(c);
    const msg = String(body?.message ?? 'ping').slice(0, 500);
    try {
      const gw = await gatewayForRequest(c);
      const res = await gw.complete({ messages: [{ role: 'user', content: msg }], maxTokens: 200 });
      return c.json({ ok: true, provider: res.provider, model: res.model, content: res.content.slice(0, 500), usage: res.usage });
    } catch (e: any) {
      return c.json({ ok: false, error: String(e?.message ?? e).slice(0, 1000) }, 500);
    }
  });
  app.get('/api/debug/chat-test', async (c) => {
    const msg = String(c.req.query('message') ?? 'ping').slice(0, 500);
    // ?provider=…&model=… — per-provider health/latency probe (owner testing).
    const provider = String(c.req.query('provider') ?? '').trim() || undefined;
    const model = String(c.req.query('model') ?? '').trim() || undefined;
    const start = Date.now();
    try {
      const gw = await gatewayForRequest(c);
      const res = await gw.complete({ messages: [{ role: 'user', content: msg }], ...(model ? { model } : {}), ...(provider ? { provider } : {}), maxTokens: 200 });
      return c.json({ ok: true, provider: res.provider, keyId: res.keyId, model: res.model, ms: Date.now() - start, content: res.content.slice(0, 500), usage: res.usage });
    } catch (e: any) {
      return c.json({ ok: false, provider, ms: Date.now() - start, error: String(e?.message ?? e).slice(0, 1000), stack: String(e?.stack ?? '').slice(0, 500) }, 500);
    }
  });
  // Debug: worker egress identity.
  app.get('/api/debug/egress', async (c) => {
    try {
      const r = await fetch('https://www.cloudflare.com/cdn-cgi/trace', { signal: AbortSignal.timeout(10000) });
      const text = await r.text();
      const ip = (text.match(/^ip=(.+)$/m) ?? [])[1]?.trim() ?? null;
      const colo = (text.match(/^colo=(.+)$/m) ?? [])[1]?.trim() ?? null;
      return c.json({ ok: true, egressIp: ip, colo });
    } catch (e: any) {
      return c.json({ ok: false, error: String(e?.message ?? e).slice(0, 300) }, 500);
    }
  });
  // Debug: vision intake without auth (owner testing — parses image+text, no GH Actions)
  app.post('/api/debug/vision-intake/:id', async (c) => {
    const id = c.req.param('id') ?? '';
    // ?provider= pins one chain leg (bulk backfills — no failover).
    const forceProvider = (c.req.query('provider') ?? '').trim() || undefined;
    try {
      const store = createEnquiryStore(c.env);
      const { runVisionIntake } = await import('../../modules/enquiries/vision-intake');
      const result = await runVisionIntake(c.env as any, store, id, undefined, forceProvider);
      const enq: any = await store.getEnquiry(id).catch(() => null);
      return c.json({ ok: true, enquiryId: id, items: enq?.items ?? [], intake: await (await import('../../shared/cache')).cacheGet(`enquiry:intake:${id}`, 7*24*60*60*1000).catch(() => null), routerLines: result?.lines ?? null, routerProvider: result?.provider ?? null });
    } catch (e: any) {
      return c.json({ ok: false, error: String(e?.message ?? e).slice(0, 1000), stack: String(e?.stack ?? '').slice(0, 800) }, 500);
    }
  });
  // Debug: real copilot without auth (for owner testing only — no PII leak, just this enquiry)
  app.post('/api/debug/enquiry-chat/:id', async (c) => {
    const id = c.req.param('id') ?? '';
    const body = await readBody(c);
    const message = String(body?.message ?? 'Say hello').slice(0, 500);
    // Mock privileged user (bypasses Google OAuth for debug)
    const me: any = { user: { email: 'debug@local', id: 'debug' }, scopes: ['admin','sales','enquiry-tracker'] };
    try {
      const { chatTurn } = await import('../../modules/enquiries/chat');
      const out = await chatTurn(c.env as any, createEnquiryStore(c.env), me, id, message);
      return c.json({ ok: true, enquiryId: id, message, reply: String(out.reply).slice(0, 2000), proposals: out.proposals, activity: out.activity });
    } catch (e: any) {
      return c.json({ ok: false, error: String(e?.message ?? e).slice(0, 1000), stack: String(e?.stack ?? '').slice(0, 800) }, 500);
    }
  });
  // Streaming variant — SSE, same agentic loop but final content streams
  app.post('/api/enquiries/:id/chat/stream', async (c) => {
    const me = await enquiryMe(c);
    if (!me) return c.json({ error: 'Authentication required' }, 401);
    const body = await readBody(c);
    const message = String(body?.message ?? '').trim().slice(0, 2000);
    if (!message) return c.json({ error: 'message required' }, 400);
    const { streamChatTurn } = await import('../../modules/enquiries/chat');
    const gen = streamChatTurn(c.env as any, createEnquiryStore(c.env), me, c.req.param('id') ?? '', message);
    const stream = new ReadableStream({
      async start(controller) {
        const enc = new TextEncoder();
        const send = (type: string, data: any) => {
          controller.enqueue(enc.encode(`data: ${JSON.stringify({ type, data })}\n\n`));
        };
        try {
          for await (const evt of gen) {
            send(evt.type, evt.data);
          }
          controller.enqueue(enc.encode('data: [DONE]\n\n'));
        } catch (e: any) {
          controller.enqueue(enc.encode(`data: ${JSON.stringify({ type: 'error', data: { error: String(e?.message ?? e).slice(0, 500) } })}\n\n`));
          controller.enqueue(enc.encode('data: [DONE]\n\n'));
        } finally {
          controller.close();
        }
      },
    });
    return new Response(stream, { headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' } });
  });
  // New chat — wipes rolling history + price session (mirrors /api/copilot/:id/chat/clear).
  app.post('/api/enquiries/:id/chat/clear', async (c) => {
    const me = await enquiryMe(c);
    if (!me) return c.json({ error: 'Authentication required' }, 401);
    try {
      await clearSalesChat(c.env as any, createEnquiryStore(c.env), me, c.req.param('id') ?? '');
      return c.json({ ok: true });
    } catch (e: any) {
      return c.json({ error: String(e?.message ?? 'clear failed').slice(0, 300) }, 500);
    }
  });
  // Execute a chat proposal the user confirmed (re-validated server-side).
  app.post('/api/enquiries/:id/chat/execute', async (c) => {
    const me = await enquiryMe(c);
    if (!me) return c.json({ error: 'Authentication required' }, 401);
    const body = await readBody(c);
    try {
      const action = (body?.action && typeof body.action === 'object' ? body.action : {}) as Record<string, any>;
      const { result, applied } = await executeProposal(
        createEnquiryStore(c.env), me, c.req.param('id') ?? '', action,
      );
      // Record the outcome in the sales thread (history + price awareness).
      const { appendHistoryNote, appliedNote } = await import('../../copilot/engine');
      const { salesChatHistoryKey, SALES_CHAT_HISTORY_TTL_MS } = await import('../../modules/enquiries/chat');
      await appendHistoryNote(
        salesChatHistoryKey(c.req.param('id') ?? '', me), SALES_CHAT_HISTORY_TTL_MS,
        appliedNote(action, applied, (result as any)?.body),
      ).catch(() => {});
      if (applied !== 'none' && (result as any).live) enquirySend(c, result as any);
      return c.json({ ...(result.body as any), applied }, (result as any).status as any);
    } catch (e: any) {
      console.error('chat/execute failed', e?.stack ?? String(e?.message ?? e));
      return c.json({ error: String(e?.message ?? 'apply failed').slice(0, 300), applied: 'none' }, 500);
    }
  });
  app.post('/api/enquiries/:id/comments', async (c) => {
    const me = await enquiryMe(c);
    if (!me) return c.json({ error: 'Authentication required' }, 401);
    const r = await EnquiryRoutes.enquiryAddComment(createEnquiryStore(c.env), me, c.req.param('id') ?? '', await readBody(c));
    enquirySend(c, r);
    if ((r as any).status === 201) {
      await logEnquiry({ enquiryId: String(c.req.param('id') ?? ''), eventType: 'enquiry.comment_added', actorName: actorOf(me), source: 'UI' }).catch(() => {});
      await runEnquiryAi(c, String(c.req.param('id') ?? ''), false);
    }
    return c.json(r.body, r.status as any);
  });
  // B2B EST-No. Check & Assign button: check the Zoho estimate exists; if
  // free, assign it to this enquiry's agent (Lead By) + stamp creator.
  // If held by someone else, report the holder only — never steal.
  app.post('/api/enquiries/:id/claim-estimate', async (c) => {
    const me = await enquiryMe(c);
    if (!me) return c.json({ error: 'Authentication required' }, 401);
    const id = c.req.param('id') ?? '';
    const body = await readBody(c);
    try {
      const store = createEnquiryStore(c.env);
      const enquiry: any = await store.getEnquiry(id).catch(() => null);
      if (!enquiry) return c.json({ error: 'enquiry not found' }, 404);
      const estNumber = String((body as any)?.estNumber ?? (enquiry as any)?.estNumber ?? '').trim();
      const agentId = String((enquiry as any)?.assignedAgentId ?? '').trim();
      if (!estNumber) return c.json({ error: 'Add EST No. first' }, 400);
      if (!agentId) return c.json({ error: 'Enquiry has no Lead By agent' }, 400);
      const { claimEstimateForAgent } = await import('../../modules/enquiries/estimate-link');
      const out = await claimEstimateForAgent(estNumber, agentId, `B2B enquiry claim (${String((enquiry as any)?.enquiryNumber ?? id).slice(0, 40)})`);
      if (out.ok) {
        const { LiveEvent } = await import('../../live');
        enquirySend(c, { status: 200, body: { ok: true }, live: { type: LiveEvent.Enquiries, extra: { action: 'estimate-claimed', id } } } as any);
        bustQueues(c);
        try {
          const { notifyLive, LiveEvent: LE } = await import('../context');
          notifyLive(c, { type: (LE as any).Telecalling });
        } catch { /* best-effort */ }
      }
      return c.json(out, out.ok ? 200 : out.alreadyAssigned ? 409 : 404);
    } catch (e: any) {
      return c.json({ ok: false, error: e?.message || 'claim failed' }, 500);
    }
  });
}
