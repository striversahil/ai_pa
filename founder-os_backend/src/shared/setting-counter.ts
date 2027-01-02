// shared/setting-counter.ts — an atomic integer counter on one `Setting` row.
//
// The increment and the read are ONE SQL statement (`INSERT … ON CONFLICT DO
// UPDATE … RETURNING`), so concurrent callers always receive distinct,
// consecutive values. The old read → compare-and-swap loop gave up with
// "could not allocate a number" after six lost races (e.g. first quotes of a
// new month / parallel Create taps). Works on both D1 (SQLite) and Postgres;
// the D1 shim translates $n params and NOW().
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

/** Atomically increment and return the new value (1 for a fresh key). */
export async function allocateCounter(key: string): Promise<number> {
  try {
    const rows = await db().$queryRawUnsafe(
      `INSERT INTO "Setting" ("key", "value", "updatedAt") VALUES ($1, '1', NOW())
       ON CONFLICT ("key") DO UPDATE
         SET "value" = CAST("value" AS INTEGER) + 1, "updatedAt" = NOW()
       RETURNING "value"`,
      key,
    ) as Array<{ value?: unknown }>;
    const next = Number(rows?.[0]?.value);
    if (!Number.isFinite(next) || next < 1) throw new Error('counter returned no value');
    return Math.floor(next);
  } catch (e) {
    throw Object.assign(new Error(`could not allocate a number for ${key}`), { status: 503, cause: e });
  }
}
