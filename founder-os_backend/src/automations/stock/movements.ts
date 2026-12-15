// movements.ts — post / approve / void stock movements. Every movement line
// names an existing variant (itemId) OR a Product Line product + validated specs
// that is found-or-created here; quantities are signed once, at insert.
//
// Invariants:
//   * onHand = Σ approved movement qty (StockItem.onHand is the cached sum)
//   * StockBalance = Σ per location, same movements
//   * avgCost = weighted average of RECEIPTS only (issues never change it)
//   * `adjustment` lands `status='pending'` and touches NO balance until
//     approved; everything else applies immediately.
import { commitWith } from '../../shared/commit';
import { writeLog, type LogEntry } from '../../shared/core-log';
import { getD1Database } from '../../shared/prisma-d1';
import { exec, newId, rows, runBatch, type Stmt } from './db';
import { invalidateStock } from './cache';
import { stockEntry } from './audit';
import { loadItemRow, resolveOrCreateVariant } from './items';
import { movementSign, nextAvgCost } from './pure';
import { MOVEMENT_KINDS, type PostMovementsInput, type StockItemRow } from './types';

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const today = () => new Date().toISOString().slice(0, 10);
const num = (v: unknown, fallback = 0): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

export function validDay(day: unknown): string {
  const d = String(day ?? '').trim() || today();
  if (!DAY_RE.test(d) || Number.isNaN(Date.parse(d))) throw new Error('day must be YYYY-MM-DD');
  return d;
}

export async function defaultLocation(): Promise<string> {
  const list = await rows<{ id: string }>(
    "SELECT id FROM StockLocation WHERE active = 1 ORDER BY CASE WHEN id = 'loc-main' THEN 0 ELSE 1 END, name LIMIT 1",
  );
  if (!list.length) throw new Error('add a stock location first');
  return String(list[0].id);
}

async function locationExists(id: string): Promise<boolean> {
  const r = await rows<{ id: string }>('SELECT id FROM StockLocation WHERE id = ? AND active = 1', id);
  return r.length > 0;
}

function movementStatement(m: {
  id: string; itemId: string; day: string; kind: string; qty: number; rate: number;
  locationId: string; toLocationId: string; status: string; refType: string; refId: string;
  batchNo: string; note: string; uom: string; createdBy: string; createdById: string; createdAt: string;
}): Stmt {
  return {
    sql: 'INSERT INTO StockMovement (id, itemId, day, kind, qty, rate, locationId, toLocationId, status, refType, ' +
      'refId, batchNo, uom, note, createdBy, createdById, createdAt) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    params: [m.id, m.itemId, m.day, m.kind, m.qty, m.rate, m.locationId, m.toLocationId, m.status, m.refType,
      m.refId, m.batchNo, m.uom, m.note, m.createdBy, m.createdById, m.createdAt],
  };
}

/** Upsert one (item, location) balance by a delta — the only balance writer. */
export function balanceStatement(itemId: string, locationId: string, delta: number): Stmt {
  return {
    sql: 'INSERT INTO StockBalance (itemId, locationId, qty, updatedAt) VALUES (?,?,?,?) ' +
      'ON CONFLICT(itemId, locationId) DO UPDATE SET qty = qty + excluded.qty, updatedAt = excluded.updatedAt',
    params: [itemId, locationId, delta, new Date().toISOString()],
  };
}

function itemUpdateStatement(item: StockItemRow, onHand: number, avgCost: number, lastMoveDay: string): Stmt {
  return {
    sql: 'UPDATE StockItem SET onHand = ?, avgCost = ?, lastMoveDay = ?, updatedAt = ? WHERE id = ?',
    params: [onHand, avgCost, lastMoveDay, new Date().toISOString(), item.id],
  };
}

interface Posting { posted: number; created: number; items: string[] }

/** The request-scoped bits commitWith needs (Hono ctx or a raw cron/runner env). */
export interface CommitCtx {
  env?: any;
  waitUntil?: (p: Promise<unknown>) => void;
}

/** D1 rejects very large batches; keep the atomic path within runBatch's chunk. */
const COMMIT_BATCH_LIMIT = 50;

function canCommit(ctx?: CommitCtx): boolean {
  const db = ctx?.env?.DB;
  return !!db && typeof db.batch === 'function' && typeof db.prepare === 'function';
}

