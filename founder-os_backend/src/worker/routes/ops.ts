// routes/ops.ts — the Notification & Task Admin Management API (Phase 3).
//
// One surface, two jobs: READ the resolution ledger (grouped unclassified queue,
// coverage ledger + KPI, the ledger trail) and AUTHOR coverage (the rule the
// dispatcher reads). The console is a UI over this store — never a second rule
// system (§12.4).
//
// Gate: `requireAdminScope` — cross-department by nature, so never visible below
// management. Payloads in the queue are already redacted at write time.
import type { Hono } from 'hono';
import type { Bindings } from '../context';
import { adminGuard } from '../context';
import { readBody, writeError } from '../http';
import { getViewerMe } from '../viewer';
import { commit } from '../../shared/commit';
import { writeLog } from '../../shared/core-log';
import { parsePageQuery } from '../../shared/paging';
import type { Condition } from '../../modules/ops/conditions';
import { normalizeRuleInput, ruleStatements, validateRuleInput, type Rule, type RuleInput } from '../../modules/ops/rules';
import { pilotPreview } from '../../modules/ops/pilot/preview';
import { listRecorded } from '../../modules/ops/recorded';
import { backfillRule, listUnclassifiedGroups } from '../../modules/ops/queue';
import { coverageKpi, getRuleForEdit, listCoverage, listRulesPage, listTrail, previewCondition, ruleEffects } from '../../modules/ops/api';
import { listAssignmentExceptions, listOpenWork } from '../../modules/ops/work-api';
import { ruleBackfilledEntry, ruleSavedEntry } from '../../modules/ops/audit';

/** Kick the one-shot silent backfill off the response (§6.4). */
function runBackfill(c: any, rule: Rule, actorId: string): void {
  const work = (async () => {
    try {
      const result = await backfillRule(c.env, rule);
      await writeLog(c.env.DB, ruleBackfilledEntry(rule, actorId, result));
    } catch {
      /* backfill is a one-shot job, never a save failure */
    }
  })();
  if (c.executionCtx?.waitUntil) c.executionCtx.waitUntil(work);
  else void work;
}

