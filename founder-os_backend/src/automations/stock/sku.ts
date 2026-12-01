// sku.ts — system-generated stock SKUs (`MIL-0007`). Never typed by the user.
// The prefix comes from the Product Line product key, so a SEFAR-style
// hand-maintained naming never returns.
import { prisma } from '../../shared/prisma-d1';

export function skuPrefix(productKey: string): string {
  const letters = String(productKey || 'GEN').toUpperCase().replace(/[^A-Z]/g, '') || 'GEN';
  return letters.slice(0, 3).padEnd(3, 'X');
}

export async function generateSku(productKey: string): Promise<string> {
  const prefix = skuPrefix(productKey);
  for (let attempt = 0; attempt < 25; attempt++) {
    const key = `stock:seq:${prefix}`;
    const cur = await (prisma as any).setting.findUnique({ where: { key } }).catch(() => null);
    const next = Number((cur as any)?.value ?? 0) + 1;
    await (prisma as any).setting.upsert({
      where: { key },
      update: { value: String(next) },
      create: { key, value: String(next) },
    }).catch(() => null);
    const sku = `${prefix}-${String(next).padStart(4, '0')}`;
    const exists = await (prisma as any).stockItem.findUnique({ where: { sku } }).catch(() => null);
    if (!exists) return sku;
  }
  return `${prefix}-${Date.now().toString(36).toUpperCase()}`;
}
