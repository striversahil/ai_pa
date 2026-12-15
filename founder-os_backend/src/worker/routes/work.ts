// ─────────────────────────────────────────────────────────────────────────────
// routes/work.ts — the Work engine's HTTP surface (My · Team · Department ·
// Founder) + the task lifecycle. Worker-only (Express is frozen).
//
// The task master is `core_action`; a transition is a CORE write and lives in
// modules/core/projectors.ts#transitionTask. This module is the orchestrator:
// resolve the viewer's scope, delegate the write, record the sidecar timestamps,
// push a live hint. Projection still runs lazily on the My/Team reads.
// ─────────────────────────────────────────────────────────────────────────────
import type { Hono } from 'hono';
import { authStore, deps, getMe, notifyLive, LiveEvent, readSessionCookie, type Bindings } from '../context';
import { readBody } from '../http';
import { resolveCaller } from '../../modules/core/permissions';
import { projectEstimateFollowups, sweepEscalationsLogOnly, transitionTask } from '../../modules/core/projectors';
import { canActOnTask, recordTransitionMeta, resolveWorkView, shapeWorkAction, type WorkView } from '../../modules/ops/work';
import { notifyAndBroadcast } from '../../modules/ops/notify';

const VIEWS: WorkView[] = ['my', 'team', 'department', 'founder'];

async function employeeNames(p: any, ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!ids.length) return out;
  try {
    const rows: any[] = await p.coreEmployee.findMany({ where: { id: { in: [...new Set(ids)] } } });
    for (const r of rows) out.set(r.id, r.fullName || r.displayName || r.id);
  } catch { /* names best-effort */ }
  return out;
}