/** Stock builds {sql, params}; commitWith needs prepared statements. */
function prepareAll(db: any, stmts: Stmt[]): any[] {
  return stmts.map((s) => db.prepare(s.sql).bind(...(s.params ?? [])));
}

export async function postMovements(
  input: PostMovementsInput,
  actor: { name?: string; id?: string } = {},
  ctx?: CommitCtx,
): Promise<Posting> {
  const kind = String(input?.kind ?? '') as PostMovementsInput['kind'];
  if (!MOVEMENT_KINDS.includes(kind)) throw new Error(`kind must be one of ${MOVEMENT_KINDS.join(', ')}`);
  const day = validDay(input?.day);
  const lines = Array.isArray(input?.lines) ? input.lines : [];
  if (!lines.length) throw new Error('at least one line is required');
  if (lines.length > 200) throw new Error('at most 200 lines per posting');
  const locationId = String(input?.locationId ?? '').trim() || (await defaultLocation());
  if (!(await locationExists(locationId))) throw new Error('location not found');
  const toLocationId = String(input?.toLocationId ?? '').trim();
  if (kind === 'transfer') {
    if (!toLocationId) throw new Error('transfer needs toLocationId');
    if (toLocationId === locationId) throw new Error('transfer needs two different locations');
    if (!(await locationExists(toLocationId))) throw new Error('destination location not found');
  }
  const pending = kind === 'adjustment';
  const status = pending ? 'pending' : 'approved';
  const iso = new Date().toISOString();
  const createdBy = String(actor.name ?? '').slice(0, 80);
  const createdById = String(actor.id ?? '');

  const stmts: Stmt[] = [];
  const touched = new Map<string, { item: StockItemRow; onHand: number; avgCost: number; lastMoveDay: string }>();
  const deltas = new Map<string, { itemId: string; locationId: string; qty: number }>();
  const usedItems: string[] = [];
  let created = 0;

  const delta = (itemId: string, loc: string, qty: number) => {
    const key = `${itemId}|${loc}`;
    const cur = deltas.get(key) ?? { itemId, locationId: loc, qty: 0 };
    cur.qty += qty;
    deltas.set(key, cur);
  };

  for (const [i, line] of lines.entries()) {
    const itemId = String(line?.itemId ?? '').trim();
    let item: StockItemRow | null = null;
    if (itemId) {
      item = await loadItemRow(itemId);
      if (!item) throw new Error(`line ${i + 1}: stock item not found`);
    } else {
      const resolved = await resolveOrCreateVariant(line, `${createdBy}`);
      item = resolved.item;
      if (resolved.created) created += 1;
    }
    if (!item.active) throw new Error(`line ${i + 1}: ${item.sku} is inactive`);
    const rawQty = num(line?.qty, NaN);
    if (!Number.isFinite(rawQty) || rawQty === 0) throw new Error(`line ${i + 1}: qty must be a non-zero number`);
    if (kind === 'transfer' && rawQty < 0) throw new Error(`line ${i + 1}: transfer qty must be positive`);
    if (!pending && rawQty < 0) throw new Error(`line ${i + 1}: qty must be positive`);
    const rate = Math.max(0, num(line?.rate, 0));
    const sign = movementSign(kind);
    const qty = kind === 'transfer' ? Math.abs(rawQty) : pending ? rawQty : sign * Math.abs(rawQty);

    let state = touched.get(item.id);
    if (!state) {
      state = { item, onHand: item.onHand, avgCost: item.avgCost, lastMoveDay: item.lastMoveDay };
      touched.set(item.id, state);
      usedItems.push(item.id);
    }

    if (kind === 'transfer') {
      stmts.push(movementStatement({
        id: newId('mv'), itemId: item.id, day, kind, qty: -qty, rate, locationId, toLocationId,
        status, refType: '', refId: '', batchNo: '', note: '', uom: item.unit, createdBy, createdById, createdAt: iso,
      }));
      stmts.push(movementStatement({
        id: newId('mv'), itemId: item.id, day, kind, qty, rate, locationId: toLocationId, toLocationId,
        status, refType: '', refId: '', batchNo: '', note: '', uom: item.unit, createdBy, createdById, createdAt: iso,
      }));
      delta(item.id, locationId, -qty);
      delta(item.id, toLocationId, qty);
      continue;
    }

    if (!pending) {
      state.avgCost = qty > 0 ? nextAvgCost(state.onHand, state.avgCost, qty, rate) : state.avgCost;
      state.onHand += qty;
      if (day > state.lastMoveDay) state.lastMoveDay = day;
      delta(item.id, locationId, qty);
    }
    stmts.push(movementStatement({
      id: newId('mv'), itemId: item.id, day, kind, qty, rate, locationId, toLocationId: '', status,
      refType: String(input?.refType ?? '').slice(0, 40), refId: String(input?.refId ?? '').slice(0, 80),
      batchNo: String(input?.batchNo ?? '').slice(0, 60), note: String(input?.note ?? '').slice(0, 500),
      uom: item.unit, createdBy, createdById, createdAt: iso,
    }));
  }

  for (const d of deltas.values()) stmts.push(balanceStatement(d.itemId, d.locationId, d.qty));
  for (const state of touched.values()) {
    if (pending) continue;
    stmts.push(itemUpdateStatement(state.item, round(state.onHand), state.avgCost, state.lastMoveDay));
  }

  // One core_log entry per movement line, read straight off the prepared INSERTs
  // so no second id source exists. Log-first: on the atomic path the entry and
  // the movement commit together (commitWith); otherwise the existing chunked
  // write stands and the entry is best-effort (dual-runtime / no D1 binding).
  const movements = stmts.filter((s) => s.sql.startsWith('INSERT INTO StockMovement'));
  const entries: LogEntry[] = movements.map((s) => stockEntry({
    movementId: String(s.params[0]), itemId: String(s.params[1]), kind: String(s.params[3]),
    qty: Number(s.params[4]), day, eventType: 'stock.moved',
    actorName: createdBy, actorId: createdById, source: 'UI',
  }));

  if (canCommit(ctx) && entries.length > 0 && stmts.length + entries.length <= COMMIT_BATCH_LIMIT) {
    await commitWith(ctx!.env, entries, prepareAll(ctx!.env.DB, stmts), { waitUntil: ctx!.waitUntil });
  } else {
    await runBatch(stmts);
    for (const e of entries) await writeLog(getD1Database(), e).catch(() => {});
  }
  await invalidateStock();
  return { posted: movements.length, created, items: usedItems };
}

