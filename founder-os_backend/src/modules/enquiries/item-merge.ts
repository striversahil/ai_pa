// item-merge.ts — three-way merge of a client's item save onto the stored rows.
// Pure. mirror: founder-os_frontend/src/enquiry/item-base.ts (what the client
// sends as `itemBase`). Guard: enquiry-concurrent-saves.
//
// The client sends its rows AND the rows it started from (`itemBase`):
//  - a line is paired by `lineId`, never by position;
//  - a field the user did not touch takes the stored value;
//  - a stored line missing from the save is kept unless the user had it and
//    removed it; a line somebody else removed does not come back;
//  - the same field changed by both sides is a conflict, reported by name.
// Tabs from before this release send no base: lines pair by id/content and
// nothing is ever removed on their word.

export interface ItemConflict { lineId: string; field: string; value: unknown }
export interface ItemMerge {
  items: any[];
  /** `stored` re-ordered to match `items`; undefined = a new line. */
  stored: any[];
  /** Positions in `items` that are new lines. */
  added: number[];
  conflicts: ItemConflict[];
  message: string;
}

const LABEL: Record<string, string> = {
  name: 'item name', qty: 'quantity', spec: 'specification',
  finalRate: 'final rate', markup: 'markup', selectedVendor: 'chosen vendor', removed: 'item',
};
const IDENTITY = ['name', 'qty', 'spec'];
const DECISION = ['selectedVendor', 'markup', 'finalRate'];
const FIELDS = [
  ...IDENTITY, ...DECISION, 'category', 'verbatim', 'aiPending',
  'finalDiscountPercent', 'finalVendorDiscountPercent', 'discountReviewSkippedAt', 'finalizedAt', 'rateUnit',
  'rateAvailable', 'rateAvailableNote', 'rateAvailableAt',
  'notAvailable', 'notAvailableReason', 'notAvailableAt', 'internalRates', 'internalRatesAt',
  'expectedRate', 'expectedNote',
];

const blank = (v: unknown) => v === undefined || v === null || v === '' || v === false;
const DISCOUNTS = ['finalDiscountPercent', 'finalVendorDiscountPercent'];
const same = (a: unknown, b: unknown): boolean =>
  (blank(a) && blank(b)) || a === b || JSON.stringify(a) === JSON.stringify(b);
const list = (v: unknown): any[] => (Array.isArray(v) ? v : []);
const mediaKey = (m: any) => `${m?.type ?? 'image'}:${String(m?.url ?? '')}`;
const rateKey = (r: any) => `${String(r?.vendor ?? '')}|${Number(r?.rate)}`;
const content = (it: any) => [it?.name, it?.qty, it?.spec].map((v) => String(v ?? '').trim()).join('|');

/** incoming index → stored index (-1 = new line). */
function pair(incoming: any[], stored: any[]): number[] {
  const out = new Array(incoming.length).fill(-1);
  const used = new Set<number>();
  const claim = (i: number, s: number) => { if (s >= 0 && !used.has(s)) { out[i] = s; used.add(s); } };
  incoming.forEach((it, i) => {
    if (it?.lineId) claim(i, stored.findIndex((s) => s?.lineId === it.lineId));
  });
  if (incoming.some((it) => it?.lineId)) return out;
  // An older tab: exact content first, then the same slot.
  incoming.forEach((it, i) => claim(i, stored.findIndex((s, k) => !used.has(k) && content(s) === content(it))));
  incoming.forEach((_, i) => { if (out[i] < 0 && i < stored.length) claim(i, i); });
  return out;
}

/** Set merge: stored, minus what the user removed, plus what the user added. */
function mergeMedia(mine: any[], base: any[], stored: any[]): any[] {
  const inBase = new Set(base.map(mediaKey));
  const inMine = new Set(mine.map(mediaKey));
  const kept = stored.filter((m) => inMine.has(mediaKey(m)) || !inBase.has(mediaKey(m)));
  const have = new Set(kept.map(mediaKey));
  return [...kept, ...mine.filter((m) => !inBase.has(mediaKey(m)) && !have.has(mediaKey(m)))];
}

/** Stored order first. A stored quote the user dropped stays out here: whether
 *  it is really deleted is decided by `removedRates` in normalizeItemWrites. */
function mergeRates(mine: any[], base: any[], stored: any[]): { rates: any[]; from: number[] } {
  const free = mine.map(() => true);
  const take = (rows: any[], k: string, open?: boolean[]) => {
    const i = rows.findIndex((r, j) => rateKey(r) === k && (!open || open[j]));
    if (i >= 0 && open) open[i] = false;
    return i;
  };
  const rates: any[] = [];
  const from: number[] = [];
  for (const s of stored) {
    const k = rateKey(s);
    const m = take(mine, k, free);
    const b = take(base, k);
    if (m >= 0) {
      const out = { ...mine[m] };
      if (b >= 0) for (const f of new Set([...Object.keys(s), ...Object.keys(out)])) {
        if (same(out[f], base[b][f])) out[f] = s[f];
      }
      rates.push(out); from.push(m);
    } else if (b < 0) { rates.push(s); from.push(-1); }
  }
  mine.forEach((r, i) => {
    if (free[i] && take(base, rateKey(r)) < 0) { rates.push(r); from.push(i); }
  });
  return { rates, from };
}