export function registerWorkRoutes(app: Hono<{ Bindings: Bindings }>): void {
  const viewer = async (c: any) => {
    const me = await getMe(authStore(c), readSessionCookie(c.req.header('cookie') ?? null));
    if (!me) return { me: null as any, error: c.json({ error: 'Authentication required' }, 401) };
    return { me, error: null as any };
  };

  app.get('/api/work/my', async (c) => {
    const v = await viewer(c);
    if (v.error) return v.error;
    try {
      const { prisma } = deps();
      const caller = await resolveCaller(prisma as any, v.me.user?.id ?? null, v.me);
      if (!caller.employeeId) return c.json({ actions: [], scope: caller.scope });
      const [projection, sweep] = await Promise.all([
        projectEstimateFollowups(prisma as any),
        sweepEscalationsLogOnly(prisma as any, [caller.employeeId]),
      ]);
      const rows: any[] = await (prisma as any).coreAction.findMany({
        where: { status: 'OPEN', assigneeId: caller.employeeId },
        orderBy: { createdAt: 'desc' },
        take: 200,
      }).catch(() => []);
      const names = await employeeNames(prisma as any, rows.map((r) => r.assigneeId).filter(Boolean));
      return c.json({ actions: rows.map((r) => shapeWorkAction(r, names)), scope: caller.scope, projection, sweep });
    } catch (e: any) {
      return c.json({ error: e?.message ?? 'work queue unavailable' }, 500);
    }
  });

  app.get('/api/work/team', async (c) => {
    const v = await viewer(c);
    if (v.error) return v.error;
    try {
      const { prisma } = deps();
      const caller = await resolveCaller(prisma as any, v.me.user?.id ?? null, v.me);
      await projectEstimateFollowups(prisma as any);
      let where: any = { status: 'OPEN' };
      if (caller.scope === 'OWN') {
        if (!caller.employeeId) return c.json({ actions: [], scope: caller.scope });
        where = { ...where, assigneeId: caller.employeeId };
      } else if (caller.scope === 'TEAM') {
        where = { ...where, assigneeId: { in: caller.visibleEmployeeIds } };
      }
      const rows: any[] = await (prisma as any).coreAction.findMany({ where, orderBy: { createdAt: 'desc' }, take: 300 }).catch(() => []);
      const sweepIds = caller.scope === 'ALL' || caller.scope === 'DEPARTMENT'
        ? [...new Set(rows.map((r) => r.assigneeId).filter(Boolean))]
        : caller.visibleEmployeeIds;
      const sweep = await sweepEscalationsLogOnly(prisma as any, sweepIds);
      const names = await employeeNames(prisma as any, rows.map((r) => r.assigneeId).filter(Boolean));
      return c.json({ actions: rows.map((r) => shapeWorkAction(r, names)), scope: caller.scope, sweep });
    } catch (e: any) {
      return c.json({ error: e?.message ?? 'team queue unavailable' }, 500);
    }
  });

  /** The four scoped queues: My · Team · Department · Founder (§8.4). */
  app.get('/api/work/queue', async (c) => {
    const v = await viewer(c);
    if (v.error) return v.error;
    try {
      const { prisma } = deps();
      const caller = await resolveCaller(prisma as any, v.me.user?.id ?? null, v.me);
      const requested = String(c.req.query('view') ?? 'my') as WorkView;
      const view = VIEWS.includes(requested) ? requested : 'my';
      const resolved = await resolveWorkView(prisma as any, caller, view);
      if (!resolved) return c.json({ error: 'This view is not available to you' }, 403);
      const rows: any[] = await (prisma as any).coreAction
        .findMany({ where: resolved.where, orderBy: { createdAt: 'desc' }, take: 300 })
        .catch(() => []);
      const names = await employeeNames(prisma as any, rows.map((r) => r.assigneeId).filter(Boolean));
      return c.json({ view, scope: resolved.scope, count: rows.length, actions: rows.map((r) => shapeWorkAction(r, names)) });
    } catch (e: any) {
      return c.json({ error: e?.message ?? 'work view unavailable' }, 500);
    }
  });

  /** Lifecycle: acknowledged · started · completed · blocked · cancelled · reopen. */
  app.post('/api/work/actions/:id/transition', async (c) => {
    const v = await viewer(c);
    if (v.error) return v.error;
    try {
      const { prisma } = deps();
      const p = prisma as any;
      const caller = await resolveCaller(p, v.me.user?.id ?? null, v.me);
      const body = await readBody<{ to?: string; note?: string }>(c);
      const action: any = await p.coreAction.findUnique({ where: { id: c.req.param('id') ?? '' } }).catch(() => null);
      if (!action) return c.json({ error: 'no such task' }, 404);
      if (!canActOnTask(caller, action.assigneeId)) return c.json({ error: 'not your task' }, 403);
      const result = await transitionTask(p, {
        actionId: action.id,
        to: String(body.to ?? ''),
        by: caller.employeeId ?? v.me.user?.id ?? null,
        note: body.note ?? null,
      });
      if (!result.ok) return c.json({ error: result.error ?? 'illegal transition', from: result.from }, 409);
      await recordTransitionMeta(c.env, action.id, result.to);
      // Completing someone else's task tells its owner.
      if (result.to === 'DONE' && action.assigneeId && action.assigneeId !== caller.employeeId) {
        await notifyAndBroadcast(c.env, [{
          employeeId: String(action.assigneeId),
          title: 'Task marked done',
          body: `${String(action.title ?? 'A task').slice(0, 120)} — completed by ${caller.employeeId ?? 'a manager'}.`,
          entityType: 'core_action', entityId: action.id, actionId: action.id,
        }], caller.employeeId ?? null, { waitUntil: (x) => c.executionCtx?.waitUntil?.(x) });
      }
      notifyLive(c, { type: LiveEvent.Tasks, actionId: action.id, to: result.to });
      const row: any = await p.coreAction.findUnique({ where: { id: action.id } }).catch(() => null);
      const names = await employeeNames(p, row?.assigneeId ? [row.assigneeId] : []);
      return c.json({ ok: true, from: result.from, to: result.to, action: row ? shapeWorkAction(row, names) : null });
    } catch (e: any) {
      return c.json({ error: e?.message ?? 'transition failed' }, 500);
    }
  });

  /** Back-compat: the old "complete" URL is the DONE transition. */
  app.post('/api/work/actions/:id/complete', async (c) => {
    const v = await viewer(c);
    if (v.error) return v.error;
    try {
      const { prisma } = deps();
      const p = prisma as any;
      const caller = await resolveCaller(p, v.me.user?.id ?? null, v.me);
      const action: any = await p.coreAction.findUnique({ where: { id: c.req.param('id') ?? '' } }).catch(() => null);
      if (!action) return c.json({ error: 'no such open action' }, 404);
      if (!canActOnTask(caller, action.assigneeId)) return c.json({ error: 'not your action' }, 403);
      const result = await transitionTask(p, { actionId: action.id, to: 'DONE', by: caller.employeeId ?? 'manager' });
      if (!result.ok) return c.json({ error: result.error ?? 'illegal transition', from: result.from }, 409);
      await recordTransitionMeta(c.env, action.id, result.to);
      if (action.assigneeId && action.assigneeId !== caller.employeeId) {
        await notifyAndBroadcast(c.env, [{
          employeeId: String(action.assigneeId),
          title: 'Follow-up marked done',
          body: `${String(action.title ?? 'A follow-up').slice(0, 120)} — completed by ${caller.employeeId ?? 'a manager'}.`,
          entityType: 'core_action', entityId: action.id, actionId: action.id,
        }], caller.employeeId ?? null, { waitUntil: (x) => c.executionCtx?.waitUntil?.(x) });
      }
      notifyLive(c, { type: LiveEvent.Tasks, actionId: action.id, to: 'DONE' });
      const row: any = await p.coreAction.findUnique({ where: { id: action.id } }).catch(() => null);
      const names = await employeeNames(p, row?.assigneeId ? [row.assigneeId] : []);
      return c.json({ action: row ? shapeWorkAction(row, names) : null });
    } catch (e: any) {
      return c.json({ error: e?.message ?? 'complete failed' }, 500);
    }
  });
}