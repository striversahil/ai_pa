// queue-sort.ts — sorting + date filtering for a History queue (pure).
//
// Management History was an unstructured newest-first dump; the panel now sorts
// it and narrows it by date. Runs over the complete cached list, so the filter
// spans EVERY row, not just the loaded page.
export type HistorySort = 'updated_desc' | 'updated_asc' | 'created_desc' | 'created_asc' | 'label';

type Row = { updatedAt?: unknown; createdAt?: unknown; title?: unknown; enquiryNumber?: unknown; dailyNo?: unknown };

const ts = (v: unknown): number => {
  const t = Date.parse(String(v ?? ''));
  return Number.isFinite(t) ? t : 0;
};

const label = (r: Row): string =>
  String(r?.enquiryNumber || r?.dailyNo || r?.title || '').toLowerCase();

export function normalizeHistorySort(v: unknown): HistorySort {
  const s = String(v ?? '');
  return (['updated_desc', 'updated_asc', 'created_desc', 'created_asc', 'label'].includes(s) ? s : 'updated_desc') as HistorySort;
}

export function sortHistory<T extends Row>(rows: T[], sort: unknown): T[] {
  const s = normalizeHistorySort(sort);
  const by = {
    updated_desc: (a: T, b: T) => ts(b.updatedAt ?? b.createdAt) - ts(a.updatedAt ?? a.createdAt),
    updated_asc: (a: T, b: T) => ts(a.updatedAt ?? a.createdAt) - ts(b.updatedAt ?? b.createdAt),
    created_desc: (a: T, b: T) => ts(b.createdAt) - ts(a.createdAt),
    created_asc: (a: T, b: T) => ts(a.createdAt) - ts(b.createdAt),
    label: (a: T, b: T) => label(a).localeCompare(label(b)),
  }[s];
  return [...rows].sort(by);
}

/** Inclusive [from, to] window on the row's own date (updatedAt, else createdAt).
 *  `from`/`to` are yyyy-mm-dd; an empty bound is open. */
export function filterHistoryByDate<T extends Row>(rows: T[], from: unknown, to: unknown): T[] {
  const lo = String(from ?? '').trim();
  const hi = String(to ?? '').trim();
  if (!lo && !hi) return rows;
  const loMs = lo ? Date.parse(`${lo}T00:00:00.000Z`) : -Infinity;
  const hiMs = hi ? Date.parse(`${hi}T23:59:59.999Z`) : Infinity;
  return rows.filter((r) => {
    const t = ts(r.updatedAt ?? r.createdAt);
    return t >= loMs && t <= hiMs;
  });
}

/** One call: date window then sort, over the whole list. */
export function historyView<T extends Row>(rows: T[], opts: { sort?: unknown; from?: unknown; to?: unknown } = {}): T[] {
  return sortHistory(filterHistoryByDate(rows, opts.from, opts.to), opts.sort);
}
