// history-pure.ts — fold a concluded Zoho estimate into a client's
// business_history (founder request 2026-12-08). Pure: no I/O.
//
// The history document is the KYP shape (master-data/business-history.ts):
//   years[YYYY].accepted[category] = { valuePaise, items[] }
//   years[YYYY].declined[category] = { items[] }
// Each line item is classified into one of the 11 display categories by the
// KYP v3 catalogue (longest product label/alias contained in the item name);
// anything unrecognised lands in `miscellaneous_mill_spares`, which renders
// (`miscellaneous` is hidden noise and is never written here).
import { KYP_PRODUCTS } from '../../automations/product-line/kyp-catalog';
import type { BusinessHistory } from '../master-data/business-history';
import type { EstimateItem } from './estimate-items';

export const FALLBACK_CATEGORY = 'miscellaneous_mill_spares';

const norm = (s: string): string => ` ${s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `;

let TERMS: { term: string; category: string }[] | null = null;
function terms(): { term: string; category: string }[] {
  if (TERMS) return TERMS;
  const out: { term: string; category: string }[] = [];
  for (const p of KYP_PRODUCTS) {
    for (const raw of [p.label, p.key.replace(/_/g, ' '), ...(p.aliases ?? [])]) {
      const term = norm(String(raw ?? ''));
      if (term.trim().length >= 3) out.push({ term, category: p.category });
    }
  }
  TERMS = out.sort((a, b) => b.term.length - a.term.length);
  return TERMS;
}

/** KYP category of one item name (longest whole-word alias wins). */
export function categoryOf(name: string): string {
  const hay = norm(name);
  for (const t of terms()) if (hay.includes(t.term)) return t.category;
  return FALLBACK_CATEGORY;
}

export interface ClosedEstimate {
  estimateNumber: string;
  status: 'accepted' | 'declined';
  /** IST day the estimate closed (YYYY-MM-DD) — its year keys the entry. */
  closedOn: string;
  items: EstimateItem[];
  /** Estimate total, used only when Zoho returned no line items. */
  total: number;
}

export interface AppendResult {
  history: BusinessHistory;
  year: string;
  categories: Record<string, { items: string[]; valuePaise: number }>;
}

/** Returns a NEW history with the estimate folded in (input untouched). */
export function appendEstimate(history: BusinessHistory, est: ClosedEstimate): AppendResult {
  const next: BusinessHistory = JSON.parse(JSON.stringify(history ?? { v: 1, years: {} }));
  if (!next.years) (next as any).years = {};
  const year = /^\d{4}/.test(est.closedOn) ? est.closedOn.slice(0, 4) : String(new Date().getUTCFullYear());
  const row = next.years[year] ?? { accepted: {}, declined: {} };
  row.accepted = row.accepted ?? {};
  row.declined = row.declined ?? {};

  const lines = est.items.length > 0
    ? est.items.map((it) => ({ name: it.name || it.description, paise: Math.max(0, Math.round(it.amount * 100)) }))
    : [{ name: `Estimate ${est.estimateNumber}`, paise: Math.max(0, Math.round(est.total * 100)) }];

  const categories: AppendResult['categories'] = {};
  for (const line of lines) {
    if (!line.name) continue;
    const cat = categoryOf(line.name);
    const bucket = (categories[cat] ??= { items: [], valuePaise: 0 });
    if (!bucket.items.includes(line.name)) bucket.items.push(line.name);
    bucket.valuePaise += line.paise;
  }
  for (const [cat, add] of Object.entries(categories)) {
    if (est.status === 'accepted') {
      const cur = row.accepted[cat] ?? { valuePaise: 0, items: [] };
      row.accepted[cat] = {
        valuePaise: (Number(cur.valuePaise) || 0) + add.valuePaise,
        items: [...cur.items, ...add.items.filter((n) => !cur.items.includes(n))],
      };
    } else {
      const cur = row.declined[cat] ?? { items: [] };
      row.declined[cat] = { ...cur, items: [...cur.items, ...add.items.filter((n) => !cur.items.includes(n))] };
    }
  }
  next.years[year] = row;
  return { history: next, year, categories };
}
