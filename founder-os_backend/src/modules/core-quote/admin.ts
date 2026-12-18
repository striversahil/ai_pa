// ─────────────────────────────────────────────────────────────────────────────
// modules/core-quote/admin.ts — Sales → Quotes template design + the
// automatic monthly quotation series (Setting `core_quote:monthly:<YYMM>`).
// Quote numbering has no manual Controller view/controls (removed 2026-12-18).
//
// TEMPLATE (2026-12-16). `core_quote:template` is the DEFAULT design. A business
// unit (modules/sales-organizations) may carry its OWN design under
// `core_quote:template:<code>` — its logo, letterhead, bank and terms. An
// unset BU falls back to the default, so a BU the head has not customised
// prints exactly what every quote printed before.
// ─────────────────────────────────────────────────────────────────────────────
import { prisma } from '../../shared/prisma';
import { allocateCounter } from '../../shared/setting-counter';
import { istDayKey } from '../enquiries/types';
import { formatQuoteNo, monthKey, normalizeTemplate } from './pure';
import type { QuoteTemplate } from './types';

export const TEMPLATE_KEY = 'core_quote:template';
/** A business unit's own template; unset falls back to TEMPLATE_KEY. */
export const orgTemplateKey = (code: string) => `${TEMPLATE_KEY}:${code}`;
export const monthlyKey = (month: string) => `core_quote:monthly:${month}`;

// JSON Setting rows are read/written directly (app-settings only owns the
// enum/model-id keys), the same way `dialer:config` is stored.
async function readTemplate(key: string): Promise<QuoteTemplate | null> {
  const row: any = await (prisma as any).setting.findUnique({ where: { key } }).catch(() => null);
  if (!row?.value) return null;
  try { return normalizeTemplate(JSON.parse(String(row.value))); } catch { return null; }
}

/** The design a quotation prints with. A business unit's own template wins; an
 *  unset one falls back to the shared default (unchanged behaviour). */
export async function getTemplate(orgCode = ''): Promise<QuoteTemplate> {
  const code = String(orgCode ?? '').trim();
  if (code) {
    const own = await readTemplate(orgTemplateKey(code));
    if (own) return own;
  }
  return (await readTemplate(TEMPLATE_KEY)) ?? normalizeTemplate({});
}

/** Save the design for one business unit — or the shared default when `orgCode`
 *  is empty (the pre-2026-12-16 behaviour, so the Controller still edits it). */
export async function saveTemplate(raw: unknown, actor: string, orgCode = ''): Promise<QuoteTemplate> {
  const code = String(orgCode ?? '').trim();
  const tpl = normalizeTemplate({ ...(raw as any), updatedAt: new Date().toISOString(), updatedBy: actor });
  const key = code ? orgTemplateKey(code) : TEMPLATE_KEY;
  const value = JSON.stringify(tpl);
  await (prisma as any).setting.upsert({ where: { key }, update: { value }, create: { key, value } });
  return tpl;
}

/** Next quotation number for this IST month (atomic). */
export async function allocateQuoteNo(now = new Date()): Promise<string> {
  const day = istDayKey(now);
  return formatQuoteNo(day, await allocateCounter(monthlyKey(monthKey(day))));
}

