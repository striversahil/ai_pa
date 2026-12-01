// recalc.ts — rebuild every cached stock number from the movement ledger.
//
// onHand / reserved / avgCost / lastMoveDay / StockBalance are DERIVED. The
// read paths never recompute them (that is what makes paging fast); this is the
// repair hatch for drift — a bad import, a manual SQL fix, or a bug.
import { getD1Database } from '../../shared/prisma-d1';
import { invalidateStock } from './cache';
import { balanceStatement } from './movements';
import { runBatch, type Stmt } from './db';

const round = (n: number): number => Math.round(n * 1e6) / 1e6;

async function all(sql: string): Promise<any[]> {
  const res = await getD1Database().prepare(sql).all();
  return (res?.results ?? []) as any[];
}

export interface RecalcReport { balances: number; items: number; reservations: number; receipts: number }

export async function recalcStock(): Promise<RecalcReport> {
  const [balanceRows, itemRows, receiptRows, reservedRows] = await Promise.all([
    all("SELECT itemId, locationId, SUM(qty) AS qty FROM StockMovement WHERE status = 'approved' GROUP BY itemId, locationId"),
    all("SELECT itemId, SUM(qty) AS qty, MAX(day) AS day FROM StockMovement WHERE status = 'approved' GROUP BY itemId"),
    all("SELECT itemId, SUM(qty * rate) AS value, SUM(qty) AS qty FROM StockMovement WHERE status = 'approved' AND qty > 0 AND rate > 0 GROUP BY itemId"),
    all("SELECT itemId, SUM(qty) AS qty FROM StockReservation WHERE status = 'open' GROUP BY itemId"),
  ]);

  const stmts: Stmt[] = [
    { sql: 'DELETE FROM StockBalance', params: [] },
    { sql: "UPDATE StockItem SET onHand = 0, reserved = 0, avgCost = 0, lastMoveDay = ''", params: [] },
  ];

  for (const r of balanceRows) {
    const qty = Number(r.qty) || 0;
    if (!qty) continue;
    stmts.push(balanceStatement(String(r.itemId), String(r.locationId), round(qty)));
  }

  const receipts = new Map<string, number>();
  for (const r of receiptRows) {
    const qty = Number(r.qty) || 0;
    if (qty > 0) receipts.set(String(r.itemId), round((Number(r.value) || 0) / qty));
  }
  const reserved = new Map<string, number>();
  for (const r of reservedRows) reserved.set(String(r.itemId), round(Number(r.qty) || 0));

  for (const r of itemRows) {
    const id = String(r.itemId);
    stmts.push({
      sql: 'UPDATE StockItem SET onHand = ?, avgCost = ?, reserved = ?, lastMoveDay = ?, updatedAt = ? WHERE id = ?',
      params: [round(Number(r.qty) || 0), receipts.get(id) ?? 0, reserved.get(id) ?? 0, String(r.day ?? ''), new Date().toISOString(), id],
    });
  }
  // Items with no approved movement but an open reservation keep their reserved qty.
  for (const [id, qty] of reserved) {
    if (itemRows.some((r) => String(r.itemId) === id)) continue;
    stmts.push({ sql: 'UPDATE StockItem SET reserved = ?, updatedAt = ? WHERE id = ?', params: [qty, new Date().toISOString(), id] });
  }
  await runBatch(stmts);
  await invalidateStock();
  return { balances: balanceRows.length, items: itemRows.length, reservations: reserved.size, receipts: receipts.size };
}
