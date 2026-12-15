// ─────────────────────────────────────────────────────────────────────────────
// routes/notifications.ts — the bell panel (the INBOX only, P3-8).
//
// Reads (any approved login): own in-app notifications from `core_notification`,
// newest first, hard cap 200 — the "audit visible from the frontend" limit.
// Writes: mark one read, mark all read. Root may read another person's inbox
// with ?employeeKey=.
//
// The rule console that used to live here (author/dry-run/run rules, palette,
// AI prompt, schema) is RETIRED: coverage is authored in the Admin Management
// console (`/api/ops/*`) over the `core_log` ledger. See
// OPERATIONS_PLATFORM_PLAN.md §12 and §14.
import type { Hono } from 'hono';
import { notifyLive, LiveEvent, type Bindings } from '../context';
import { getViewerMe } from '../viewer';
import { writeError } from '../http';
import { markNotificationRead } from '../../modules/core/notify';
import { enrichWithLevels, getNotificationRow, loadLevels, readPanel, unreadCount } from '../../modules/inbox/read';
import { resolveEmployeeKey } from '../../modules/ops/identity';

const PANEL_LIMIT = 200;

function dbOf(c: any): any {
  return (c.env as any)?.DB;
}

function canAuthor(me: any): boolean {
  return !!me && (me.isRoot === true || me.isAdmin === true);
}

/** HR employee key for the viewer — the inbox's own id (never the auth id). */
async function myEmployeeKey(db: any, me: any): Promise<string> {
  if (!me?.user?.id) return '';
  return resolveEmployeeKey(db, me, me.user.email ?? '');
}

export function registerNotificationRoutes(app: Hono<{ Bindings: Bindings }>): void {
  // ── Panel: the inbox ──────────────────────────────────────────────────────
  app.get('/api/notifications', async (c) => {
    try {
      const me = await getViewerMe(c);
      if (!me) return c.json({ error: 'Authentication required' }, 401);
      const db = dbOf(c);
      if (!db) return c.json({ notifications: [], unread: 0, levels: [] });
      const levels = await loadLevels(db);
      const requested = String(c.req.query('employeeKey') ?? '').trim();
      const employeeKey = me.isRoot && requested ? requested : await myEmployeeKey(db, me);
      if (!employeeKey) {
        // An unlinked login has no inbox yet — never an error.
        return c.json({ notifications: [], unread: 0, levels, employeeKey: '', canAuthor: canAuthor(me), unlinked: true });
      }
      const status = String(c.req.query('status') ?? 'all');
      const level = Number(c.req.query('level') ?? 0) || null;
      const limit = Math.min(PANEL_LIMIT, Math.max(1, Number(c.req.query('limit') ?? PANEL_LIMIT) || PANEL_LIMIT));
      const [panel, unread] = await Promise.all([
        readPanel(db, employeeKey, {
          status: status === 'unread' ? 'unread' : status === 'read' ? 'read' : 'all',
          level,
          limit,
        }),
        unreadCount(db, employeeKey),
      ]);
      return c.json({
        notifications: enrichWithLevels(panel, levels),
        unread,
        levels,
        employeeKey,
        canAuthor: canAuthor(me),
        limit: PANEL_LIMIT,
      });
    } catch (e) {
      return writeError(c, e, 'notifications unavailable');
    }
  });

  app.post('/api/notifications/:id/read', async (c) => {
    try {
      const me = await getViewerMe(c);
      if (!me) return c.json({ error: 'Authentication required' }, 401);
      const db = dbOf(c);
      const row = await getNotificationRow(db, c.req.param('id') ?? '');
      if (!row) return c.json({ error: 'no such notification' }, 404);
      const employeeKey = await myEmployeeKey(db, me);
      if (!me.isRoot && (!employeeKey || row.employeeId !== employeeKey)) return c.json({ error: 'not yours' }, 403);
      await markNotificationRead(row.id);
      notifyLive(c, { type: LiveEvent.Notifications });
      return c.json({ ok: true });
    } catch (e) {
      return writeError(c, e, 'mark-read failed');
    }
  });

  app.post('/api/notifications/read-all', async (c) => {
    try {
      const me = await getViewerMe(c);
      if (!me) return c.json({ error: 'Authentication required' }, 401);
      const db = dbOf(c);
      const employeeKey = await myEmployeeKey(db, me);
      if (!employeeKey) return c.json({ ok: true, read: 0 });
      const unread = await readPanel(db, employeeKey, { status: 'unread', limit: PANEL_LIMIT });
      let read = 0;
      for (const n of unread) {
        if (await markNotificationRead(n.id)) read++;
      }
      notifyLive(c, { type: LiveEvent.Notifications });
      return c.json({ ok: true, read });
    } catch (e) {
      return writeError(c, e, 'mark-all failed');
    }
  });

  /** Legacy shape (kept for the old /work screen): own unread only. */
  app.get('/api/notifications/unread-count', async (c) => {
    try {
      const me = await getViewerMe(c);
      if (!me) return c.json({ error: 'Authentication required' }, 401);
      const db = dbOf(c);
      const employeeKey = await myEmployeeKey(db, me);
      return c.json({ unread: employeeKey ? await unreadCount(db, employeeKey) : 0 });
    } catch (e) {
      return writeError(c, e, 'count failed');
    }
  });
}