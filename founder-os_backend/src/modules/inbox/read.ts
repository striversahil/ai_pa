// modules/inbox/read.ts — the bell panel reads ONE table: `core_notification`.
//
// The retired engine kept a `hlp_notification_delivery` sidecar for level/colour/
// metric metadata. P3-8 deleted that table, so the panel now reads the canonical
// inbox directly (the only writer is still modules/core/notify.ts#notifyUsers).
// Historical rows lose their engine-assigned level and render the default level —
// the message itself, the entity link and the read state all survive.
import type { NotificationLevelDef, NotificationPanelItem } from './types';
import { levelDefOf, normalizeLevels } from './levels';

const PANEL_MAX = 200;

async function all(db: any, sql: string, ...params: any[]): Promise<any[]> {
  const stmt = db.prepare(sql);
  const bound = params.length && typeof stmt.bind === 'function' ? stmt.bind(...params) : stmt;
  const res: any = await bound.all();
  return (res?.results ?? []) as any[];
}

async function first(db: any, sql: string, ...params: any[]): Promise<any | null> {
  const stmt = db.prepare(sql);
  const bound = params.length && typeof stmt.bind === 'function' ? stmt.bind(...params) : stmt;
  return (await bound.first()) ?? null;
}

/** The live palette (Setting `notifications:levels`), falling back to the default. */
export async function loadLevels(db: any): Promise<NotificationLevelDef[]> {
  if (!db?.prepare) return normalizeLevels(null);
  const rows = await all(db, `SELECT "value" FROM "Setting" WHERE "key" = ?`, 'notifications:levels').catch(() => []);
  return normalizeLevels(rows[0]?.value);
}

export interface PanelQuery {
  status?: 'unread' | 'all' | 'read';
  level?: number | null;
  limit?: number;
}

/**
 * Newest-first inbox for one employee key. Level filtering is applied in memory
 * (the inbox has no level column): the payload is capped at 200 rows anyway.
 */
export async function readPanel(db: any, employeeKey: string, q: PanelQuery = {}): Promise<NotificationPanelItem[]> {
  const limit = Math.max(1, Math.min(PANEL_MAX, Number(q.limit) || PANEL_MAX));
  const where: string[] = [`"employeeId" = ?`];
  const params: any[] = [String(employeeKey)];
  if (q.status === 'unread') where.push(`"status" = 'QUEUED'`);
  if (q.status === 'read') where.push(`"status" = 'READ'`);
  params.push(limit);
  const rows = await all(
    db,
    `SELECT "id" AS id, "title" AS title, "body" AS body, "status" AS status,
            "createdAt" AS createdAt, "sentAt" AS sentAt, "entityType" AS entityType, "entityId" AS entityId
       FROM "core_notification"
      WHERE ${where.join(' AND ')}
      ORDER BY "createdAt" DESC
      LIMIT ?`,
    ...params,
  ).catch(() => []);
  const items = rows.map((r): NotificationPanelItem => ({
    id: String(r.id),
    title: String(r.title ?? ''),
    body: String(r.body ?? ''),
    level: 2,
    colorHex: '',
    colorName: '',
    levelLabel: '',
    ruleKey: '',
    value: null,
    createdAt: String(r.createdAt ?? ''),
    status: String(r.status ?? 'QUEUED') === 'READ' ? 'READ' : 'QUEUED',
    sentAt: r.sentAt ? String(r.sentAt) : null,
    entityType: r.entityType ? String(r.entityType) : null,
    entityId: r.entityId ? String(r.entityId) : null,
  }));
  if (!q.level) return items;
  return items.filter((n) => n.level === Number(q.level));
}

export async function unreadCount(db: any, employeeKey: string): Promise<number> {
  const row = await first(
    db,
    `SELECT COUNT(*) AS c FROM "core_notification" WHERE "employeeId" = ? AND "status" = 'QUEUED'`,
    String(employeeKey),
  ).catch(() => null);
  return Number((row as any)?.c ?? 0) || 0;
}

export async function getNotificationRow(db: any, id: string): Promise<{ id: string; employeeId: string; status: string } | null> {
  const row = await first(db, `SELECT "id", "employeeId", "status" FROM "core_notification" WHERE "id" = ?`, String(id)).catch(() => null);
  return row ? { id: String(row.id), employeeId: String(row.employeeId ?? ''), status: String(row.status ?? '') } : null;
}

/** Enrich a panel item with the palette (the route's one job after the read). */
export function enrichWithLevels(items: NotificationPanelItem[], levels: NotificationLevelDef[]): NotificationPanelItem[] {
  return items.map((n) => {
    const def = levelDefOf(levels, n.level);
    return { ...n, level: def.level, colorHex: n.colorHex || def.hexColor, colorName: def.colorName, levelLabel: def.label };
  });
}