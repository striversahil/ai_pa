import { pageOf, searchWhere, type OpsPageReq } from './api';

// Capture is independent of classification, dispatch, the catalogue and cron.
// The rowid ceiling keeps older pages stable while other employees are writing.
export async function listRecorded(db: D1Database, req: OpsPageReq, until: number, kind: string, cursor = false) {
  const head = Number.isSafeInteger(until) && until > 0 ? until :
    Number((await db.prepare('SELECT MAX(rowid) AS head FROM core_log').first<{ head: number }>())?.head ?? 0);
  const where = ['rowid <= ?'];
  const binds: unknown[] = [head];
  if (kind === 'database' || kind === 'api-access') {
    where.push('domain = ?');
    binds.push(kind);
  } else if (kind === 'business') {
    where.push("domain NOT IN ('database','api-access')");
  }
  const search = searchWhere(['eventType', 'domain', 'entityType', 'entityId', 'action', 'id'], req.q);
  if (search.sql) {
    where.push(search.sql);
    binds.push(...search.binds);
  }
  const from = ' FROM core_log WHERE ' + where.join(' AND ');
  // No changesJson or free-form notes on this surface.
  const select = db.prepare(`SELECT rowid AS sequence, id, createdAt, domain, entityType, entityId,
      COALESCE(NULLIF(eventType,''), NULLIF(action,''), 'legacy') AS eventType,
      actorId, source, CASE WHEN domain='database' AND eventType='database.updated'
        AND json_valid(changesJson) THEN (SELECT group_concat(key, ', ') FROM json_each(changesJson)) END AS fields` + from + ' ORDER BY rowid DESC LIMIT ? OFFSET ?');
  // The extra row is the inclusive ceiling of the next page. No OFFSET scan.
  if (cursor) {
    const { results } = await select.bind(...binds, req.limit + 1, 0).all<{ sequence: number }>();
    return {
      rows: results.slice(0, req.limit), head,
      next: results[req.limit]?.sequence ?? null,
    };
  }
  // Exact totals and installation diagnostics remain available to older clients and on demand.
  const [page, count, installed] = await db.batch([
    select.bind(...binds, req.limit, req.offset),
    db.prepare('SELECT COUNT(*) AS total' + from).bind(...binds),
    db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='trigger' AND name GLOB 'fos_capture_*'"),
  ]);
  return { ...pageOf(page.results, Number(count.results[0]?.total ?? 0), req), head, triggers: Number(installed.results[0]?.n ?? 0) };
}
