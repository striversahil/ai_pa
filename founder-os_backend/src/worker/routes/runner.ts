// ─────────────────────────────────────────────────────────────────────────────
// routes/runner.ts — instant D1 data-read + result-write endpoints for the GH
// Actions runner scripts (scripts/*.js). Heavy AI / cron / Zoho crawling runs on
// the runner; this worker only fetches raw rows and persists results. All
// endpoints are SHARED_SECRET gated and stay well under the 30s CPU limit.
// ─────────────────────────────────────────────────────────────────────────────
import { mutateEnquiry } from '../../modules/enquiries/fresh-write';
import type { Hono } from 'hono';
import { deps, requireSecret, notifyLive, broadcastLive, LiveEvent, createEnquiryStore, type Bindings } from '../context';
import { prisma } from '../../shared/prisma';
import { logger } from '../../shared/logger';
import { cacheGet, cacheSet, cacheDel } from '../../shared/cache';
import { getAppSetting, parseBackupRetention, DEFAULT_BACKUP_RETENTION } from '../../shared/app-settings';
import { readBody } from '../http';
import { reclassifyEnquiries } from '../../modules/enquiries/reclassify';
import { consolidateAiSpecFlagsInStore } from '../../modules/enquiries/consolidate-ai-flags';

export function registerRunnerRoutes(app: Hono<{ Bindings: Bindings }>): void {
  // ── db-backup retention config ──────────────────────────────────────────────
  // The nightly db-backup runner reads the configurable GFS ladder from here so
  // a manual run and the cron run agree. Setting `db:backup:retention` is the
  // only source; an unreadable value falls back to the compiled default.
  app.get('/api/runner/backup-config', async (c) => {
    if (!requireSecret(c)) return c.text('Unauthorized', 401);
    const raw = await getAppSetting('db:backup:retention');
    const retention = parseBackupRetention(raw) ?? DEFAULT_BACKUP_RETENTION;
    return c.json({ retention });
  });

  // ── whatsapp-digest runner ───────────────────────────────────────────────────
  app.get('/api/runner/messages/unprocessed', async (c) => {
    if (!requireSecret(c)) return c.text('Unauthorized', 401);
    const { StorageRepository } = deps();
    const messages = await StorageRepository.fetchUnprocessedMessages();
    return c.json(messages.map((m: any) => ({
      id: m.id, chatId: m.chatId, sender: m.sender, body: m.body,
      timestamp: m.timestamp instanceof Date ? m.timestamp.toISOString() : m.timestamp,
    })));
  });

  app.get('/api/runner/digests/latest', async (c) => {
    if (!requireSecret(c)) return c.text('Unauthorized', 401);
    const { StorageRepository } = deps();
    const chatId = c.req.query('chatId') || '';
    if (!chatId) return c.json({ error: 'chatId query required' }, 400);
    const digest = await StorageRepository.fetchLatestDigestByChatId(chatId);
    if (!digest) return c.json({ digest: null });
    return c.json({ digest: { summary: digest.summary, priority: digest.priority, suggestedReply: digest.suggestedReply } });
  });

  app.get('/api/runner/chat-notes', async (c) => {
    if (!requireSecret(c)) return c.text('Unauthorized', 401);
    const { StorageRepository } = deps();
    const chatId = c.req.query('chatId') || '';
    if (!chatId) return c.json({ error: 'chatId query required' }, 400);
    const note = await StorageRepository.getChatNote(chatId);
    return c.json({ content: note?.content || '' });
  });

  app.post('/api/runner/digests', async (c) => {
    if (!requireSecret(c)) return c.text('Unauthorized', 401);
    const { StorageRepository } = deps();
    const body = await readBody(c);
    if (!body.chatId || !body.summary) return c.json({ error: 'chatId + summary required' }, 400);
    const digest = await StorageRepository.saveDigest({
      chatId: body.chatId,
      chatName: body.chatName || body.chatId,
      summary: body.summary,
      priority: body.priority || 'medium',
      category: body.category || 'General',
      sentiment: body.sentiment || 'neutral',
      requiresFounder: !!body.requiresFounder,
      suggestedReply: body.suggestedReply || undefined,
    });
    broadcastLive(c, LiveEvent.Digests, { chatId: body.chatId });
    return c.json({ ok: true, id: digest.id });
  });

  app.post('/api/runner/tasks', async (c) => {
    if (!requireSecret(c)) return c.text('Unauthorized', 401);
    const { StorageRepository } = deps();
    const body = await readBody(c);
    if (!body.title) return c.json({ error: 'title required' }, 400);
    let deadline: Date | null = null;
    if (body.deadline) { const d = new Date(body.deadline); if (!isNaN(d.getTime())) deadline = d; }
    const task = await StorageRepository.createTask({
      title: body.title,
      owner: body.owner || 'Founder',
      status: body.status || 'PENDING',
      deadline,
      source: body.source || 'WHATSAPP',
      sourceId: body.sourceId || null,
    });
    broadcastLive(c, LiveEvent.Tasks);
    return c.json({ ok: true, id: task.id });
  });

  app.post('/api/runner/pending-items', async (c) => {
    if (!requireSecret(c)) return c.text('Unauthorized', 401);
    const { StorageRepository } = deps();
    const body = await readBody(c);
    if (!body.chatId || !body.description) return c.json({ error: 'chatId + description required' }, 400);
    let dueDate: Date | null = null;
    if (body.dueDate) { const d = new Date(body.dueDate); if (!isNaN(d.getTime())) dueDate = d; }
    const item = await StorageRepository.createChatPendingItem({
      chatId: body.chatId,
      chatName: body.chatName || body.chatId,
      description: body.description,
      dueDate,
    });
    broadcastLive(c, LiveEvent.PendingItems, { chatId: body.chatId });
    return c.json({ ok: true, id: item.id });
  });

  app.post('/api/runner/messages/mark-processed', async (c) => {
    if (!requireSecret(c)) return c.text('Unauthorized', 401);
    const { StorageRepository } = deps();
    const body = await readBody(c);
    const ids = Array.isArray(body.ids) ? body.ids.map(String).filter(Boolean) : [];
    if (!ids.length) return c.json({ ok: true, count: 0 });
    await StorageRepository.markMessagesProcessed(ids);
    broadcastLive(c, LiveEvent.Messages, { count: ids.length });
    return c.json({ ok: true, count: ids.length });
  });

  // ── morning-brief / eod-summary runner ───────────────────────────────────────
  app.get('/api/runner/brief-data', async (c) => {
    if (!requireSecret(c)) return c.text('Unauthorized', 401);
    const { StorageRepository, prisma } = deps();
    const [digests, tasks, pendingItems, emails, estimates] = await Promise.all([
      StorageRepository.fetchDigests(15),
      StorageRepository.fetchTasks(),
      StorageRepository.fetchOpenChatPendingItems(),
      StorageRepository.fetchUnprocessedEmails(),
      prisma.estimate.findMany({ where: { status: 'sent' }, include: { classification: true } }),
    ]);
    return c.json({ digests, tasks, pendingItems, emails, estimates });
  });

  app.post('/api/runner/founder-notes', async (c) => {
    if (!requireSecret(c)) return c.text('Unauthorized', 401);
    const { StorageRepository } = deps();
    const body = await readBody(c);
    if (!body.content) return c.json({ error: 'content required' }, 400);
    const note = await StorageRepository.saveFounderNote(String(body.content));
    broadcastLive(c, LiveEvent.FounderNotes);
    return c.json({ ok: true, id: note.id, createdAt: note.createdAt });
  });

  // ── email-brain-index runner ─────────────────────────────────────────────────
  app.post('/api/runner/emails', async (c) => {
    if (!requireSecret(c)) return c.text('Unauthorized', 401);
    const { StorageRepository } = deps();
    const body = await readBody(c);
    const emails = Array.isArray(body.emails) ? body.emails : [];
    let saved = 0;
    for (const e of emails) {
      if (!e.subject || !e.sender || !e.body) continue;
      await StorageRepository.storeEmail({ subject: e.subject, sender: e.sender, body: e.body });
      saved++;
    }
    if (saved > 0) broadcastLive(c, LiveEvent.Email);
    return c.json({ ok: true, count: saved });
  });

  app.get('/api/runner/brain/sources', async (c) => {
    if (!requireSecret(c)) return c.text('Unauthorized', 401);
    const { prisma } = deps();
    const cutoff = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
    const [messages, emails, digests, estimates, tasks] = await Promise.all([
      prisma.message.findMany({ where: { timestamp: { gte: cutoff } }, orderBy: { timestamp: 'desc' }, take: 500 }),
      prisma.email.findMany({ orderBy: { createdAt: 'desc' }, take: 300 }),
      prisma.digest.findMany({ orderBy: { createdAt: 'desc' }, take: 300 }),
      prisma.estimate.findMany({ include: { comments: true, classification: true }, orderBy: { lastSyncTime: 'desc' }, take: 500 }),
      prisma.task.findMany({ orderBy: { createdAt: 'desc' }, take: 300 }),
    ]);
    return c.json({ messages, emails, digests, estimates, tasks });
  });

  app.post('/api/runner/brain/context', async (c) => {
    if (!requireSecret(c)) return c.text('Unauthorized', 401);
    const body = await readBody(c);
    const rows = Array.isArray(body.rows) ? body.rows : [];
    const db = c.env.DB;
    if (!db || !db.batch) return c.json({ ok: true, count: 0 });
    const incoming = rows.filter((r: any) => r?.source && r?.sourceId && r?.content);
    const existing = new Map<string, any>();
    const bySource = new Map<string, any[]>();
    for (const r of incoming) {
      const key = String(r.source);
      if (!bySource.has(key)) bySource.set(key, []);
      bySource.get(key)!.push(r);
    }
    for (const [source, srows] of bySource) {
      for (let i = 0; i < srows.length; i += 80) {
        const chunk = srows.slice(i, i + 80).map((r: any) => String(r.sourceId));
        const ph = chunk.map(() => '?').join(',');
        try {
          const res = await db
            .prepare(`SELECT source, sourceId, content, metadata FROM "BrainContext" WHERE source = ? AND sourceId IN (${ph})`)
            .bind(source, ...chunk)
            .all();
          for (const r of res.results || []) existing.set(`${r.source}:${r.sourceId}`, r);
        } catch (e: any) {
          console.warn({ err: e?.message, source }, 'brain/context dedupe read failed — falling back to full upsert');
        }
      }
    }
    let upserted = 0;
    const stmts: any[] = [];
    for (const row of incoming) {
      const now = new Date();
      const prev = existing.get(`${row.source}:${row.sourceId}`);
      if (prev && prev.content === row.content && (prev.metadata ?? null) === (row.metadata || null)) continue;
      stmts.push(
        db
          .prepare(
            `INSERT INTO "BrainContext" (id, source, sourceId, entityName, content, metadata, indexedAt, eventDate)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(source, sourceId) DO UPDATE SET
               entityName = excluded.entityName,
               content = excluded.content,
               metadata = excluded.metadata,
               indexedAt = excluded.indexedAt,
               eventDate = excluded.eventDate`,
          )
          .bind(
            crypto.randomUUID(),
            row.source,
            row.sourceId,
            row.entityName || null,
            row.content,
            row.metadata || null,
            now.toISOString(),
            row.eventDate ? new Date(row.eventDate).toISOString() : now.toISOString(),
          ),
      );
      upserted++;
    }
    for (let i = 0; i < stmts.length; i += 100) {
      await db.batch(stmts.slice(i, i + 100));
    }
    if (upserted > 0) broadcastLive(c, LiveEvent.Brain);
    return c.json({ ok: true, count: upserted, skipped: incoming.length - upserted });
  });

  // ── Retired: bulk assignment + effort-sync (region model; 2026-10-22) ───────
  // Stubs only, so the GH workflows that still dispatch these (bulk-assign
  // manual tooling, every-15min effort-sync) keep answering 200 across the
  // deploy window. No writes. The bulk-assign UI is gone; regions derive from
  // the linked Customer Master client's district.
  app.post('/api/runner/estimates/bulk-assign', async (c) => {
    if (!requireSecret(c)) return c.text('Unauthorized', 401);
    return c.json({ ok: true, retired: true, message: 'Bulk assignment retired — region model (founder, 2026-10-22)' });
  });
  app.post('/api/runner/telecalling/effort-sync', async (c) => {
    if (!requireSecret(c)) return c.text('Unauthorized', 401);
    return c.json({ ok: true, retired: true, message: 'Effort sync retired — region model (founder, 2026-10-22)' });
  });

  // ── enquiry intake queue (GH intake runner, parallel-safe) ──────────────────
  // Per-enquiry done/claim markers in Setting (NOT a time watermark — parallel
  // runners completing out of order can never strand an enquiry):
  //   enquiry:intake:done:<id>  = updatedAt already processed (reprocesses
  //                               when the row gets newer than this)
  //   enquiry:intake:claim:<id> = runner claim instant (fresh < 10 min means
  //                               another runner owns it; stale claims are
  //                               ignored so crashed runs never block the queue)
  // GET pending: candidate rows for claiming (full rows, secret-gated).
  // Media is capped (4 images/enq, <=2M chars each) so the payload stays small;
  // oversized items are flagged mediaTruncated for the runner to note.
  const INTAKE_DONE = 'enquiry:intake:done:';
  const INTAKE_CLAIM = 'enquiry:intake:claim:';
  const CLAIM_TTL_MS = 10 * 60 * 1000;

  async function readSettingMap(db: any, keys: string[]): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    if (!db || keys.length === 0) return out;
    for (let i = 0; i < keys.length; i += 100) {
      const chunk = keys.slice(i, i + 100);
      try {
        const res = await db
          .prepare(`SELECT key, value FROM Setting WHERE key IN (${chunk.map(() => '?').join(',')})`)
          .bind(...chunk)
          .all();
        for (const r of (res as any).results ?? []) out.set(String((r as any).key), String((r as any).value ?? ''));
      } catch { /* best-effort */ }
    }
    return out;
  }

  function slimEnquiry(e: any): any {
    const MAX_IMAGE_CHARS = 2_000_000;
    const MAX_IMAGES = 4;
    const items = Array.isArray((e as any).items) ? (e as any).items : [];
    let images = 0;
    let mediaTruncated = false;
    const takeImage = (url: unknown, name?: unknown): { type: string; url: string; name?: string } | null => {
      if (typeof url !== 'string' || (!url.startsWith('data:image/') && !url.startsWith('http'))) return null;
      if (images >= MAX_IMAGES || url.length > MAX_IMAGE_CHARS) { mediaTruncated = true; return null; }
      images++;
      return name ? { type: 'image', url, name: String(name) } : { type: 'image', url };
    };
    // Enquiry-level photos first (unstructured intake), then per-item media.
    const enquiryImages: Array<{ type: string; url: string }> = [];
    try {
      // The D1 store returns imageUrls as a parsed array; older shapes may
      // carry the raw JSON string — accept both (a String(array) is NOT
      // valid JSON, so guessing wrong silently drops every image).
      const raw = (e as any).imageUrls;
      const rawUrls = Array.isArray(raw) ? raw : (raw ? JSON.parse(String(raw)) : []);
      for (const u of (Array.isArray(rawUrls) ? rawUrls : []).slice(0, MAX_IMAGES)) {
        const kept = takeImage(typeof u === 'string' ? u : (u as any)?.url);
        if (kept) enquiryImages.push(kept);
      }
    } catch { /* imageUrls unparseable — item media still flows */ }
    const slimItems = items.slice(0, 30).map((it: any) => {
      const media = Array.isArray(it?.media) ? it.media : [];
      const kept: Array<{ type: string; url: string; name?: string }> = [];
      for (const m of media) {
        if (m?.type !== 'image') continue;
        const k = takeImage(m?.url, m?.name);
        if (k) kept.push(k);
        else if (typeof m?.url === 'string') mediaTruncated = true;
      }
      return { name: String(it?.name ?? ''), qty: String(it?.qty ?? ''), spec: String(it?.spec ?? ''), media: kept };
    });
    // AI bulk-add (detail-view "Add via AI"): unstructured specs awaiting the
    // vision split. The runner uses this as its Stage-A text instead of the
    // enquiry description (item specs are otherwise invisible to the router).
    const aiBulkText = items
      .filter((it: any) => it?.aiPending === true)
      .map((it: any) => String(it?.spec ?? '').trim())
      .filter(Boolean)
      .join('\n\n')
      .slice(0, 3000);
    return { ...(e as any), items: slimItems, enquiryImages, mediaTruncated, aiBulkText };
  }

  // POST /api/runner/enquiries/consolidate-ai-flags — idempotent backfill:
  // legacy per-spec AI flags for one item+product become ONE consolidated flag.
  app.post('/api/runner/enquiries/consolidate-ai-flags', async (c) => {
    if (!requireSecret(c)) return c.text('Unauthorized', 401);
    const body = await readBody(c);
    const store = createEnquiryStore(c.env);
    const result = await consolidateAiSpecFlagsInStore(c.env as any, store, { apply: body?.apply === true });
    if (result.apply && result.changedEnquiries > 0) {
      try { broadcastLive(c, LiveEvent.Enquiries); } catch { /* live nudge never fails */ }
    }
    return c.json(result);
  });

  // POST /api/runner/enquiries/reclassify — dry-run/apply AI catalogue
  // reclassification for explicit enquiry ids (runner secret gated).
  app.post('/api/runner/enquiries/reclassify', async (c) => {
    if (!requireSecret(c)) return c.text('Unauthorized', 401);
    const body = await readBody(c);
    const ids = (Array.isArray(body?.ids) ? body.ids : [])
      .map((v: any) => String(v ?? '').trim())
      .filter(Boolean)
      .slice(0, 100);
    if (ids.length === 0) return c.json({ error: 'ids required' }, 400);
    const store = createEnquiryStore(c.env);
    const result = await reclassifyEnquiries(c.env as any, store, ids, {
      apply: body?.apply === true,
      withMissing: body?.withMissing === true,
    });
    if (body?.apply === true && result.totalChanged > 0) {
      try { broadcastLive(c, LiveEvent.Enquiries); } catch { /* live nudge never fails */ }
    }
    return c.json(result);
  });

  app.get('/api/runner/enquiry-intake/pending', async (c) => {
    if (!requireSecret(c)) return c.text('Unauthorized', 401);
    const limit = Math.min(50, Math.max(1, Math.floor(Number(c.req.query('limit')) || 20)));
    const store = createEnquiryStore(c.env);
    // Scan newest-first for candidates (cap the scan; the queue drains over ticks).
    const candidates: any[] = [];
    let offset = 0;
    for (let page = 0; page < 4 && candidates.length < limit * 4; page++) {
      const res = await store.listEnquiriesPaged(offset, 50);
      if (res.rows.length === 0) break;
      candidates.push(...((res.rows as any[]) ?? []));
      offset += res.rows.length;
      if (offset >= (res as any).total) break;
    }
    const now = Date.now();
    const keys: string[] = [];
    for (const e of candidates) {
      keys.push(INTAKE_DONE + String((e as any).id), INTAKE_CLAIM + String((e as any).id));
    }
    const markers = await readSettingMap((c.env as any).DB, keys);
    const rows: any[] = [];
    for (const e of candidates) {
      if (rows.length >= limit) break;
      const id = String((e as any).id);
      const updatedAt = String((e as any).updatedAt ?? (e as any).createdAt ?? '');
      const done = markers.get(INTAKE_DONE + id);
      if (done && done >= updatedAt) continue;
      const claim = markers.get(INTAKE_CLAIM + id);
      if (claim && now - new Date(claim).getTime() < CLAIM_TTL_MS) continue;
      rows.push(slimEnquiry(e));
    }
    return c.json({ rows });
  });

  // POST claim: stake out ids for this runner (best-effort, idempotent).
  app.post('/api/runner/enquiry-intake/claim', async (c) => {
    if (!requireSecret(c)) return c.text('Unauthorized', 401);
    const body = await readBody(c);
    const ids = (Array.isArray(body?.ids) ? body.ids : []).map((v: any) => String(v ?? '')).filter(Boolean).slice(0, 25);
    if (ids.length === 0) return c.json({ claimed: [] });
    const now = new Date().toISOString();
    const db = (c.env as any).DB;
    const claimed: string[] = [];
    const markers = await readSettingMap(db, ids.map((id) => INTAKE_CLAIM + id));
    const stmts: any[] = [];
    for (const id of ids) {
      const claim = markers.get(INTAKE_CLAIM + id);
      if (claim && Date.now() - new Date(claim).getTime() < CLAIM_TTL_MS) continue;
      stmts.push(
        db.prepare(`INSERT INTO Setting(key, value, updatedAt) VALUES(?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updatedAt = excluded.updatedAt`)
          .bind(INTAKE_CLAIM + id, now, now),
      );
      claimed.push(id);
    }
    for (let i = 0; i < stmts.length; i += 50) {
      try {
        await db.batch(stmts.slice(i, i + 50));
      } catch { /* best-effort */ }
    }
    return c.json({ claimed });
  });

  // POST result: applies vision-extraction output. Fill-empty-only semantics:
  // structured fields only when blank, items only when the row has none,
  // suggestions + missing slots go to KV for the sales UI. Never prices.
  app.post('/api/runner/enquiry-intake/result', async (c) => {
    if (!requireSecret(c)) return c.text('Unauthorized', 401);
    const body = await readBody(c);
    const enquiryId = String(body?.enquiryId ?? '');
    if (!enquiryId) return c.json({ error: 'enquiryId required' }, 400);
    const store = createEnquiryStore(c.env);
    const { applyIntakeBulkResult } = await import('../../modules/enquiries/update');
    // On the row as it is now; a failed write answers 5xx so the runner retries.
    let updates: Record<string, any> = {};
    const existing: any = await mutateEnquiry(store, enquiryId, (existing: any) => {
      updates = {};
      for (const f of ['title', 'clientCompany', 'contactName', 'contactEmail', 'contactPhone', 'location', 'sourceLead']) {
        const v = String((body.fields as any)?.[f] ?? '').trim();
        if (!v || String(existing[f] ?? '').trim()) continue;
        // "Lead of <agent>" is the owning salesperson, not a lead source —
        // drop anything that smells like an agent reference.
        if (f === 'sourceLead' && /sales|lead\s*of|agent/i.test(v)) continue;
        (updates as any)[f] = v.slice(0, 300);
      }
      const incomingItems = Array.isArray(body.items) ? body.items : [];
      const existingItems = Array.isArray(existing.items) ? existing.items : [];
      if (existingItems.length === 0 && incomingItems.length > 0) {
        (updates as any).items = incomingItems.slice(0, 50).map((it: any) => ({
          name: String(it?.name ?? '').slice(0, 300),
          qty: String(it?.qty ?? '').slice(0, 120),
          spec: String(it?.spec ?? '').slice(0, 2000),
          media: [],
          ...(it?.category ? { category: String(it.category).slice(0, 120) } : {}),
          ...(it?.verbatim ? { verbatim: String(it.verbatim).slice(0, 500) } : {}),
        }));
      } else {
        // AI bulk-add merge: replace `aiPending` raw items with the
        // vision-split lines (deduped, photos carried over). Null = none
        // pending, row untouched.
        const merged = applyIntakeBulkResult(existingItems, incomingItems);
        if (merged) (updates as any).items = merged;
        else if (incomingItems.length > 0 && existingItems.length > 0) {
          // No aiPending row on the stored enquiry — the router lines are
          // discarded and the row is untouched. Logs here (not silently)
          // so a dropped Add-via-AI flag is visible in `wrangler tail`.
          console.log(`intake-result ${enquiryId}: ${incomingItems.length} lines discarded, no aiPending item stored`);
        }
      }
      // A finalized row given fresh undecided loop items (bulk-split lines
      // carry no decision) must drop back to rates_received — otherwise the
      // Management panel stays locked with items nobody can save (Enquiry 5).
      // Fully-decided rows stay finalized.
      if (String((existing as any)?.rateStatus ?? '') === 'finalized') {
        const mergedItems = Array.isArray((updates as any).items) ? (updates as any).items : existingItems;
        const loop = mergedItems.filter((it: any) => !it?.specIssue && !it?.rateAvailable && !it?.internalRates);
        const done = loop.filter((it: any) => it?.finalRate !== undefined && it?.finalRate !== null && Number.isFinite(Number(it?.finalRate)));
        const loopDone = loop.length === 0 ? mergedItems.length > 0 : done.length === loop.length;
        if (!loopDone) (updates as any).rateStatus = 'rates_received';
      }
      return updates;
    });
    if (!existing) return c.json({ error: 'not found' }, 404);
    const updated: any = existing;
    try {
      await cacheSet(`enquiry:intake:${enquiryId}`, {
        at: new Date().toISOString(),
        suggestions: Array.isArray(body.suggestions) ? body.suggestions.slice(0, 25) : [],
        missing: Array.isArray(body.missing) ? body.missing.slice(0, 25).map((s: any) => String(s).slice(0, 300)) : [],
        candidates: Array.isArray(body.candidates) ? body.candidates.slice(0, 10) : [],
      }, 7 * 24 * 60 * 60 * 1000);
    } catch { /* best-effort */ }
    // Mark done at the post-write updatedAt (edits landing after our write
    // stay newer and reprocess); release our claim with an expired stamp.
    const doneAt = String((updated as any)?.updatedAt ?? existing.updatedAt ?? new Date().toISOString());
    const nowIso = new Date().toISOString();
    const expired = new Date(Date.now() - CLAIM_TTL_MS - 1000).toISOString();
    try {
      await (c.env as any).DB.batch([
        (c.env as any).DB.prepare(
          `INSERT INTO Setting(key, value, updatedAt) VALUES(?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updatedAt = excluded.updatedAt`,
        ).bind(INTAKE_DONE + enquiryId, doneAt, nowIso),
        (c.env as any).DB.prepare(
          `INSERT INTO Setting(key, value, updatedAt) VALUES(?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updatedAt = excluded.updatedAt`,
        ).bind(INTAKE_CLAIM + enquiryId, expired, nowIso),
      ]);
    } catch { /* best-effort */ }
    if (Object.keys(updates).length > 0) {
      try {
        await cacheDel('enquiry-tracker:data');
      } catch { /* best-effort */ }
      notifyLive(c, { type: LiveEvent.Enquiries });
    }
    return c.json({ ok: true, appliedFields: Object.keys(updates).filter((k) => k !== 'items'), appliedItems: (updates as any).items?.length ?? 0 });
  });
}