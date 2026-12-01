// db.ts — D1 helpers for the stock store (no business logic).
import { prisma } from '../../shared/prisma-d1';

export interface Stmt { sql: string; params: unknown[] }

/** D1 rejects very large batches; 50 statements keeps each call small. */
export async function runBatch(stmts: Stmt[], size = 50): Promise<void> {
  for (let i = 0; i < stmts.length; i += size) {
    await (prisma as any).batch(stmts.slice(i, i + size));
  }
}

export async function rows<T = any>(sql: string, ...params: unknown[]): Promise<T[]> {
  return ((await (prisma as any).$queryRawUnsafe(sql, ...params)) ?? []) as T[];
}

export async function exec(sql: string, ...params: unknown[]): Promise<number> {
  return Number((await (prisma as any).$executeRawUnsafe(sql, ...params)) ?? 0);
}

export function newId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}${rand}`;
}
