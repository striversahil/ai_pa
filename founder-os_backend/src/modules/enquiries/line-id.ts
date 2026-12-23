// line-id.ts — the permanent identity of one enquiry line (2026-12-23).
//
// Items live in one JSON array, and every save used to pair the client's rows
// to the stored rows BY POSITION: deleting line 1 handed its vendor rate to
// line 2. Every line now carries a `lineId`. Rows stored before that read back
// with a deterministic id derived from their slot; it is stable because any
// write persists it before the slots can move.

export const newLineId = (): string => `ln_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;

const legacyId = (slot: number): string => `slot_${slot}`;

/** Read path: give id-less (older) rows their slot id. Never two alike. */
export function withLineIds<T extends { lineId?: string }>(items: T[]): T[] {
  const taken = new Set(items.map((it) => it.lineId).filter(Boolean) as string[]);
  return items.map((it, i) => {
    if (it.lineId) return it;
    let id = legacyId(i);
    while (taken.has(id)) id += 'x';
    taken.add(id);
    return { ...it, lineId: id };
  });
}

/** Write path: mint a real id for a new line, and split accidental twins. */
export function ensureLineIds<T extends { lineId?: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.map((it) => {
    const id = it.lineId && !seen.has(it.lineId) ? it.lineId : newLineId();
    seen.add(id);
    return id === it.lineId ? it : { ...it, lineId: id };
  });
}

export interface LineMoves { moved: Array<[from: number, to: number]>; removed: number[] }

/** Where each stored slot went. Queries point at a slot, so they must follow.
 *  An `aiPending` line replaced by its split lines hands over to the first. */
export function lineMoves(before: any[], after: any[]): LineMoves {
  const at = new Map<string, number>();
  after.forEach((it, i) => { if (it?.lineId) at.set(String(it.lineId), i); });
  const known = new Set(before.map((it) => String(it?.lineId ?? '')));
  const firstNew = after.findIndex((it) => !known.has(String(it?.lineId ?? '')));
  const out: LineMoves = { moved: [], removed: [] };
  before.forEach((it, i) => {
    let to = at.get(String(it?.lineId ?? ''));
    if (to === undefined && it?.aiPending && firstNew >= 0) to = firstNew;
    if (to === undefined) out.removed.push(i);
    else if (to !== i) out.moved.push([i, to]);
  });
  return out;
}

/** The query rows that follow a line move, for the SAME batch as the enquiry
 *  write. `stamp` ties it to that write: a lost race moves nothing. A query on
 *  a removed line is closed (slot -1) and stays readable. */
export function moveThreadsStatement(db: any, enquiryId: string, moves: LineMoves, stamp: string): any | null {
  if (moves.moved.length === 0 && moves.removed.length === 0) return null;
  // Slots are integers we computed, inlined because D1 caps binds at 100.
  const int = (n: number) => String(Math.trunc(n));
  const cases = [
    ...moves.moved.map(([f, t]) => `WHEN ${int(f)} THEN ${int(t)}`),
    ...moves.removed.map((f) => `WHEN ${int(f)} THEN -1`),
  ].join(' ');
  const slots = [...moves.moved.map(([f]) => f), ...moves.removed].map(int).join(',');
  const gone = moves.removed.length ? moves.removed.map(int).join(',') : '-2';
  return db.prepare(
    `UPDATE EnquiryThread SET itemIndex = CASE itemIndex ${cases} ELSE itemIndex END,
        resolvedAt = CASE WHEN status = 'open' AND itemIndex IN (${gone}) THEN ? ELSE resolvedAt END,
        status = CASE WHEN itemIndex IN (${gone}) THEN 'resolved' ELSE status END
      WHERE enquiryId = ? AND itemIndex IN (${slots})
        AND EXISTS (SELECT 1 FROM Enquiry e WHERE e.id = ? AND e.updatedAt = ?)`,
  ).bind(stamp, enquiryId, enquiryId, stamp);
}