export function mergeItems(
  incoming: any[], stored: any[], base: any[] | null,
  who: { privileged: boolean; lockIdentity: boolean },
): ItemMerge {
  const baseById = new Map(list(base).filter((b) => b?.lineId).map((b) => [String(b.lineId), b]));
  const conflicts: ItemConflict[] = [];
  const names: string[] = [];
  const clash = (row: any, field: string, value: unknown) => {
    conflicts.push({ lineId: String(row?.lineId ?? ''), field, value });
    names.push(`${LABEL[field] ?? field} of "${String(row?.name || row?.spec || 'item').slice(0, 60)}"`);
  };
  const watched = [...(who.lockIdentity ? [] : IDENTITY), ...(who.privileged ? DECISION : [])];
  const at = pair(incoming, stored);
  const rows: Array<{ it: any; s: number }> = [];

  incoming.forEach((raw, i) => {
    const b = raw?.lineId ? baseById.get(String(raw.lineId)) : undefined;
    const s = at[i] >= 0 ? stored[at[i]] : undefined;
    if (!s) {
      // Known to the user but gone from the store: somebody removed it (or the
      // AI split replaced it). Drop it, unless this user was editing it.
      if (b) {
        if (!raw.aiPending && !who.lockIdentity && IDENTITY.some((f) => !same(raw[f], b[f]))) clash(raw, 'removed', null);
        return;
      }
      if (!who.lockIdentity) rows.push({ it: raw, s: -1 });
      return;
    }
    const it = { ...raw, lineId: s.lineId };
    if (b) {
      for (const f of FIELDS) {
        // Management sends 0 for "no discount"; the store keeps it blank.
        const zero = DISCOUNTS.includes(f) && !Number(raw[f]) && !Number(b[f]);
        // A lone quote is pre-picked on screen; that alone is not a decision.
        const prepicked = f === 'selectedVendor' && blank(b[f]) && !blank(s[f]) && same(raw.finalRate, b.finalRate);
        const touched = !zero && !prepicked && !same(raw[f], b[f]);
        if (!touched) { it[f] = s[f]; continue; }
        if (watched.includes(f) && !same(s[f], b[f]) && !same(s[f], raw[f])) clash(s, f, s[f] ?? null);
      }
      if (list(s.media).map(mediaKey).join() !== list(b.media).map(mediaKey).join()) {
        it.media = mergeMedia(list(raw.media), list(b.media), list(s.media));
      }
      // Only when somebody else touched the quotes since. Quotes without a
      // vendor name are the Sales view and never merge back.
      const named = list(b.rates).every((r) => String(r?.vendor ?? '').trim());
      if (named && JSON.stringify(list(s.rates)) !== JSON.stringify(list(b.rates))) {
        const { rates, from } = mergeRates(list(raw.rates), list(b.rates), list(s.rates));
        it.rates = rates;
        if (same(raw.selectedRateIdx, b.selectedRateIdx)) {
          const picked = list(s.rates)[s.selectedRateIdx];
          const k = picked ? rates.findIndex((r) => rateKey(r) === rateKey(picked)) : -1;
          it.selectedRateIdx = k >= 0 ? k : undefined;
        } else {
          const k = from.indexOf(raw.selectedRateIdx);
          it.selectedRateIdx = k >= 0 ? k : undefined;
        }
      }
    }
    rows.push({ it, s: at[i] });
  });

  // Stored lines the save does not mention: removed on purpose, or unseen.
  const mentioned = new Set(at.filter((s) => s >= 0));
  stored.forEach((s, k) => {
    if (mentioned.has(k) || (baseById.has(String(s?.lineId)) && !who.lockIdentity)) return;
    let after = -1;
    for (let p = k - 1; p >= 0 && after < 0; p--) after = rows.findIndex((r) => r.s === p);
    rows.splice(after >= 0 ? after + 1 : k === 0 ? 0 : rows.length, 0, { it: { ...s }, s: k });
  });

  return {
    items: rows.map((r) => r.it),
    stored: rows.map((r) => (r.s >= 0 ? stored[r.s] : undefined)),
    added: rows.flatMap((r, i) => (r.s < 0 ? [i] : [])),
    conflicts,
    message: conflicts.length
      ? `Someone else changed the ${[...new Set(names)].slice(0, 3).join(', ')} while you were editing. Nothing was saved — please review the latest and save again.`
      : '',
  };
}

/** Activity log entries only ever add up (same id = same entry). */
export function mergeActivities(stored: any[], incoming: any[]): any[] {
  const ids = new Set(list(incoming).map((a) => a?.id).filter(Boolean));
  const missed = list(stored).filter((a) => a?.id && !ids.has(a.id));
  return missed.length === 0 ? incoming
    : [...missed, ...incoming].sort((a, b) => String(a?.timestamp ?? '').localeCompare(String(b?.timestamp ?? '')));
}
