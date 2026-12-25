// digital-marketing/metrics.ts — historical task-log metrics reader.
//
// The daily taskbar + manual lead reporting are retired; the reporting-sheet
// autofill still reads the historical per-day series (fading as days pass).
import { prisma } from '../../shared/prisma';
import { cached } from '../../shared/cache';
import { DM_CACHE_PREFIX } from './cache';
import { kolkataDayString } from '../../shared/ist-time';

const SERIES_TTL_MS = 5 * 60 * 1000;
const SERIES_TEMPLATE_IDS = ['dmm-06', 'dmm-07', 'dmm-08', 'dmm-09'];

function addDays(dateStr: string, n: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12) + n * 86400000).toISOString().slice(0, 10);
}

function parseMetricsJson(raw: unknown): Record<string, any> {
  if (!raw) return {};
  try {
    const o = typeof raw === 'string' ? JSON.parse(String(raw)) : raw;
    return o && typeof o === 'object' && !Array.isArray(o) ? o as Record<string, any> : {};
  } catch { return {}; }
}

export async function getDigitalMarketingMetricsSeries(days: unknown): Promise<{
  days: Array<{
    date: string;
    meta: { spend: number; inquiries: number; leads: number };
    b2b: { alibaba: number; eexporter: number; indiamart: number; tradeindia: number };
    whatsapp: { sent: number; leads: number; spend: number };
    email: { sent: number; leads: number };
  }>;
  from: string;
  to: string;
  computedAt: string;
}> {
  const n = Math.min(93, Math.max(7, Math.floor(Number(days) || 30)));
  const to = kolkataDayString();
  const from = addDays(to, -(n - 1));
  return cached(`${DM_CACHE_PREFIX}series:${n}`, SERIES_TTL_MS, async () => {
    const logs = await (prisma as any).digitalMarketingTaskLog.findMany({
      where: { templateId: { in: SERIES_TEMPLATE_IDS }, dueDate: { gte: from, lte: to } },
      select: { templateId: true, dueDate: true, metricsJson: true, updatedAt: true },
      orderBy: [{ dueDate: 'asc' }, { updatedAt: 'desc' }],
      take: n * SERIES_TEMPLATE_IDS.length + 50,
    }).catch(() => []);
    const latest = new Map<string, any>();
    for (const l of logs as any[]) {
      const k = `${String((l as any).dueDate).slice(0, 10)}||${String((l as any).templateId)}`;
      if (!latest.has(k)) latest.set(k, l);
    }
    const num = (v: unknown): number => {
      const x = Number(v);
      return Number.isFinite(x) ? Math.max(0, x) : 0;
    };
    const out: any[] = [];
    for (let i = 0; i < n; i++) {
      const d = addDays(from, i);
      const m06 = parseMetricsJson(latest.get(`${d}||dmm-06`)?.metricsJson);
      const m07 = parseMetricsJson(latest.get(`${d}||dmm-07`)?.metricsJson);
      const m08 = parseMetricsJson(latest.get(`${d}||dmm-08`)?.metricsJson);
      const m09 = parseMetricsJson(latest.get(`${d}||dmm-09`)?.metricsJson);
      out.push({
        date: d,
        meta: { spend: num(m06.amountSpent), inquiries: num(m06.inquiries), leads: num(m06.leads) },
        b2b: { alibaba: num(m07.aliBaba), eexporter: num(m07.eExporter), indiamart: num(m07.indiaMart), tradeindia: num(m07.tradeIndia) },
        whatsapp: { sent: num(m08.whatsappCount), leads: num(m08.whatsappLeads), spend: num(m08.amountSpent) },
        email: { sent: num(m09.emailCount), leads: num(m09.emailLeads) },
      });
    }
    return { days: out, from, to, computedAt: new Date().toISOString() };
  });
}
