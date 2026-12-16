// ─────────────────────────────────────────────────────────────────────────────
// modules/core-quote/admin.ts — sales-head controls for Sales → Quotes:
// the ONE template every agent inherits (Setting `core_quote:template`) and
// the quotation series (Setting counter `core_quote:monthly:<YYMM>`),
// re-basable exactly like the enquiry numbering (modules/enquiries/numbering).
// ─────────────────────────────────────────────────────────────────────────────
import { prisma } from '../../shared/prisma';
import { allocateCounter, readCounter, setCounterNext } from '../../shared/setting-counter';
import { istDayKey } from '../enquiries/types';
import { NUMBERING_MAX, parseSerial, planRebase } from '../enquiries/numbering';
import { formatQuoteNo, httpError, monthKey, normalizeTemplate, parseQuoteSerial } from './pure';
import { seriesQuotes, setQuoteNo } from './store';
import type { QuoteTemplate } from './types';

export const TEMPLATE_KEY = 'core_quote:template';
export const monthlyKey = (month: string) => `core_quote:monthly:${month}`;

// JSON Setting rows are read/written directly (app-settings only owns the
// enum/model-id keys), the same way `dialer:config` is stored.
export async function getTemplate(): Promise<QuoteTemplate> {
  const row: any = await (prisma as any).setting.findUnique({ where: { key: TEMPLATE_KEY } }).catch(() => null);
  let parsed: unknown = {};
  try { parsed = row?.value ? JSON.parse(String(row.value)) : {}; } catch { parsed = {}; }
  return normalizeTemplate(parsed);
}

export async function saveTemplate(raw: unknown, actor: string): Promise<QuoteTemplate> {
  const tpl = normalizeTemplate({ ...(raw as any), updatedAt: new Date().toISOString(), updatedBy: actor });
  const value = JSON.stringify(tpl);
  await (prisma as any).setting.upsert({ where: { key: TEMPLATE_KEY }, update: { value }, create: { key: TEMPLATE_KEY, value } });
  return tpl;
}

/** Next quotation number for this IST month (atomic). */
export async function allocateQuoteNo(now = new Date()): Promise<string> {
  const day = istDayKey(now);
  return formatQuoteNo(day, await allocateCounter(monthlyKey(monthKey(day))));
}

const monthPrefix = (day: string) => `EST-${monthKey(day)}`;

export async function numberingState() {
  const day = istDayKey(new Date());
  const month = monthKey(day);
  const counter = await readCounter(monthlyKey(month));
  const today = await seriesQuotes(monthPrefix(day));
  return { month, counter, next: counter + 1, today: today.map((r) => ({ ...r, serial: parseQuoteSerial(r.quoteNo) })) };
}

/** Point the counter at `next`. A jump into a number already used this month is
 *  refused (that is the rebase case, never a silent duplicate). */
export async function setNextQuoteNo(raw: unknown): Promise<{ month: string; next: number }> {
  const next = parseSerial(raw);
  if (next === null) throw httpError(`next must be a whole number 1–${NUMBERING_MAX}`, 400);
  const day = istDayKey(new Date());
  const month = monthKey(day);
  const held = (await seriesQuotes(monthPrefix(day))).map((r) => parseQuoteSerial(r.quoteNo)).filter((s) => s >= next);
  if (held.length) throw Object.assign(httpError(`No ${next} is already in use this month (${held.join(', ')}). Use "Renumber running" to re-base the series.`, 409), { used: held });
  await setCounterNext(monthlyKey(month), next);
  return { month, next };
}

/** Re-base this month's series oldest → newest from `start`. Two passes (park on
 *  a unique temp label first) so a swap can never hit the quoteNo UNIQUE. */
export async function rebaseQuoteNos(raw: unknown): Promise<{ month: string; next: number; renumbered: number }> {
  const start = parseSerial(raw);
  if (start === null) throw httpError(`start must be a whole number 1–${NUMBERING_MAX}`, 400);
  const day = istDayKey(new Date());
  const month = monthKey(day);
  const rows = (await seriesQuotes(monthPrefix(day))).map((r) => ({ id: r.id, dailyNo: parseQuoteSerial(r.quoteNo) }));
  const plan = planRebase(rows, start);
  if (!plan) throw httpError(`The series would pass No ${NUMBERING_MAX}`, 400);
  for (const r of plan.rows) await setQuoteNo(r.id, `${formatQuoteNo(day, r.dailyNo)}~${r.id.slice(0, 8)}`);
  for (const r of plan.rows) await setQuoteNo(r.id, formatQuoteNo(day, r.dailyNo));
  await setCounterNext(monthlyKey(month), plan.next);
  return { month, next: plan.next, renumbered: plan.rows.length };
}
