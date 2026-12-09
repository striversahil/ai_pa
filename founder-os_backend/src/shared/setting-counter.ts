// shared/setting-counter.ts — an atomic integer counter on one `Setting` row.
//
// Compare-and-swap on the stored value (updateMany WHERE value = old), so two
// concurrent allocations can never hand out the same number. Same algorithm
// as the enquiry daily counter (modules/enquiries/store-prisma.ts
// allocateDailyNo) — follow-up: move that one onto this helper.
import { prisma } from './prisma';

const db = () => prisma as any;

/** Current value (0 when unset / garbage). */
export async function readCounter(key: string): Promise<number> {
  const row: any = await db().setting.findUnique({ where: { key } }).catch(() => null);
  const n = Number(row?.value ?? 0);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** Park the counter so the NEXT allocation returns `next`. */
export async function setCounterNext(key: string, next: number): Promise<void> {
  const value = String(Math.max(0, Math.floor(next) - 1));
  await db().setting.upsert({ where: { key }, update: { value }, create: { key, value } });
}

/** Increment and return the new value (1 for a fresh key). */
export async function allocateCounter(key: string): Promise<number> {
  for (let attempt = 0; attempt < 6; attempt++) {
    const cur: any = await db().setting.findUnique({ where: { key } }).catch(() => null);
    try {
      if (!cur) {
        await db().setting.create({ data: { key, value: '1' } });
        return 1;
      }
      const next = Math.max(0, Math.floor(Number(cur.value) || 0)) + 1;
      const res = await db().setting.updateMany({ where: { key, value: String(cur.value) }, data: { value: String(next) } });
      if (res?.count === 1) return next;
    } catch { /* lost the race — retry */ }
  }
  throw Object.assign(new Error(`could not allocate a number for ${key}`), { status: 503 });
}