const round = (n: number): number => Math.round(n * 1e6) / 1e6;

export async function approveMovement(
  id: string,
  actor: { name?: string; id?: string } = {},
  ctx?: CommitCtx,
): Promise<{ approved: boolean }> {
  const found = await rows<any>('SELECT * FROM StockMovement WHERE id = ?', String(id));
  const mv = found[0];
  if (!mv) throw new Error('movement not found');
  if (mv.status === 'approved') return { approved: false };
  const item = await loadItemRow(String(mv.itemId));
  if (!item) throw new Error('stock item not found');
  const qty = num(mv.qty, 0);
  const rate = num(mv.rate, 0);
  const onHand = round(item.onHand + qty);
  const avgCost = qty > 0 ? nextAvgCost(item.onHand, item.avgCost, qty, rate) : item.avgCost;
  const day = String(mv.day ?? '');
  const lastMoveDay = day > item.lastMoveDay ? day : item.lastMoveDay;
  const iso = new Date().toISOString();
  const stmts: Stmt[] = [
    { sql: "UPDATE StockMovement SET status = 'approved', createdBy = CASE WHEN createdBy = '' THEN ? ELSE createdBy END WHERE id = ?", params: [String(actor.name ?? ''), String(id)] },
    balanceStatement(item.id, String(mv.locationId), qty),
    itemUpdateStatement(item, onHand, avgCost, lastMoveDay),
  ];
  const entry = stockEntry({
    movementId: String(id), itemId: String(mv.itemId), kind: String(mv.kind), qty,
    day, eventType: 'stock.approved', actorName: String(actor.name ?? ''), actorId: String(actor.id ?? ''), source: 'UI',
  });
  if (canCommit(ctx)) {
    await commitWith(ctx!.env, [entry], prepareAll(ctx!.env.DB, stmts), { waitUntil: ctx!.waitUntil });
  } else {
    await runBatch(stmts);
    await writeLog(getD1Database(), entry).catch(() => {});
  }
  await invalidateStock();
  return { approved: true };
}

