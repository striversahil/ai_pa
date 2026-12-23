// fresh-write.ts — nobody's save lands on a row they have not read.
//
// An enquiry is written by Sales, Procurement, Management and the AI at the
// same time. The store refuses a write whose row moved since it was read
// (`expect`); these helpers re-read and redo the merge, so both changes land.
import type { Enquiry, EnquiryStore } from './types';

export class StaleWriteError extends Error {
  status = 409;
  constructor() {
    super('This enquiry was being changed by someone else at the same moment — nothing was saved. Please try again.');
    this.name = 'StaleWriteError';
  }
}

const TRIES = 6;

/** Next `updatedAt`: always later than the stored one, so it works as a version. */
export function nextStamp(prev?: string): string {
  const last = Date.parse(String(prev ?? ''));
  const now = Date.now();
  return new Date(Number.isFinite(last) && last >= now ? last + 1 : now).toISOString();
}

/** `once`: the caller computed its change from one version, so only it can redo. */
export async function retryStale<T>(run: () => Promise<T>, once = false): Promise<T> {
  for (let i = 1; ; i++) {
    try { return await run(); } catch (e) {
      if (!(e instanceof StaleWriteError) || once || i >= TRIES) throw e;
      await new Promise((r) => setTimeout(r, i * 15));
    }
  }
}

/** Read → change → write on one version of the row. `change` may run again, so
 *  it must only compute; null = nothing to write. Returns the row as stored. */
export function mutateEnquiry(
  store: EnquiryStore, id: string, change: (row: any) => Record<string, any> | null,
): Promise<Enquiry | null> {
  return retryStale(async () => {
    const row = await store.getEnquiry(id);
    if (!row) return null;
    const updates = change(row);
    if (!updates || Object.keys(updates).length === 0) return row;
    return store.updateEnquiry(id, updates, { expect: row.updatedAt });
  });
}

/** The store pinned to one read of one enquiry: every re-read inside the save
 *  sees the same row, and the write only lands if that row is still current. */
export function pinnedStore(store: EnquiryStore, row: Enquiry): EnquiryStore {
  const pinned: EnquiryStore = Object.create(store);
  pinned.getEnquiry = async (id) => (id === row.id ? structuredClone(row) : store.getEnquiry(id));
  pinned.updateEnquiry = (id, updates) => (id === row.id
    ? store.updateEnquiry(id, updates, { expect: row.updatedAt })
    : store.updateEnquiry(id, updates));
  return pinned;
}

/** The rate stage alone, for a caller that commits it inside its own batch. */
export const rateStatusStatement = (db: any, id: string, rateStatus: string, stamp: string) =>
  db.prepare('UPDATE Enquiry SET rateStatus = ?, updatedAt = MAX(updatedAt, ?) WHERE id = ?').bind(rateStatus, stamp, id);