export function registerOpsRoutes(app: Hono<{ Bindings: Bindings }>): void {
  // ── Read: the grouped unclassified queue (§12.1) ──────────────────────────
  app.get('/api/ops/unclassified/recorded', async (c) => {
    const denied = await adminGuard(c);
    if (denied) return denied;
    try {
      const req = parsePageQuery((k) => c.req.query(k));
      return c.json(await listRecorded(c.env.DB, req, Number(c.req.query('until')), c.req.query('kind') ?? '', c.req.query('cursor') === '1'));
    } catch (e) {
      return writeError(c, e, 'could not load recorded events');
    }
  });

  app.get('/api/ops/unclassified', async (c) => {
    const denied = await adminGuard(c);
    if (denied) return denied;
    try {
      const req = parsePageQuery((k) => c.req.query(k));
      const sort = c.req.query('sort') === 'recent' ? 'recent' : 'count';
      const eventType = String(c.req.query('eventType') ?? '').trim();
      return c.json(await listUnclassifiedGroups(c.env.DB, req, sort, eventType));
    } catch (e) {
      return writeError(c, e, 'could not load unclassified events');
    }
  });

  // ── Read: the coverage ledger + the honest KPI (§6, §13) ──────────────────
  app.get('/api/ops/coverage', async (c) => {
    const denied = await adminGuard(c);
    if (denied) return denied;
    try {
      const req = parsePageQuery((k) => c.req.query(k));
      const eventType = String(c.req.query('eventType') ?? '').trim();
      const [page, kpi] = await Promise.all([listCoverage(c.env.DB, req, eventType), coverageKpi(c.env.DB)]);
      return c.json({ ...page, kpi });
    } catch (e) {
      return writeError(c, e, 'could not load coverage');
    }
  });

  // ── Read: live work + needs-assignment (§12.3, P3-6) ──────────────────────
  app.get('/api/ops/work', async (c) => {
    const denied = await adminGuard(c);
    if (denied) return denied;
    try {
      const req = parsePageQuery((k) => c.req.query(k));
      const [work, exceptions] = await Promise.all([
        listOpenWork(c.env.DB, req),
        listAssignmentExceptions(c.env.DB),
      ]);
      return c.json({ ...work, exceptions });
    } catch (e) {
      return writeError(c, e, 'could not load the work queue');
    }
  });

  // ── Read: authored rules + one rule's effects inspector (§6.3) ────────────
  app.get('/api/ops/rules', async (c) => {
    const denied = await adminGuard(c);
    if (denied) return denied;
    try {
      const req = parsePageQuery((k) => c.req.query(k));
      const eventType = String(c.req.query('eventType') ?? '').trim();
      return c.json(await listRulesPage(c.env.DB, req, eventType));
    } catch (e) {
      return writeError(c, e, 'could not load rules');
    }
  });

  app.get('/api/ops/rules/:id/effects', async (c) => {
    const denied = await adminGuard(c);
    if (denied) return denied;
    try {
      const limit = Number(c.req.query('limit') ?? 20);
      return c.json({ rows: await ruleEffects(c.env.DB, c.req.param('id'), limit) });
    } catch (e) {
      return writeError(c, e, 'could not load rule effects');
    }
  });

  // ── Read: the ledger trail behind a group (§12.1 full envelope) ───────────
  app.get('/api/ops/events/trail', async (c) => {
    const denied = await adminGuard(c);
    if (denied) return denied;
    try {
      const raw = Number(c.req.query('limit'));
      const limit = Number.isFinite(raw) && raw > 0 ? Math.min(Math.floor(raw), 200) : 50;
      return c.json(
        await listTrail(c.env.DB, {
          eventType: String(c.req.query('eventType') ?? '').trim(),
          entityType: String(c.req.query('entityType') ?? '').trim(),
          entityId: String(c.req.query('entityId') ?? '').trim(),
          before: String(c.req.query('before') ?? '').trim(),
          limit,
        }),
      );
    } catch (e) {
      return writeError(c, e, 'could not load the event trail');
    }
  });

  // ── Preview: "applies to N now" without writing anything (§12.2) ─────────
  app.post('/api/ops/pilot/preview', async (c) => {
    const denied = await adminGuard(c);
    if (denied) return denied;
    try {
      return c.json(await pilotPreview(c.env.DB, await readBody(c)));
    } catch (e) {
      if (e instanceof Error && e.message === 'Invalid preview') return c.json({error: e.message},400);
      return writeError(c,e,'Could not preview sourcing work');
    }
  });

  app.post('/api/ops/preview', async (c) => {
    const denied = await adminGuard(c);
    if (denied) return denied;
    try {
      const body = await readBody<{ eventType?: string; condition?: Condition }>(c);
      const eventType = String(body.eventType ?? '').trim();
      if (!eventType) return c.json({ error: 'eventType is required' }, 400);
      return c.json(await previewCondition(c.env.DB, eventType, body.condition ?? {}));
    } catch (e) {
      return writeError(c, e, 'could not preview the condition');
    }
  });

  // ── Write: create or edit a coverage rule (atomic + audited) ─────────────
  app.post('/api/ops/rules', async (c) => {
    const denied = await adminGuard(c);
    if (denied) return denied;
    try {
      const me = await getViewerMe(c);
      if (!me) return c.json({ error: 'Authentication required' }, 401);
      const body = await readBody<RuleInput & { applyBackfill?: boolean }>(c);
      const err = validateRuleInput(body);
      if (err) return c.json({ error: err }, 400);
      const existing = body.id ? await getRuleForEdit(c.env.DB, body.id) : null;
      if (body.id && !existing) return c.json({ error: 'rule not found' }, 404);
      const rule = normalizeRuleInput(body, existing);
      const actorId = String(me.user?.id ?? '');
      await commit(c, [ruleSavedEntry(rule, actorId, !existing)], ruleStatements(c.env.DB, rule, actorId, existing));
      if (body.applyBackfill) runBackfill(c, rule, actorId);
      return c.json({ ok: true, rule });
    } catch (e) {
      return writeError(c, e, 'could not save the rule');
    }
  });

  // ── Write: retire a rule (disable + drop its coverage; versions stay) ────
  app.delete('/api/ops/rules/:id', async (c) => {
    const denied = await adminGuard(c);
    if (denied) return denied;
    try {
      const me = await getViewerMe(c);
      if (!me) return c.json({ error: 'Authentication required' }, 401);
      const existing = await getRuleForEdit(c.env.DB, c.req.param('id'));
      if (!existing) return c.json({ error: 'rule not found' }, 404);
      const rule = normalizeRuleInput({ ...existing, id: existing.id, enabled: false, actions: existing.actions }, existing);
      const actorId = String(me.user?.id ?? '');
      await commit(c, [ruleSavedEntry(rule, actorId, false)], ruleStatements(c.env.DB, rule, actorId, existing));
      return c.json({ ok: true, rule });
    } catch (e) {
      return writeError(c, e, 'could not retire the rule');
    }
  });
}