export async function voidMovement(
  id: string,
  actor: { name?: string; id?: string } = {},
  ctx?: CommitCtx,
): Promise<void> {
  const found = await rows<any>('SELECT id, status, itemId, kind, qty, day FROM StockMovement WHERE id = ?', String(id));
  const mv = found[0];
  if (!mv) throw new Error('movement not found');
  if (mv.status === 'approved') throw new Error('approved movements cannot be voided — post a reversing entry');
  const entry = stockEntry({
    movementId: String(id), itemId: mv.itemId ? String(mv.itemId) : undefined,
    kind: mv.kind ? String(mv.kind) : undefined, qty: Number(mv.qty ?? 0),
    day: mv.day ? String(mv.day) : undefined, eventType: 'stock.voided',
    actorName: String(actor.name ?? ''), actorId: String(actor.id ?? ''), source: 'UI',
  });
  if (canCommit(ctx)) {
    const stmts: Stmt[] = [{ sql: 'DELETE FROM StockMovement WHERE id = ?', params: [String(id)] }];
    await commitWith(ctx!.env, [entry], prepareAll(ctx!.env.DB, stmts), { waitUntil: ctx!.waitUntil });
  } else {
    await exec('DELETE FROM StockMovement WHERE id = ?', String(id));
    await writeLog(getD1Database(), entry).catch(() => {});
  }
  await invalidateStock();
}

export async function reserveStock(input: any, actor: { name?: string } = {}): Promise<{ id: string }> {
  const item = await loadItemRow(String(input?.itemId ?? ''));
  if (!item) throw new Error('stock item not found');
  const qty = num(input?.qty, 0);
  if (!(qty > 0)) throw new Error('qty must be greater than 0');
  const locationId = String(input?.locationId ?? '').trim() || (await defaultLocation());
  const id = newId('rsv');
  const day = validDay(input?.day);
  await runBatch([
    {
      sql: 'INSERT INTO StockReservation (id, itemId, locationId, qty, refType, refId, status, day, createdBy, createdAt) VALUES (?,?,?,?,?,?,?,?,?,?)',
      params: [id, item.id, locationId, qty, String(input?.refType ?? 'SO').slice(0, 20), String(input?.refId ?? '').slice(0, 80), 'open', day, String(actor.name ?? ''), new Date().toISOString()],
    },
    { sql: 'UPDATE StockItem SET reserved = reserved + ?, updatedAt = ? WHERE id = ?', params: [qty, new Date().toISOString(), item.id] },
  ]);
  await invalidateStock();
  return { id };
}

export async function releaseReservation(id: string, mode: 'released' | 'consumed', actor: { name?: string; id?: string } = {}): Promise<void> {
  const found = await rows<any>('SELECT * FROM StockReservation WHERE id = ?', String(id));
  const r = found[0];
  if (!r) throw new Error('reservation not found');
  if (String(r.status) !== 'open') throw new Error(`reservation is already ${r.status}`);
  const item = await loadItemRow(String(r.itemId));
  if (!item) throw new Error('stock item not found');
  const qty = Math.max(0, num(r.qty, 0));
  const locId = String(r.locationId) || (await defaultLocation());
  const stmts: Stmt[] = [
    { sql: 'UPDATE StockReservation SET status = ? WHERE id = ?', params: [mode, String(id)] },
    { sql: 'UPDATE StockItem SET reserved = MAX(0, reserved - ?), updatedAt = ? WHERE id = ?', params: [qty, new Date().toISOString(), item.id] },
  ];
  if (mode === 'consumed') {
    stmts.push(movementStatement({
      id: newId('mv'), itemId: item.id, day: validDay(today()), kind: 'sales-out', qty: -qty, rate: item.avgCost,
      locationId: locId, toLocationId: '', status: 'approved',
      refType: String(r.refType ?? 'SO'), refId: String(r.refId ?? id), batchNo: '',
      note: `reservation ${id} consumed`, uom: item.unit, createdBy: String(actor.name ?? ''),
      createdById: String(actor.id ?? ''), createdAt: new Date().toISOString(),
    }));
    stmts.push(balanceStatement(item.id, locId, -qty));
    stmts.push(itemUpdateStatement(item, round(item.onHand - qty), item.avgCost,
      validDay(today()) > item.lastMoveDay ? validDay(today()) : item.lastMoveDay));
  }
  await runBatch(stmts);
  await invalidateStock();
}

